-- JoyMap · migração 0004: trava de execução das funções.
-- O Supabase concede EXECUTE a anon/authenticated por padrão em toda função nova do schema public, e o revoke de
-- 0002 não cobriu as criadas depois. Aqui fechamos tudo e abrimos só o que o cliente pode chamar.

revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public, anon, authenticated;

-- usadas pelas políticas de RLS (avaliadas como o usuário que consulta)
grant execute on function is_admin(), my_creator_id() to anon, authenticated;

-- RPCs do cliente logado (cada uma confere identidade e papel por dentro)
grant execute on function
  creator_submit_application(text, text, text, text[], boolean),
  creator_set_slug(text),
  creator_get_mine(),
  creator_set_flag(text, boolean),
  admin_creators_list(creator_status, int),
  admin_creator_decide(uuid, boolean, text),
  admin_settings_get(),
  admin_settings_set(text, jsonb),
  ingest_start_import(),
  ingest_import_post_url(text)
to authenticated;

-- service_role (Edge Functions e Worker) pode tudo
grant execute on all functions in schema public to service_role;
