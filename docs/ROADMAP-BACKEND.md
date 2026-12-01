# Plano: specs no repo + backend do JoyMap (Supabase + Cloudflare)

## Contexto

O Lucas escreveu duas specs (`backend_joymap.md`, `frontend_joymap.md`, versão 1, 25/11/2026) e quer que entrem no projeto e guiem o backend. O repo já tem um protótipo: Hono + SQLite em `server/`, testes `node --test`, link mágico, planos, admin, eventos, e a SPA Vite/React em `web/`. Ele nunca foi hospedado. A spec propõe Convex + Better Auth + Cloudflare, mas o Lucas decidiu nesta sessão:

- **Supabase + Cloudflare** no lugar de Convex + Better Auth. (A spec foi escrita a partir de um modelo em Supabase, então a tabela 1.4 "Tradução" é desfeita.)
- **Migrar** do Hono + SQLite, aposentando `server/` quando o novo cobrir tudo.
- **Primeira fatia:** núcleo do creator (frontend 10.3, passos 1 a 5). O resto vira roadmap.
- **Docs em `docs/`.**

## Passo 0: documentação

- Gravar `docs/backend_joymap.md` e `docs/frontend_joymap.md` **verbatim** (são o registro da decisão original).
- Criar `docs/DECISOES-STACK.md`: Supabase substitui Convex/Better Auth; tabela de equivalências (abaixo); lista das seções da spec que ficam desatualizadas (1.2, 1.4, 6 em parte, 7.0, 8.1, 9, 10) e o que vale no lugar. Assim as specs não são reescritas e não divergem em silêncio.
- Criar `docs/ROADMAP-BACKEND.md` com este plano.
- Linkar tudo no `README.md` e no topo de `docs/PRODUCT.md` (que descreve o protótipo).

### Equivalências spec → Supabase

| Spec (Convex) | Supabase |
|---|---|
| Tabelas do Convex + `requireCreator`/`requireAdmin` | Tabelas Postgres + **RLS**; leitura do cliente por `supabase-js`, escrita sensível por RPC (`security definer`) ou Edge Function |
| Better Auth (link mágico, Google, sessões) | **Supabase Auth** (OTP/magic link 15 min, Google). `isAdmin` em `app_users`, claim no JWT |
| Queries reativas (`useQuery`) | **Realtime** em `import_runs`, `creator_places`, `notifications` (canais abertos/fechados por tela) |
| Mutations/actions/HTTP actions | RPC Postgres para transações; **Edge Functions** (Deno) para Apify, Claude, LocationIQ, Stripe, webhooks |
| Workpool, scheduler, Action Retrier | **pgmq** (filas `ingest`, `extract`, `geo`, `snapshot`, `email`) + worker em Edge Function disparado por `pg_cron`/`pg_net`; retentativas por `read_ct` |
| `crons.ts` | **pg_cron** |
| File storage | **Supabase Storage** (buckets público e privado KYB) |
| Tokens cifrados AES-GCM | **Vault** / `pgsodium` |
| Rate Limiter do Convex | tabela `rate_limits` + função RPC, e rate limit do Worker na borda |
| `searchIndex` | `pg_trgm` + `tsvector` |
| geohash manual | **PostGIS** (`geography(Point)`, índice GIST, `ST_DWithin` para dedupe 150 m/50 m e "ao meu redor") |

Cloudflare não muda: Worker + static assets (SPA com fallback), KV (snapshots), D1 (eventos agregados e `places_ref`), Queues (`/e`), Turnstile, Cache, `request.cf`, Email.
Snapshot do mapa: `maps.rebuild` vira Edge Function que grava o KV pela API do Cloudflare.

## Mapa: o que existe e o que acontece

