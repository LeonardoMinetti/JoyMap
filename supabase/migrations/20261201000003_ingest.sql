-- JoyMap · migração 0003: importação (5.1), cotas (3.1), Storage e crons.
-- O banco guarda o estado e as regras atômicas. As Edge Functions (Apify, Claude, miniaturas) chamam as RPCs
-- marcadas "service_role" e consomem as filas pgmq.

-- ---------------------------------------------------------------- colunas de apoio
alter table import_runs
  add column input jsonb,                 -- ex.: {"url": "..."} em single_post
  add column quota_key text,              -- cota debitada ao criar, devolvida se a execução falhar por erro nosso
  add column quota_period text;

-- ---------------------------------------------------------------- cotas por plano (3.1)
update plans set features = features || case key
  when 'free' then '{"quotas":{"import_now":{"limit":2,"per":"month"},"paste_link":{"limit":20,"per":"month"},"ai_draft":{"limit":10,"per":"month"}},"firstReadPosts":30,"historyMaxPosts":0,"syncEveryHours":null}'::jsonb
  when 'creator' then '{"quotas":{"import_now":{"limit":3,"per":"day"},"paste_link":{"limit":100,"per":"month"},"ai_draft":{"limit":100,"per":"month"}},"firstReadPosts":30,"historyMaxPosts":3000,"syncEveryHours":6}'::jsonb
  when 'pro' then '{"quotas":{"import_now":{"limit":10,"per":"day"},"paste_link":{"limit":300,"per":"month"},"ai_draft":{"limit":300,"per":"month"}},"firstReadPosts":30,"historyMaxPosts":5000,"syncEveryHours":6}'::jsonb
  else '{}'::jsonb end
where period = 'monthly' and key in ('free','creator','pro');

-- Período da cota no fuso de São Paulo: mês (YYYY-MM) ou dia (YYYY-MM-DD).
create or replace function quota_period(p_per text) returns text language sql stable as $$
  select to_char(now() at time zone 'America/Sao_Paulo', case p_per when 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end)
$$;

