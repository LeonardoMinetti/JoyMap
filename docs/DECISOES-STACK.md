# Decisão de stack: Supabase + Cloudflare

Data: 2026-12-01.

As specs [backend_joymap.md](backend_joymap.md) e [frontend_joymap.md](frontend_joymap.md) (versão 1, 25/11/2026) propõem **Convex + Better Auth + Cloudflare**. Decisão do Lucas: usar **Supabase + Cloudflare**. A tabela 1.4 da spec backend ("Tradução do modelo") é, na prática, desfeita: o modelo original era em Supabase.

As specs ficam como estão (registro da decisão original). Onde falarem de Convex ou Better Auth, vale a equivalência abaixo.

## Equivalências

| Spec (Convex) | Supabase |
|---|---|
| Tabelas do Convex + `requireCreator` / `requireAdmin` | Tabelas Postgres + **RLS**. Leitura do cliente por `supabase-js`; escrita sensível por RPC (`security definer`) ou Edge Function |
| Better Auth (link mágico, Google, sessões) | **Supabase Auth** (link mágico de 15 min, Google). `is_admin` em `app_users`, claim no JWT |
| Queries reativas (`useQuery`) | **Realtime** em `import_runs`, `creator_places`, `notifications` |
| Mutations, actions, HTTP actions | RPC Postgres para transações; **Edge Functions** (Deno) para Apify, Claude, LocationIQ, Stripe e webhooks |
| Workpool, scheduler, Action Retrier | **pgmq** (filas `ingest`, `extract`, `geo`, `snapshot`, `email`) + worker em Edge Function disparado por `pg_cron`/`pg_net`; retentativas por `read_ct` |
| `crons.ts` | **pg_cron** |
| File storage | **Supabase Storage** (bucket público e bucket privado do KYB) |
| Tokens cifrados com AES-GCM | **Vault** / `pgsodium` |
| Rate Limiter do Convex | tabela `rate_limits` + RPC, e rate limit do Worker na borda |
| `searchIndex` | `pg_trgm` + `tsvector` |
| geohash manual | **PostGIS** (`geography(Point)`, índice GIST, `ST_DWithin` para duplicados de 150 m / 50 m e "ao meu redor") |

## O que não muda

Cloudflare segue como na spec: Worker com static assets (SPA com fallback), KV (snapshots), D1 (eventos agregados e `places_ref`), Queues (`/e`), Turnstile, cache, `request.cf` e Email. O snapshot do mapa (`maps.rebuild`) vira uma Edge Function que grava o KV pela API do Cloudflare.

## Seções da spec que ficam desatualizadas

- Backend: 1.2 (peças), 1.4 (tradução), 6 (serviços, em parte), 7.0 (filas e crons), 8.1 (schema Convex), 9 (tempo real), 10 (segurança, parte de RLS).
- Frontend: 1 (base técnica: dados e autenticação), 9.2 (tempo real).

Tudo o mais (user stories, regras de negócio, pesos, cotas, pipelines, integrações, D1, KV) continua valendo.
