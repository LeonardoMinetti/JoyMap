-- JoyMap · migração 0005: acesso às filas pelas Edge Functions, gravação de menções e disparo do worker.

alter table mentions add column signals signal_kind[] not null default '{}';
-- miniaturas entram como vieram do Instagram (JPEG); a conversão para WEBP 640 px fica para depois
update storage.buckets set allowed_mime_types = array['image/webp','image/jpeg'] where id = 'post-thumbs';

-- ---------------------------------------------------------------- filas via RPC (pgmq não é exposto pelo PostgREST)
create or replace function queue_read(p_queue text, p_vt int default 120, p_qty int default 10)
returns table (msg_id bigint, read_ct int, message jsonb)
language sql security definer set search_path = public, pgmq as $$
  select m.msg_id, m.read_ct, m.message from pgmq.read(p_queue, p_vt, p_qty) m
$$;

create or replace function queue_send(p_queue text, p_message jsonb, p_delay int default 0) returns bigint
language sql security definer set search_path = public, pgmq as $$
  select * from pgmq.send(p_queue, p_message, p_delay)
$$;

create or replace function queue_ack(p_queue text, p_msg_id bigint) returns boolean
language sql security definer set search_path = public, pgmq as $$
  select pgmq.archive(p_queue, p_msg_id)
$$;

-- ---------------------------------------------------------------- menções do post (5.2, passos 4 a 6)
-- Regrava as menções ainda não resolvidas do post, enfileira a resolução de cada uma e conta o post como processado.
-- p_mentions: [{signal, signals[], raw_text, handle, name_guess, address_guess, city_guess, category_guess, llm_confidence, confidence}]
create or replace function ingest_post_extracted(p_post uuid, p_mentions jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare po posts; m jsonb; mid uuid; n int := 0;
begin
  select * into po from posts where id = p_post;
  if not found then perform app_error('not_found'); end if;
  delete from mentions where post_id = p_post and resolution = 'pending';
  for m in select * from jsonb_array_elements(coalesce(p_mentions, '[]')) loop
    insert into mentions (creator_id, post_id, signal, signals, raw_text, handle, name_guess, address_guess, city_guess,
                          category_guess, llm_confidence, confidence)
    values (po.creator_id, p_post, (m->>'signal')::signal_kind,
            coalesce(array(select (jsonb_array_elements_text(m->'signals'))::signal_kind), '{}'),
            m->>'raw_text', m->>'handle', m->>'name_guess', m->>'address_guess', m->>'city_guess', m->>'category_guess',
            nullif(m->>'llm_confidence', '')::numeric, coalesce((m->>'confidence')::numeric, 0))
    returning id into mid;
    perform pgmq.send('geo', jsonb_build_object('type', 'resolve_mention', 'mention_id', mid));
    n := n + 1;
  end loop;
  perform ingest_post_processed(p_post, n, false);
  return n;
end $$;

-- ---------------------------------------------------------------- disparo do worker (a cada minuto)
-- Lê project_url e service_role_key do Vault. Sem eles, não faz nada (ambiente ainda não configurado).
create or replace function queue_kick() returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare u text; k text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into k from vault.decrypted_secrets where name = 'service_role_key';
  if u is null or k is null then return; end if;
  if not exists (select 1 from pgmq.q_ingest) and not exists (select 1 from pgmq.q_extract) and not exists (select 1 from pgmq.q_geo) then return; end if;
  perform net.http_post(url := u || '/functions/v1/queue-worker', headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 120000);
end $$;
select cron.schedule('queue-kick', '* * * * *', $$select queue_kick()$$);

revoke execute on function queue_read(text,int,int), queue_send(text,jsonb,int), queue_ack(text,bigint),
  ingest_post_extracted(uuid,jsonb), queue_kick() from public, anon, authenticated;
grant execute on function queue_read(text,int,int), queue_send(text,jsonb,int), queue_ack(text,bigint),
  ingest_post_extracted(uuid,jsonb), queue_kick() to service_role;
