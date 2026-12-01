-- JoyMap · migração 0002: pedido de creator, análise, aprovação, endereço do mapa, lista de espera, configurações e planos.
-- Todas as RPCs são security definer, conferem o papel e lançam erro com código estável (6.15).

-- ---------------------------------------------------------------- seeds
-- Planos: CAPS de server/plans.js. Preços ainda não definidos (Q de planos), então os pagos ficam inativos.
insert into plans (key, period, owner_type, price_cents, active, features) values
  ('free','monthly','creator',0,true,
   '{"customCategories":false,"maxCategories":9,"customDomain":false,"removeBrand":false,"fullHistory":false,"autoUpdate":false,"sellRoteiros":false,"roteiroFee":null,"products":false,"sponsoredRoteiros":false,"insights":false,"studioFull":false,"roteiros":false,"maxPlaces":20}'),
  ('creator','monthly','creator',0,false,
   '{"customCategories":false,"maxCategories":9,"customDomain":false,"removeBrand":false,"fullHistory":true,"autoUpdate":true,"sellRoteiros":true,"roteiroFee":8,"products":true,"sponsoredRoteiros":false,"insights":true,"studioFull":true,"roteiros":true,"maxPlaces":null}'),
  ('pro','monthly','creator',0,false,
   '{"customCategories":true,"maxCategories":15,"customDomain":true,"removeBrand":true,"fullHistory":true,"autoUpdate":true,"sellRoteiros":true,"roteiroFee":5,"products":true,"sponsoredRoteiros":true,"insights":true,"studioFull":true,"roteiros":true,"maxPlaces":null}');

insert into settings (key, value) values
  ('creator_min_followers', '10000'),
  ('signal_weights', '{"coauthor":0.5,"tagged_user":0.35,"caption_handle":0.3,"location_tag":0.25,"caption_name":0.2,"manual":1.0}'),
  ('billing_launch_at', 'null'),
  ('kyb_auto_approve', 'false');

-- ---------------------------------------------------------------- utilitários
create or replace function require_user() returns uuid
language plpgsql stable as $$
declare uid uuid := auth.uid();
begin
  if uid is null then perform app_error('unauthenticated'); end if;
  return uid;
end $$;

create or replace function require_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := require_user();
begin
  if not is_admin() then perform app_error('forbidden'); end if;
  return uid;
end $$;

create or replace function notify(p_user uuid, p_kind text, p_payload jsonb default '{}', p_email boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, payload) values (p_user, p_kind, p_payload);
  if p_email then
    perform pgmq.send('email', jsonb_build_object('template', p_kind, 'user_id', p_user, 'vars', p_payload));
  end if;
end $$;