-- Debita 1 unidade se couber. Devolve false (sem debitar) quando a cota acabou. limit nulo = sem limite.
create or replace function usage_try(p_owner uuid, p_key text, p_period text, p_limit int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into usage_counters (owner_id, key, period, value) values (p_owner, p_key, p_period, 1)
  on conflict (owner_id, key, period) do update set value = usage_counters.value + 1
    where p_limit is null or usage_counters.value < p_limit
  returning value into v;
  return v is not null;
end $$;

create or replace function usage_refund(p_owner uuid, p_key text, p_period text) returns void
language sql security definer set search_path = public as $$
  update usage_counters set value = greatest(0, value - 1) where owner_id = p_owner and key = p_key and period = p_period
$$;

-- ---------------------------------------------------------------- iniciar importação
-- Interna: cria o run e põe na fila. Uma importação por vez por creator (índice parcial) -> import_in_progress.
create or replace function ingest_enqueue(p_creator uuid, p_kind import_kind, p_quota_key text default null,
  p_quota_period text default null, p_input jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  insert into import_runs (creator_id, kind, status, quota_key, quota_period, input)
  values (p_creator, p_kind, 'queued', p_quota_key, p_quota_period, p_input)
  returning id into rid;
  perform pgmq.send('ingest', jsonb_build_object('type', 'run_apify', 'import_run_id', rid, 'creator_id', p_creator, 'kind', p_kind));
  return rid;
exception when unique_violation then
  perform app_error('import_in_progress');
end $$;

-- Cota + enfileiramento na mesma transação (se algo falhar, o débito some junto).
create or replace function ingest_start_quota(p_creator uuid, p_kind import_kind, p_quota text, p_input jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare feat jsonb; q jsonb; per text; rid uuid;
begin
  select pl.features into feat from creators c join plans pl on pl.key = c.plan_key and pl.period = 'monthly' where c.id = p_creator;
  q := feat #> array['quotas', p_quota];
  if q is null then perform app_error('plan_feature_locked'); end if;
  per := quota_period(q->>'per');
  -- confere "uma por vez" antes de gastar a cota
  if exists (select 1 from import_runs where creator_id = p_creator and status in ('queued','running','fetching','processing')) then
    perform app_error('import_in_progress');
  end if;
  if not usage_try(p_creator, p_quota, per, nullif(q->>'limit', '')::int) then
    perform app_error('quota_exceeded', 'cota de ' || p_quota || ' esgotada; renova no próximo ' || (q->>'per'));
  end if;
  rid := ingest_enqueue(p_creator, p_kind, p_quota, per, p_input);
  return rid;
end $$;

-- "Buscar posts novos" na hora (US-5.x)
create or replace function ingest_start_import() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); cid uuid; rid uuid;
begin
  select id into cid from creators where user_id = uid and status = 'approved';
  if cid is null then perform app_error('forbidden'); end if;
  rid := ingest_start_quota(cid, 'incremental', 'import_now');
  return jsonb_build_object('ok', true, 'importRunId', rid);
end $$;

-- Colar link de post (a posse do post é conferida na Edge Function ao ler o dataset: post_not_owned)
create or replace function ingest_import_post_url(p_url text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); cid uuid; rid uuid;
begin
  if p_url !~ '^https://(www\.)?instagram\.com/(p|reel|tv)/[A-Za-z0-9_-]+' then perform app_error('invalid_input', 'link de post inválido'); end if;
  select id into cid from creators where user_id = uid and status = 'approved';
  if cid is null then perform app_error('forbidden'); end if;
  rid := ingest_start_quota(cid, 'single_post', 'paste_link', jsonb_build_object('url', p_url));
  return jsonb_build_object('ok', true, 'importRunId', rid);
end $$;

-- ---------------------------------------------------------------- ciclo do run (service_role)
create or replace function ingest_mark_running(p_run uuid, p_apify_run_id text) returns void
language sql security definer set search_path = public as $$
  update import_runs set status = 'running', apify_run_id = p_apify_run_id, attempts = attempts + 1
  where id = p_run and status in ('queued','running')
$$;

create or replace function ingest_mark_fetching(p_run uuid, p_dataset_id text, p_cost_usd numeric default null) returns void
language sql security definer set search_path = public as $$
  update import_runs set status = 'fetching', dataset_id = p_dataset_id, cost_usd = coalesce(p_cost_usd, cost_usd)
  where id = p_run and status in ('queued','running','fetching')
$$;

-- Falha definitiva: grava o erro onde a tela mostra e devolve a cota (erro nosso ou da Apify).
create or replace function ingest_fail(p_run uuid, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare r import_runs;
begin
  update import_runs set status = 'failed', error = left(p_error, 500), finished_at = now()
  where id = p_run and status not in ('done','failed') returning * into r;
  if found and r.quota_key is not null then perform usage_refund(r.creator_id, r.quota_key, r.quota_period); end if;
end $$;

-- Grava uma página de posts. Idempotente por (network, external_id). Só enfileira extração dos posts novos.
-- p_posts: [{external_id, shortcode, permalink, taken_at, caption, hashtags[], caption_handles[], tagged_users[],
--            coauthors[], location{}, media_type, thumbnail_path, sponsorship_hint}]
create or replace function ingest_upsert_posts(p_run uuid, p_posts jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r import_runs; p jsonb; pid uuid; is_new boolean; n_new int := 0; n_all int := 0; ids uuid[] := '{}';
  arr_text text;
begin
  select * into r from import_runs where id = p_run for update;
  if not found then perform app_error('not_found'); end if;
  if r.status in ('done','failed') then return jsonb_build_object('ok', true, 'skipped', true); end if;

  for p in select * from jsonb_array_elements(p_posts) loop
    pid := null;
    insert into posts (creator_id, external_id, shortcode, permalink, taken_at, caption, hashtags, caption_handles,
                       tagged_users, coauthors, location, media_type, thumbnail_path, sponsorship_hint, import_run_id)
    values (r.creator_id, p->>'external_id', p->>'shortcode', p->>'permalink', (p->>'taken_at')::timestamptz, p->>'caption',
            coalesce(array(select jsonb_array_elements_text(p->'hashtags')), '{}'),
            coalesce(array(select jsonb_array_elements_text(p->'caption_handles')), '{}'),
            coalesce(array(select jsonb_array_elements_text(p->'tagged_users')), '{}'),
            coalesce(array(select jsonb_array_elements_text(p->'coauthors')), '{}'),
            p->'location', p->>'media_type', p->>'thumbnail_path', p->>'sponsorship_hint', p_run)
    on conflict (network, external_id) do update set
      caption = excluded.caption, hashtags = excluded.hashtags, caption_handles = excluded.caption_handles,
      tagged_users = excluded.tagged_users, coauthors = excluded.coauthors, location = excluded.location,
      thumbnail_path = coalesce(excluded.thumbnail_path, posts.thumbnail_path),
      sponsorship_hint = coalesce(excluded.sponsorship_hint, posts.sponsorship_hint)
      where posts.creator_id = excluded.creator_id
    returning id, (xmax = 0) into pid, is_new;
    if pid is null then continue; end if; -- externalId de outro creator: não mexe
    n_all := n_all + 1;
    if is_new then n_new := n_new + 1; ids := ids || pid; end if;
  end loop;

  update import_runs set posts_found = posts_found + n_new, status = 'fetching' where id = p_run;
  if n_new > 0 then
    perform pgmq.send_batch('extract', (select array_agg(jsonb_build_object('type', 'extract_post', 'post_id', i, 'import_run_id', p_run)) from unnest(ids) i));
  end if;
  return jsonb_build_object('ok', true, 'received', n_all, 'new', n_new);
end $$;

-- Fim da leitura do dataset: se não veio post novo, o run termina aqui.
create or replace function ingest_fetch_done(p_run uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update import_runs set status = 'processing' where id = p_run and status in ('running','fetching');
  perform ingest_try_finish(p_run);
end $$;

-- Termina o run quando todo post novo foi processado.
create or replace function ingest_try_finish(p_run uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare r import_runs; pending int; feat jsonb; hist int;
begin
  select * into r from import_runs where id = p_run for update;
  -- só termina depois que o dataset inteiro foi lido (status processing), senão a página 1 fecharia o run cedo
  if not found or r.status <> 'processing' then return false; end if;
  select count(*) into pending from posts where import_run_id = p_run and extraction_status = 'pending';
  if pending > 0 then return false; end if;
  update import_runs set status = 'done', finished_at = now() where id = p_run;
  update creators set last_sync_at = now() where id = r.creator_id;
  perform notify((select user_id from creators where id = r.creator_id), 'import_done',
                 jsonb_build_object('importRunId', p_run, 'kind', r.kind, 'placesNew', r.places_new), r.kind = 'first_look');
  -- depois da primeira leitura, planos com histórico completo seguem para a importação inicial
  if r.kind = 'first_look' then
    select pl.features into feat from creators c join plans pl on pl.key = c.plan_key and pl.period = 'monthly' where c.id = r.creator_id;
    hist := coalesce((feat->>'historyMaxPosts')::int, 0);
    if hist > 0 then perform ingest_enqueue(r.creator_id, 'initial', null, null, jsonb_build_object('max_posts', hist)); end if;
  end if;
  return true;
end $$;

-- extract-post terminou um post.
create or replace function ingest_post_processed(p_post uuid, p_mentions int default 0, p_failed boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  update posts set extraction_status = case when p_failed then 'failed' else 'done' end, extraction_version = 1
  where id = p_post and extraction_status = 'pending' returning import_run_id into rid;
  if rid is null then return; end if;
  update import_runs set posts_processed = posts_processed + 1, mentions_found = mentions_found + coalesce(p_mentions, 0) where id = rid;
  -- 'pending' conta só o que ainda falta; falhas não travam o run
  perform ingest_try_finish(rid);
end $$;

-- ---------------------------------------------------------------- crons (7.0)
-- stale-runs: importações paradas há mais de 2 h viram failed (e devolvem a cota).
create or replace function ingest_reap_stale() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  for r in select id from import_runs where status in ('queued','running','fetching','processing') and started_at < now() - interval '2 hours' loop
    perform ingest_fail(r.id, 'tempo esgotado: a importação ficou parada por mais de 2 horas');
    n := n + 1;
  end loop;
  return n;
end $$;

-- creator-sync: importação incremental dos creators com atualização automática, em lotes.
create or replace function ingest_sync_due(p_batch int default 100) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  for r in
    select c.id from creators c
    join plans pl on pl.key = c.plan_key and pl.period = 'monthly'
    where c.status = 'approved' and (pl.features->>'syncEveryHours') is not null
      and (c.last_sync_at is null or c.last_sync_at < now() - make_interval(hours => (pl.features->>'syncEveryHours')::int))
      and exists (select 1 from social_connections s where s.owner_type = 'creator' and s.owner_id = c.id and s.status = 'active')
      and not exists (select 1 from import_runs i where i.creator_id = c.id and i.status in ('queued','running','fetching','processing'))
    order by c.last_sync_at nulls first
    limit p_batch
  loop
    begin perform ingest_enqueue(r.id, 'incremental'); n := n + 1;
    exception when others then null; end;
  end loop;
  return n;
end $$;

select cron.schedule('stale-runs', '*/30 * * * *', $$select ingest_reap_stale()$$);
select cron.schedule('creator-sync', '0 */6 * * *', $$select ingest_sync_due()$$);
select cron.schedule('cache-cleanup', '0 4 * * *', $$delete from ig_profile_cache where fetched_at < now() - interval '30 days'$$);
select cron.schedule('rate-limits-cleanup', '15 4 * * *', $$delete from rate_limits where window_start < now() - interval '2 days'$$);

-- ---------------------------------------------------------------- aprovação dispara a primeira leitura (US-3.3 CA2)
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
    perform ingest_enqueue(c.id, 'first_look', null, null, jsonb_build_object('max_posts', 30));
  else
    if btrim(coalesce(p_reason, '')) = '' then perform app_error('invalid_input', 'informe o motivo'); end if;
    update creators set status = 'rejected', reviewed_by = aid, reviewed_at = now(), reject_reason = p_reason where id = c.id;
    perform notify(c.user_id, 'creator_rejected', jsonb_build_object('reason', p_reason), true);
  end if;
  perform audit(aid, case when p_approve then 'creator_approve' else 'creator_reject' end, 'creator', c.id::text,
    jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true, 'status', case when p_approve then 'approved' else 'rejected' end);
end $$;

-- ---------------------------------------------------------------- Storage (8.2)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars',      'avatars',      true,  1048576,  array['image/webp']),
  ('post-thumbs',  'post-thumbs',  true,  524288,   array['image/webp']),
  ('visit-photos', 'visit-photos', true,  3145728,  array['image/webp']),
  ('place-photos', 'place-photos', true,  3145728,  array['image/webp']),
  ('studio-assets','studio-assets',true,  524288,   array['image/svg+xml','image/webp','image/png']),
  ('kyb',          'kyb',          false, 10485760, array['application/pdf','image/jpeg','image/png']),
  ('exports',      'exports',      false, 104857600,array['application/zip'])
on conflict (id) do nothing;
-- Sem política de escrita: só service_role (Edge Functions) grava. Buckets públicos leem por URL; os privados, só por URL assinada.

-- ---------------------------------------------------------------- permissões
grant execute on function ingest_start_import(), ingest_import_post_url(text) to authenticated;
grant execute on function ingest_mark_running(uuid, text), ingest_mark_fetching(uuid, text, numeric), ingest_fail(uuid, text),
  ingest_upsert_posts(uuid, jsonb), ingest_fetch_done(uuid), ingest_post_processed(uuid, int, boolean),
  ingest_try_finish(uuid), ingest_reap_stale(), ingest_sync_due(int), ingest_enqueue(uuid, import_kind, text, text, jsonb),
  ingest_start_quota(uuid, import_kind, text, jsonb), usage_try(uuid, text, text, int), usage_refund(uuid, text, text) to service_role;
