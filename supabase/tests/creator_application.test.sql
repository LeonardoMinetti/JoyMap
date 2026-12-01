begin;
create extension if not exists pgtap with schema extensions;
create temp table res (r text);
grant all on res to public;
select plan(21);

-- usuários: a (creator), b (outro creator), adm (admin)
insert into auth.users (id,email,instance_id,aud,role) values
 ('aaaaaaaa-0000-0000-0000-000000000001','a@t.com','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('aaaaaaaa-0000-0000-0000-000000000002','b@t.com','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('aaaaaaaa-0000-0000-0000-000000000003','adm@t.com','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
update app_users set is_admin = true where id = 'aaaaaaaa-0000-0000-0000-000000000003';

create or replace function as_user(u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  set local role authenticated;
end $f$;
grant execute on function as_user(uuid) to public;

-- sem login
reset role;
select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
set local role authenticated;
insert into res select throws_ok($$select creator_submit_application('@ana','Ana','SP',array['cafes'],true)$$, 'P0001', null, 'sem login: unauthenticated');

-- creator A envia o pedido
select as_user('aaaaaaaa-0000-0000-0000-000000000001');
insert into res select lives_ok($$select creator_submit_application('@Ana.Cafe','Ana','São Paulo',array['cafes'],true)$$, 'A envia o pedido');
insert into res select throws_ok($$select creator_submit_application('ana.cafe','Ana','SP',array[]::text[],true)$$, 'P0001', null, 'A não reenvia pedido em análise');
insert into res select is((select status::text from creators where user_id='aaaaaaaa-0000-0000-0000-000000000001'), 'pending_review', 'status pending_review');
insert into res select is((select handle from creators where user_id='aaaaaaaa-0000-0000-0000-000000000001'), 'ana.cafe', 'handle normalizado');

-- B: handle repetido e termos
select as_user('aaaaaaaa-0000-0000-0000-000000000002');
insert into res select throws_like($$select creator_submit_application('ANA.cafe','Outra','SP',array[]::text[],true)$$, '%handle_taken%', 'handle repetido');
insert into res select throws_like($$select creator_submit_application('bia','Bia','SP',array[]::text[],false)$$, '%invalid_input%', 'sem termos');
insert into res select lives_ok($$select creator_submit_application('bia','Bia','Rio',array[]::text[],true)$$, 'B envia');

-- isolamento (RLS)
insert into res select is((select count(*)::int from creators), 1, 'B só vê o próprio creator');
insert into res select is((select count(*)::int from consents), 1, 'B só vê o próprio consentimento');
insert into res select throws_like($$select admin_creators_list()$$, '%forbidden%', 'não-admin não lista');
insert into res select throws_like($$select admin_creator_decide((select id from creators limit 1), true, null)$$, '%forbidden%', 'não-admin não aprova');
insert into res select throws_like($$select creator_set_slug('bia2')$$, '%forbidden%', 'slug só depois de aprovado');
insert into res select throws_ok($$insert into creators (user_id,handle,slug,display_name,city) values ('aaaaaaaa-0000-0000-0000-000000000002','x','xx','x','x')$$, '42501', null, 'sem escrita direta');

-- admin
select as_user('aaaaaaaa-0000-0000-0000-000000000003');
insert into res select is((select count(*)::int from admin_creators_list()), 2, 'admin vê a fila');
insert into res select throws_like($$select admin_creator_decide((select id from creators where handle='bia'), false, '')$$, '%invalid_input%', 'recusar exige motivo');
insert into res select lives_ok($$select admin_creator_decide((select id from creators where handle='ana.cafe'), true, null)$$, 'admin aprova A');

-- A aprovado escolhe o endereço
select as_user('aaaaaaaa-0000-0000-0000-000000000001');
insert into res select lives_ok($$select creator_set_slug('ana-cafe')$$, 'A troca o slug');
reset role; -- slug_redirects não tem política de leitura: só o Worker/service_role enxerga
insert into res select is((select to_slug from slug_redirects where from_slug='ana.cafe'), 'ana-cafe', 'redirecionamento do antigo');
select as_user('aaaaaaaa-0000-0000-0000-000000000001');
insert into res select throws_like($$select creator_set_slug('api')$$, '%invalid_input%', 'slug reservado');
insert into res select is((select count(*)::int from notifications where kind='creator_approved'), 1, 'aviso de aprovação');

reset role;
select r from res where r like 'not ok%' or r like '%#%' union all select count(*)::text || ' asserts' from res;
-- no CI (pg_prove) troque as 2 linhas acima por: select * from finish(); rollback;