| Hoje | Destino | Ação |
|---|---|---|
| `server/extract.js` | `extract.processPost` (sinais determinísticos) | **Portar** para módulo TS compartilhado em `supabase/functions/_shared/extract.ts`; manter os testes |
| `scripts/lib/fluxo.js` (`core`, `sameAddress`, `handleFor`, `findInBase`) | resolução e dedupe | **Portar** para `_shared/match.ts` |
| `scripts/apify-teste.mjs` (`norm`) | `ingest-fetch-dataset` | Reaproveitar o mapeamento de campos; trocar `run-sync` por run assíncrono + webhook |
| `scripts/lib/gemini.mjs` | `extract-llm` | **Substituir** por Claude (saída estruturada) |
| `server/geocode.js` | `geo-geocode` | Reaproveitar `pickResult`/`simplify`/checagem de município; provedor LocationIQ + `geocode_cache` permanente. Teste de 200 lugares (Q32) antes de contratar |
| `server/plans.js` | tabela `plans` + `usage_counters` + RPC `usage_check` | **Portar** `CAPS` como seed; cotas por mês (3.1) |
| `server/limits.js` | `rate_limits` + Worker | Substituir |
| `server/routes/auth.js` | Supabase Auth | Substituir; `ADMIN_EMAIL` vira seed de `is_admin` |
| `server/theme.js`, `categories.js`, `hours.js`, `offers.js` | snapshot e "Aberto agora" | Portar lógica pura para `_shared/` e Worker |
| `server/routes/public.js` | Worker `/m/:slug.json`, `/e` | Substituir |
| `saved_places`, `visits`, `voo` (explorador) | fora do escopo (spec seção 12) | Congelar |
| `scripts/lib/instagram.js` | OAuth oficial/`ig-fetch-media` | Portar na fatia do OAuth |

Mudança de modelo: hoje `places.creator_id`. Na spec, `places` (canônico, com coordenada e dedupe) é separado de `creator_places` (aprovação e relato). Migração de dados só se os creators de teste valerem a pena (servidor nunca hospedado): `scripts/migrar-sqlite.mjs`.

## Fatia 1: núcleo do creator (US-2.x, 3.x, 5.1, 5.3-5.4, 6.x, 7.x parcial, 8.1, 9.x, 11.1, 11.6)

Estrutura nova na raiz, ao lado de `web/` e `server/`:

```
supabase/
  migrations/      0001_core.sql ... (schema 8.1 convertido, RLS, PostGIS, pgmq, pg_cron)
  functions/       ingest-start, apify-webhook, ingest-fetch, extract-post, extract-llm,
                   resolve-mention, geo-geocode, maps-rebuild, email-send, queue-worker
  functions/_shared/  extract.ts, match.ts, geo.ts, plans.ts, errors.ts, claude.ts
  tests/           pgTAP (RLS e RPC)
worker/            index.ts, meta.ts, wrangler.toml (static assets + KV + D1 + Queue)
```

Etapas (cada uma fecha com testes e algo demonstrável):

