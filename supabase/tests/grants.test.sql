-- Nenhuma função fora da lista do cliente pode ser executada por anon/authenticated.
begin;
create extension if not exists pgtap with schema extensions;
create temp table res (r text); grant all on res to public;
select plan(3);
insert into res select is(
  (select coalesce(string_agg(p.oid::regprocedure::text, ', ' order by 1), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
      and p.proname not in ('is_admin','my_creator_id','creator_submit_application','creator_set_slug','creator_get_mine','creator_set_flag',
        'admin_creators_list','admin_creator_decide','admin_settings_get','admin_settings_set','ingest_start_import','ingest_import_post_url')
      and p.proowner = (select oid from pg_roles where rolname = 'postgres')),
  '', 'authenticated só executa as RPCs do cliente');
insert into res select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('is_admin','my_creator_id')), 0, 'anon só executa as funções de RLS');
insert into res select ok(has_function_privilege('service_role', 'waitlist_join(text,text,jsonb,text,text,text)', 'execute'), 'service_role executa waitlist_join');
select r from res where r like 'not ok%' or r like '%#%' union all select count(*)::text || ' asserts' from res;
