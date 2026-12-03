-- Rodar no CI: pg_prove (troque o fim por finish + rollback). Aqui os resultados vão para a tabela temporária res.
begin;
create extension if not exists pgtap with schema extensions;
create temp table res (r text);
grant all on res to public;
select plan(23);

insert into auth.users (id,email,instance_id,aud,role) values
 ('bbbbbbbb-0000-0000-0000-000000000001','a@t.com','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('bbbbbbbb-0000-0000-0000-000000000002','b@t.com','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('bbbbbbbb-0000-0000-0000-000000000003','adm@t.com','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
update app_users set is_admin = true where id = 'bbbbbbbb-0000-0000-0000-000000000003';
insert into creators (id,user_id,handle,slug,display_name,city,status) values
 ('cccccccc-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001','ana','ana','Ana','SP','pending_review'),
 ('cccccccc-0000-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000002','bia','bia','Bia','SP','approved');

create or replace function as_user(u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  set local role authenticated;
end $f$;
grant execute on function as_user(uuid) to public;

-- aprovação dispara a primeira leitura
select as_user('bbbbbbbb-0000-0000-0000-000000000003');
select admin_creator_decide('cccccccc-0000-0000-0000-000000000001', true, null);
reset role;
insert into res select is((select count(*)::int from import_runs where creator_id='cccccccc-0000-0000-0000-000000000001' and kind='first_look' and status='queued'), 1, 'aprovar cria a primeira leitura');
insert into res select is((select count(*)::int from pgmq.q_ingest where message->>'type'='run_apify' and message->>'creator_id'='cccccccc-0000-0000-0000-000000000001'), 1, 'e coloca na fila ingest');

-- isolamento: Bia não vê o run da Ana; Ana vê o dela
select as_user('bbbbbbbb-0000-0000-0000-000000000002');
insert into res select is((select count(*)::int from import_runs), 0, 'outro creator não vê o run');
select as_user('bbbbbbbb-0000-0000-0000-000000000001');
insert into res select is((select count(*)::int from import_runs), 1, 'o creator vê o próprio run');
insert into res select throws_like($$select ingest_start_import()$$, '%import_in_progress%', 'uma importação por vez');
insert into res select throws_ok($$select ingest_upsert_posts('00000000-0000-0000-0000-000000000000','[]')$$, '42501', null, 'cliente não chama RPC de service_role');
insert into res select throws_like($$select ingest_import_post_url('https://example.com/x')$$, '%invalid_input%', 'link de post inválido');

-- ciclo do run (service_role/postgres)
reset role;
select ingest_mark_running((select id from import_runs where creator_id='cccccccc-0000-0000-0000-000000000001'), 'apify-1');
select ingest_mark_fetching((select id from import_runs where creator_id='cccccccc-0000-0000-0000-000000000001'), 'ds-1', 0.12);
create temp table r1 as select id from import_runs where creator_id='cccccccc-0000-0000-0000-000000000001';
select ingest_upsert_posts((select id from r1), '[
 {"external_id":"p1","shortcode":"a","permalink":"https://instagram.com/p/a","taken_at":"2026-11-01T12:00:00Z","caption":"Fomos no Braca","hashtags":["x"],"caption_handles":["bracabar"],"coauthors":["bracabar"]},
 {"external_id":"p2","taken_at":"2026-11-02T12:00:00Z","caption":"bom dia"}]');
insert into res select is((select count(*)::int from posts where creator_id='cccccccc-0000-0000-0000-000000000001'), 2, 'posts gravados');
insert into res select is((select count(*)::int from pgmq.q_extract), 2, 'extração enfileirada para os 2 novos');
-- mesma página de novo: idempotente
select ingest_upsert_posts((select id from r1), '[{"external_id":"p1","caption":"Fomos no Braca (editada)"},{"external_id":"p2","caption":"bom dia"}]');
insert into res select is((select count(*)::int from posts where creator_id='cccccccc-0000-0000-0000-000000000001'), 2, 'reimportar não duplica');
insert into res select is((select count(*)::int from pgmq.q_extract), 2, 'nem reenfileira a extração');
insert into res select is((select caption from posts where external_id='p1'), 'Fomos no Braca (editada)', 'legenda editada é atualizada');
insert into res select is((select posts_found from import_runs where id=(select id from r1)), 2, 'posts_found conta só os novos');
-- post de outro creator com o mesmo external_id não é sobrescrito
insert into posts (creator_id, external_id, caption) values ('cccccccc-0000-0000-0000-000000000002','px','da Bia');
select ingest_upsert_posts((select id from r1), '[{"external_id":"px","caption":"roubado"}]');
insert into res select is((select caption from posts where external_id='px'), 'da Bia', 'external_id de outro creator fica intocado');

-- run só termina depois do dataset inteiro e de todos os posts
select ingest_post_processed((select id from posts where external_id='p1'), 1, false);
insert into res select is((select status::text from import_runs where id=(select id from r1)), 'fetching', 'não fecha antes de ler o dataset todo');
select ingest_fetch_done((select id from r1));
insert into res select is((select status::text from import_runs where id=(select id from r1)), 'processing', 'depois da leitura espera a extração');
select ingest_post_processed((select id from posts where external_id='p2'), 0, true);
insert into res select is((select status::text from import_runs where id=(select id from r1)), 'done', 'termina quando todos os posts foram processados');
insert into res select is((select mentions_found from import_runs where id=(select id from r1)), 1, 'menções somadas');
insert into res select is((select count(*)::int from notifications where kind='import_done'), 1, 'aviso de importação pronta');

-- cota do plano Grátis: 2 por mês, devolve quando falha
select as_user('bbbbbbbb-0000-0000-0000-000000000001');
select ingest_start_import();
reset role;
update import_runs set status='done' where creator_id='cccccccc-0000-0000-0000-000000000001' and status='queued';
select as_user('bbbbbbbb-0000-0000-0000-000000000001');
select ingest_start_import();
reset role;
update import_runs set status='done' where creator_id='cccccccc-0000-0000-0000-000000000001' and status='queued';
select as_user('bbbbbbbb-0000-0000-0000-000000000001');
insert into res select throws_like($$select ingest_start_import()$$, '%quota_exceeded%', 'terceira busca do mês estoura a cota do Grátis');
reset role;
-- falha de verdade devolve a cota: reabre o último run e falha
update import_runs set status='running' where id=(select id from import_runs where creator_id='cccccccc-0000-0000-0000-000000000001' and quota_key is not null order by started_at desc limit 1);
select ingest_fail((select id from import_runs where creator_id='cccccccc-0000-0000-0000-000000000001' and status='running'), 'erro da Apify');
insert into res select is((select value from usage_counters where owner_id='cccccccc-0000-0000-0000-000000000001' and key='import_now'), 1, 'falha devolve a cota');
insert into res select is((select error from import_runs where status='failed' and creator_id='cccccccc-0000-0000-0000-000000000001'), 'erro da Apify', 'erro fica no run para a tela');
select as_user('bbbbbbbb-0000-0000-0000-000000000001');
insert into res select lives_ok($$select ingest_start_import()$$, 'com a cota devolvida dá para buscar de novo');
reset role;

-- stale-runs
update import_runs set started_at = now() - interval '3 hours' where creator_id='cccccccc-0000-0000-0000-000000000001' and status='queued';
insert into res select is(ingest_reap_stale(), 1, 'stale-runs fecha run parado há mais de 2 h');

-- buckets
insert into res select is((select count(*)::int from storage.buckets where id in ('post-thumbs','kyb') and (id='kyb') = not public), 2, 'bucket kyb privado e miniaturas públicas');

reset role;
select r from res where r like 'not ok%' or r like '%#%' union all select count(*)::text || ' asserts' from res;