1. **Worker + SPA.** `wrangler.toml` com `not_found_handling = "single-page-application"`; `/m/:slug.json`, `/geo`, `/ph/*` (sem IP), meta/og em `/` e `/@:slug`.
2. **Supabase base.** Projeto local (`supabase start`), migração do schema completo (todas as tabelas da 8.1 já criadas, para não migrar depois), RLS por tabela, PostGIS, `pgmq`, `pg_cron`. Auth com link mágico e Google, tabela `app_users` e trigger de criação, `consents`, `audit_log`. Erros com códigos estáveis (6.15) via `RAISE` e `{error:{code}}` nas Edge Functions.
3. **Pedido, análise e aprovação.** RPC `creator_submit_application`, `creator_set_slug`, Edge `creator-auto-review`, `waitlist_join` (+ `/turnstile/verify` no Worker), fila de aprovação do admin, `settings` (`creator_min_followers`, `signal_weights`, `billing_launch_at`). `plans` seeded a partir de `server/plans.js`.
4. **Importação e extração.** `ingest-start` (cota + `import_runs`, 1 por vez por creator) → fila `ingest` → Apify assíncrono (`apify/instagram-scraper`, sem comentários nem seguidores) → `apify-webhook` (HMAC + segredo) → `ingest-fetch` em páginas de 100 com `upsert` idempotente (`network, external_id`) e miniatura 640 px no Storage. Primeira leitura de 30 posts na frente; histórico só em planos pagos. `extract-post` (coautores, marcados, @ da legenda, localização) e `extract-llm` (Claude, filtro barato antes). Crons `stale-runs` e `creator-sync`.
5. **Resolução e geocodificação.** `resolve-mention` (nota e limiares 0,85/0,60 da 5.3), por @ (reusa `places.ig_handle`, senão `scrape-profile` com `ig_profile_cache` 30 dias), `classify-handle` + `handle_verdicts`, `geo-geocode` (LocationIQ + cache), dedupe por PostGIS (150 m com mesmo @, 50 m com nome > 0,85). `places_ref` (Overture) no D1 e Foursquare ficam atrás de flag até o teste de 200 lugares.
6. **Sugestões e aprovação.** RPCs `creator_place_approve(_many)`, `reject`, `hide/unhide/remove`, `choose_candidate`, `set_manual_location`, `set_paid`, `add_manual`; Edge `places-search` e `geo-autocomplete`. Limite de 20 no Grátis (`plan_place_limit`). Realtime em `import_runs` e `creator_places` para a experiência "uau".
7. **Snapshot do mapa.** Trigger enfileira `snapshot` com debounce de 20 s → `maps-rebuild` → KV `map:<slug>` + `meta:<slug>` + purge; cron `snapshot-audit`. JSON v1 da 8.4. O frontend passa a ler `/m/:slug.json` no lugar de `demoData`.

Fora da fatia 1 (roadmap, ordem do frontend 10.3): perfil público do lugar e relatos; eventos/Insights (Queues + D1); OAuth oficial do Instagram e callbacks da Meta; KYB e painel do estabelecimento; promoções; Estúdio e domínio próprio; Stripe; roteiros.

## Perguntas da spec que ainda valem

- **Q4** mínimo de seguidores (etapa 3): padrão `10000`, o valor atual de `MIN_FOLLOWERS`.
- **Q26** plano e custo da Apify (etapa 4).
- **Q32** LocationIQ/Overture/Foursquare e teste com 200 lugares (etapa 5).
- **Q29** e-mail: Resend por padrão até confirmar Cloudflare Email.
- **Q23** jurídico do scraping: antes de abrir ao público.
- **Q1** prévia pré-aprovação: fora da fatia 1.
- Nova: **região do projeto Supabase** (sugestão: São Paulo) e se o plano pago do Supabase entra já (PITR, pg_cron e pgmq funcionam no free, com limites).

## Verificação

- `npm test` segue verde durante a migração; portar os casos de `tests/instagram.test.js`, `fluxo.test.js`, `lugares.test.js` para os módulos `_shared` (rodam com `deno test`).
- **pgTAP**: creator A não lê creator B; não-admin não aprova; snapshot view não expõe e-mail, token, lugares ocultos ou recusados; `plan_place_limit` no 21º lugar; idempotência de upsert de posts.
- **Edge Functions**: testes com Apify e Claude simulados; webhook rejeita HMAC inválido; retentativa e `stale-runs`.
- **Worker**: Miniflare: `/@x` devolve 200 com fallback SPA; `/m/:slug.json` lê KV; `/e` não grava IP.
- **Ponta a ponta (etapas 4 a 7):** `supabase start` + `wrangler dev`, importar 30 posts de um perfil autorizado com `APIFY_TOKEN`, ver sugestões chegando por Realtime, aprovar 3 lugares e abrir `/@slug` lendo o KV. Medir tempo até a primeira sugestão (meta 3 min) e `cost_usd` por execução.

## Primeiros passos ao aprovar

1. Gravar os .md em `docs/`, mais `DECISOES-STACK.md` e `ROADMAP-BACKEND.md`; atualizar README e PRODUCT.md.
2. Commit `[conteudo] specs de backend e frontend no repo` (convenção `[categoria] nome` do repo).
3. Branch para a etapa 1 (Worker + SPA), depois etapa 2.