create or replace function audit(p_actor uuid, p_action text, p_type text, p_id text, p_data jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into audit_log (actor_user_id, action, target_type, target_id, data) values (p_actor, p_action, p_type, p_id, p_data)
$$;

-- Janela fixa por (bucket, sujeito). Devolve false quando passou do limite.
create or replace function rate_limit_hit(p_bucket text, p_subject text, p_max int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
declare ws timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds); h int;
begin
  insert into rate_limits (bucket, subject, window_start, hits) values (p_bucket, p_subject, ws, 1)
  on conflict (bucket, subject, window_start) do update set hits = rate_limits.hits + 1
  returning hits into h;
  return h <= p_max;
end $$;

create or replace function normalize_handle(p text) returns text language sql immutable as $$
  select lower(regexp_replace(btrim(coalesce(p, '')), '^@', ''))
$$;

-- ---------------------------------------------------------------- lista de espera (6.2)
-- Chamada pelo Worker (service_role) depois do Turnstile. ip_hash vem do Worker, nunca o IP.
create or replace function waitlist_join(p_handle text, p_email text, p_utm jsonb default null,
  p_gclid text default null, p_referrer text default null, p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h text := normalize_handle(p_handle); e text := lower(btrim(coalesce(p_email, ''))); existing uuid;
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform app_error('invalid_input', 'e-mail inválido'); end if;
  if h <> '' and h !~ '^[a-z0-9._]{1,30}$' then perform app_error('invalid_input', 'handle inválido'); end if;
  if p_ip_hash is not null and not rate_limit_hit('waitlist', p_ip_hash, 5, 3600) then
    perform app_error('rate_limited');
  end if;
  select id into existing from waitlist where kind = 'creator' and lower(email) = e limit 1;
  if existing is not null then return jsonb_build_object('ok', true, 'alreadyQueued', true); end if;
  insert into waitlist (kind, handle, email, utm, gclid, referrer)
  values ('creator', nullif(h, ''), e, p_utm, p_gclid, p_referrer);
  perform pgmq.send('email', jsonb_build_object('template', 'waitlist_confirm', 'to', e));
  return jsonb_build_object('ok', true, 'alreadyQueued', false);
end $$;

-- ---------------------------------------------------------------- pedido de creator (US-3.1)
create or replace function creator_submit_application(p_handle text, p_display_name text, p_city text,
  p_niches text[], p_accept_terms boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); h text := normalize_handle(p_handle); cur creators; cid uuid;
begin
  if h !~ '^[a-z0-9._]{1,30}$' then perform app_error('invalid_input', 'handle inválido'); end if;
  if btrim(coalesce(p_display_name, '')) = '' or btrim(coalesce(p_city, '')) = '' then
    perform app_error('invalid_input', 'nome e cidade são obrigatórios');
  end if;
  if not coalesce(p_accept_terms, false) then perform app_error('invalid_input', 'aceite os termos'); end if;

  select * into cur from creators where user_id = uid;
  if found and cur.status not in ('draft', 'rejected') then
    perform app_error('invalid_input', 'pedido já enviado');
  end if;
  if exists (select 1 from creators where lower(handle) = h and user_id <> uid) then
    perform app_error('handle_taken');
  end if;
  if exists (select 1 from creators where slug = h and user_id <> uid)
     or exists (select 1 from slug_redirects where from_slug = h and expires_at > now()) then
    perform app_error('handle_taken');
  end if;

  if found then
    update creators set handle = h, display_name = btrim(p_display_name), city = btrim(p_city),
      niches = coalesce(p_niches, '{}'), status = 'pending_review', reject_reason = null, reviewed_at = null, reviewed_by = null
    where id = cur.id returning id into cid;
  else
    insert into creators (user_id, handle, slug, display_name, city, niches, status)
    values (uid, h, h, btrim(p_display_name), btrim(p_city), coalesce(p_niches, '{}'), 'pending_review')
    returning id into cid;
  end if;

  insert into consents (user_id, kind, granted, source) values (uid, 'terms', true, 'settings');
  perform pgmq.send('ingest', jsonb_build_object('type', 'creator_auto_review', 'creator_id', cid));
  perform audit(uid, 'creator_submit', 'creator', cid::text);
  return jsonb_build_object('ok', true, 'creatorId', cid);
end $$;

-- ---------------------------------------------------------------- análise automática (US-3.2)
-- Nota: seguidores, % de posts com lugar detectado, frequência de posts. Quem chama é a Edge Function (service_role).
create or replace function creator_score(p_followers int, p_places_pct numeric, p_posts_per_week numeric, p_min_followers int)
returns numeric language sql immutable as $$
  select round((
    0.5 * least(1, p_followers::numeric / greatest(1, p_min_followers * 3))
  + 0.3 * least(1, greatest(0, p_places_pct))
  + 0.2 * least(1, greatest(0, p_posts_per_week) / 3))::numeric, 3)
$$;

create or replace function creator_apply_review(p_creator_id uuid, p_followers int, p_places_pct numeric, p_posts_per_week numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare minf int := coalesce((select (value #>> '{}')::int from settings where key = 'creator_min_followers'), 10000);
        s numeric; below boolean; uid uuid;
begin
  s := creator_score(p_followers, p_places_pct, p_posts_per_week, minf);
  below := p_followers < minf;
  update creators set score = s, followers = p_followers where id = p_creator_id returning user_id into uid;
  if uid is null then perform app_error('not_found'); end if;
  -- abaixo do mínimo vai para revisão manual, nunca é recusado sozinho (US-3.2 CA3)
  perform audit(null, 'creator_auto_review', 'creator', p_creator_id::text,
    jsonb_build_object('score', s, 'followers', p_followers, 'belowMin', below));
  return jsonb_build_object('score', s, 'belowMin', below);
end $$;

-- ---------------------------------------------------------------- admin (US-3.3, 3.4)
create or replace function admin_creators_list(p_status creator_status default 'pending_review', p_limit int default 50)
returns table (id uuid, handle text, display_name text, city text, niches text[], status creator_status,
               score numeric, followers int, email text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  return query
    select c.id, c.handle, c.display_name, c.city, c.niches, c.status, c.score, c.followers, u.email, c.created_at
    from creators c join app_users u on u.id = c.user_id
    where c.status = p_status
    order by c.score desc nulls last, c.created_at
    limit least(greatest(p_limit, 1), 200);
end $$;

create or replace function admin_creator_decide(p_creator_id uuid, p_approve boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare aid uuid := require_admin(); c creators;
begin
  select * into c from creators where id = p_creator_id for update;
  if not found then perform app_error('not_found'); end if;
  if c.status <> 'pending_review' then perform app_error('invalid_input', 'pedido não está em análise'); end if;
  if p_approve then
    update creators set status = 'approved', approved_at = now(), reviewed_by = aid, reviewed_at = now(), reject_reason = null
    where id = c.id;
    perform notify(c.user_id, 'creator_approved', jsonb_build_object('slug', c.slug), true);
    -- a importação completa (US-5.1) entra na etapa 4
  else
    if btrim(coalesce(p_reason, '')) = '' then perform app_error('invalid_input', 'informe o motivo'); end if;
    update creators set status = 'rejected', reviewed_by = aid, reviewed_at = now(), reject_reason = p_reason where id = c.id;
    perform notify(c.user_id, 'creator_rejected', jsonb_build_object('reason', p_reason), true);
  end if;
  perform audit(aid, case when p_approve then 'creator_approve' else 'creator_reject' end, 'creator', c.id::text,
    jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true, 'status', case when p_approve then 'approved' else 'rejected' end);
end $$;

create or replace function admin_settings_get() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  return (select coalesce(jsonb_object_agg(key, value), '{}') from settings);
end $$;

create or replace function admin_settings_set(p_key text, p_value jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare aid uuid := require_admin();
begin
  if p_key not in ('creator_min_followers','signal_weights','billing_launch_at','kyb_auto_approve') then
    perform app_error('invalid_input', 'configuração desconhecida');
  end if;
  if p_key = 'creator_min_followers' and (jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric < 0) then
    perform app_error('invalid_input');
  end if;
  insert into settings (key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
  perform audit(aid, 'setting_set', 'settings', p_key, p_value);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- endereço do mapa (US-3.5)
create or replace function creator_set_slug(p_slug text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); c creators; s text := lower(btrim(coalesce(p_slug, '')));
  reserved text[] := array['demo','api','m','e','ph','geo','admin','app','login','entrar','planos','sobre','ajuda','termos','privacidade','joymap','www','static','assets','insights','sitemap','robots','turnstile','oauth','webhooks'];
begin
  select * into c from creators where user_id = uid for update;
  if not found then perform app_error('not_found'); end if;
  if c.status <> 'approved' then perform app_error('forbidden', 'só creators aprovados'); end if;
  if s !~ '^[a-z0-9._-]{2,40}$' or s = any(reserved) then perform app_error('invalid_input', 'endereço inválido'); end if;
  if s = c.slug then return jsonb_build_object('ok', true, 'slug', s, 'previous', null); end if;
  if exists (select 1 from creators where slug = s)
     or exists (select 1 from slug_redirects where from_slug = s and to_slug <> c.slug and expires_at > now()) then
    perform app_error('handle_taken', 'endereço já em uso');
  end if;
  -- se voltar para um endereço que era redirecionamento do próprio creator, remove o redirecionamento
  delete from slug_redirects where from_slug = s;
  update creators set slug = s where id = c.id;
  insert into slug_redirects (from_slug, to_slug, expires_at) values (c.slug, s, now() + interval '90 days')
  on conflict (from_slug) do update set to_slug = excluded.to_slug, expires_at = excluded.expires_at;
  -- redirecionamentos antigos desse creator passam a apontar para o endereço novo
  update slug_redirects set to_slug = s where to_slug = c.slug and from_slug <> c.slug;
  perform pgmq.send('snapshot', jsonb_build_object('type', 'slug_changed', 'creator_id', c.id, 'from', c.slug, 'to', s));
  perform audit(uid, 'creator_set_slug', 'creator', c.id::text, jsonb_build_object('from', c.slug, 'to', s));
  return jsonb_build_object('ok', true, 'slug', s, 'previous', c.slug);
end $$;

-- ---------------------------------------------------------------- minha conta (6.3)
create or replace function creator_get_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := require_user(); c creators; pl plans; last_run import_runs;
        per text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
begin
  select * into c from creators where user_id = uid;
  if not found then return jsonb_build_object('creator', null); end if;
  select * into pl from plans where key = c.plan_key and period = 'monthly';
  select * into last_run from import_runs where creator_id = c.id order by started_at desc limit 1;
  return jsonb_build_object(
    'creator', to_jsonb(c) - 'user_id',
    'plan', jsonb_build_object('key', c.plan_key, 'features', coalesce(pl.features, '{}')),
    'usage', coalesce((select jsonb_object_agg(key, value) from usage_counters where owner_id = c.id and period = per), '{}'),
    'connection', (select jsonb_build_object('username', username, 'status', status, 'tokenExpiresAt', token_expires_at)
                   from social_connections where owner_type = 'creator' and owner_id = c.id limit 1),
    'lastImport', to_jsonb(last_run));
end $$;

create or replace function creator_set_flag(p_flag text, p_value boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); cid uuid;
begin
  if p_flag not in ('auto_approve','network_map','indexable','share_aggregates','show_offers') then
    perform app_error('invalid_input', 'opção desconhecida');
  end if;
  if p_value is null then perform app_error('invalid_input'); end if;
  select id into cid from creators where user_id = uid and status = 'approved';
  if cid is null then perform app_error('forbidden'); end if;
  execute format('update creators set %I = $1 where id = $2', p_flag) using p_value, cid;
  if p_flag in ('indexable','network_map','show_offers') then
    perform pgmq.send('snapshot', jsonb_build_object('type', 'flag_changed', 'creator_id', cid));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- permissões de execução
-- Funções novas são executáveis por todos por padrão; fechamos e abrimos só o necessário.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function is_admin(), my_creator_id() to anon, authenticated;
grant execute on function creator_submit_application(text, text, text, text[], boolean),
  creator_set_slug(text), creator_get_mine(), creator_set_flag(text, boolean),
  admin_creators_list(creator_status, int), admin_creator_decide(uuid, boolean, text),
  admin_settings_get(), admin_settings_set(text, jsonb) to authenticated;
grant execute on function waitlist_join(text, text, jsonb, text, text, text),
  creator_apply_review(uuid, int, numeric, numeric) to service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
