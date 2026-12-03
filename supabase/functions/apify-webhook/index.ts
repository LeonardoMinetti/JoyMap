// POST /functions/v1/apify-webhook?run=<importRunId>&sig=<hmac>
// A Apify chama aqui quando a execução termina. Confere o HMAC do endereço e o segredo do cabeçalho.
// Sucesso: enfileira a leitura do dataset (o worker lê em páginas). Falha: marca o run como failed.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { verifyWebhook } from '../_shared/apify.js'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: { code: 'invalid_input', message: 'use POST' } })
  const url = new URL(req.url)
  const runId = url.searchParams.get('run') ?? ''
  const ok = await verifyWebhook({
    secret: Deno.env.get('APIFY_WEBHOOK_SECRET') ?? '', runId, sig: url.searchParams.get('sig') ?? '',
    headerSecret: req.headers.get('x-joymap-secret') ?? '',
  })
  if (!ok) return json(401, { error: { code: 'unauthenticated', message: 'assinatura inválida' } })

  let body: any = {}
  try { body = await req.json() } catch { /* corpo vazio é tratado abaixo */ }
  const event = String(body?.eventType ?? '')
  const res = body?.resource ?? {}

  if (event === 'ACTOR.RUN.SUCCEEDED') {
    const dataset = String(res.defaultDatasetId ?? '')
    if (!dataset) { await db.rpc('ingest_fail', { p_run: runId, p_error: 'a Apify não devolveu o dataset' }); return json(200, { ok: true }) }
    const cost = Number(res.usageTotalUsd)
    const { error } = await db.rpc('ingest_mark_fetching', { p_run: runId, p_dataset_id: dataset, p_cost_usd: Number.isFinite(cost) ? cost : null })
    if (error) return json(500, { error: { code: 'internal', message: error.message } }) // a Apify tenta de novo
    const q = await db.rpc('queue_send', { p_queue: 'ingest', p_message: { type: 'fetch_dataset', import_run_id: runId, dataset_id: dataset, offset: 0 } })
    if (q.error) return json(500, { error: { code: 'internal', message: q.error.message } })
    return json(200, { ok: true })
  }
  if (['ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'].includes(event)) {
    await db.rpc('ingest_fail', { p_run: runId, p_error: `Apify: ${event.replace('ACTOR.RUN.', '').toLowerCase()}` })
    return json(200, { ok: true })
  }
  return json(200, { ok: true, ignored: event })
})
