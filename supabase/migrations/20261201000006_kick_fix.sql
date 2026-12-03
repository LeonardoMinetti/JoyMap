-- A fila 'geo' ainda não tem consumidor (etapa 5): não deve disparar o worker a cada minuto.
create or replace function queue_kick() returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare u text; k text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into k from vault.decrypted_secrets where name = 'service_role_key';
  if u is null or k is null then return; end if;
  if not exists (select 1 from pgmq.q_ingest where vt <= now()) and not exists (select 1 from pgmq.q_extract where vt <= now()) then return; end if;
  perform net.http_post(url := u || '/functions/v1/queue-worker', headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 120000);
end $$;
revoke execute on function queue_kick() from public, anon, authenticated;
grant execute on function queue_kick() to service_role;
