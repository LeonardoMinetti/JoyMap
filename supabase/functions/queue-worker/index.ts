// Consome as filas pgmq (ingest, extract). Disparada a cada minuto pelo pg_cron (queue_kick) com a chave service_role.
// Mensagens: ingest { run_apify | fetch_dataset | creator_auto_review }, extract { extract_post }. 'geo' fica para a etapa 5.
// Retentativa: a mensagem reaparece depois do vt; na 3ª leitura sem sucesso o erro vai para onde a tela mostra.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { ACTOR_POSTS, ACTOR_PROFILE, postsInput, profileInput, webhookParam, normalizeItem, profileStats } from '../_shared/apify.js'
import { buildMentions } from '../_shared/mentions.js'
import { hasPlaceHint, DEFAULT_WEIGHTS } from '../_shared/resolve.js'
import { llmExtract } from '../_shared/llm.js'

const env = (k: string) => Deno.env.get(k) ?? ''
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const APIFY = 'https://api.apify.com/v2'
const MAX_READS = 3
const BUDGET_MS = 110_000 // o limite da função é maior; sobra margem para devolver a resposta
const started = Date.now()
const timeLeft = () => BUDGET_MS - (Date.now() - started)

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data
}
const apify = async (path: string, init: RequestInit = {}) => {
  const res = await fetch(`${APIFY}${path}${path.includes('?') ? '&' : '?'}token=${env('APIFY_TOKEN')}`, init)
  if (!res.ok) throw new Error(`Apify ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res.json()
}

// ---------------------------------------------------------------- ingest
async function runApify(m: any) {
  const { data: run } = await db.from('import_runs').select('id,status,kind,input,creator_id').eq('id', m.import_run_id).single()
  if (!run || run.status !== 'queued') return // já andou (mensagem repetida)
  const { data: creator } = await db.from('creators').select('handle').eq('id', run.creator_id).single()
  const input = postsInput(run.kind, { username: creator?.handle, maxPosts: run.input?.max_posts ?? 30, url: run.input?.url })
  const webhooks = await webhookParam({ baseUrl: env('SUPABASE_URL'), runId: run.id, secret: env('APIFY_WEBHOOK_SECRET') })
  const out = await apify(`/acts/${ACTOR_POSTS.replace('/', '~')}/runs?webhooks=${encodeURIComponent(webhooks)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  })
  await rpc('ingest_mark_running', { p_run: run.id, p_apify_run_id: out?.data?.id ?? null })
}

async function fetchDataset(m: any) {
  const { data: run } = await db.from('import_runs').select('id,status,creator_id,kind,input').eq('id', m.import_run_id).single()
  if (!run || run.status !== 'fetching') return
  const owner = (await db.from('creators').select('handle').eq('id', run.creator_id).single()).data?.handle
  let offset = Number(m.offset ?? 0)
  const PAGE = 100
  while (true) {
    if (timeLeft() < 25_000) { // sem tempo: continua do ponto em que parou
      await rpc('queue_send', { p_queue: 'ingest', p_message: { ...m, offset } })
      return
    }
    const items: any[] = await apify(`/datasets/${m.dataset_id}/items?offset=${offset}&limit=${PAGE}&clean=1`)
    if (!items.length) break
    let rows = items.map(normalizeItem).filter(Boolean) as any[]
    if (run.kind === 'single_post' && rows.some((r) => r.owner_username && r.owner_username !== owner)) {
      await rpc('ingest_fail', { p_run: run.id, p_error: 'post_not_owned: o post não é deste perfil' }) // a cota volta
      return
    }
    await Promise.all(rows.map((r) => saveThumb(run.creator_id, r)))
    await rpc('ingest_upsert_posts', { p_run: run.id, p_posts: rows.map(({ thumbnail_url, owner_username, ...row }) => row) })
    offset += items.length
    if (items.length < PAGE) break
  }
  await rpc('ingest_fetch_done', { p_run: run.id })
}

async function saveThumb(creatorId: string, row: any) {
  const url = row.thumbnail_url
  if (!url) return
  try {
    const res = await fetch(url)
    if (!res.ok) return
    const path = `${creatorId}/${row.external_id}.jpg`
    const up = await db.storage.from('post-thumbs').upload(path, await res.arrayBuffer(), { contentType: 'image/jpeg', upsert: true })
    if (!up.error) row.thumbnail_path = path
  } catch { /* miniatura é opcional */ }
}

// Análise automática do pedido (3.2): lê o perfil e grava a nota
async function creatorAutoReview(m: any) {
  const { data: c } = await db.from('creators').select('id,handle,status').eq('id', m.creator_id).single()
  if (!c || c.status !== 'pending_review') return
  const items: any[] = await apify(`/acts/${ACTOR_PROFILE.replace('/', '~')}/run-sync-get-dataset-items?format=json&clean=true`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profileInput(c.handle)),
  })
  const s = profileStats(items[0], hasPlaceHint)
  await rpc('creator_apply_review', { p_creator_id: c.id, p_followers: s.followers, p_places_pct: s.placesPct, p_posts_per_week: s.postsPerWeek })
}

// ---------------------------------------------------------------- extract
async function extractPost(m: any) {
  const { data: post } = await db.from('posts').select('*').eq('id', m.post_id).single()
  if (!post || post.extraction_status !== 'pending') return
  const { data: creator } = await db.from('creators').select('handle').eq('id', post.creator_id).single()
  const weights = { ...DEFAULT_WEIGHTS, ...((await db.from('settings').select('value').eq('key', 'signal_weights').maybeSingle()).data?.value ?? {}) }

  // filtro barato (5.2, passo 2): só pede ao modelo quando a legenda tem indício de lugar
  let llm: any[] = []
  const provider = env('LLM_PROVIDER') || 'none'
  if (provider !== 'none' && hasPlaceHint(post.caption)) {
    try {
      llm = await llmExtract({ provider, apiKey: env(provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'GEMINI_API_KEY'), model: env('LLM_MODEL'), items: [{ i: 1, caption: post.caption }] })
    } catch (e) { console.warn('llm falhou, segue só com as regras:', (e as Error).message) } // o modelo é um extra: nunca derruba o post
  }
  const mentions = buildMentions(post, { self: creator?.handle ?? '', llm, weights })
  await rpc('ingest_post_extracted', { p_post: post.id, p_mentions: mentions })
}

// ---------------------------------------------------------------- laço
const HANDLERS: Record<string, Record<string, (m: any) => Promise<void>>> = {
  ingest: { run_apify: runApify, fetch_dataset: fetchDataset, creator_auto_review: creatorAutoReview },
  extract: { extract_post: extractPost },
}

async function drain(queue: string, qty: number) {
  const msgs: any[] = (await rpc('queue_read', { p_queue: queue, p_vt: 150, p_qty: qty })) ?? []
  let done = 0, failed = 0
  for (const msg of msgs) {
    if (timeLeft() < 15_000) break
    const m = msg.message
    try {
      const handler = HANDLERS[queue]?.[m?.type]
      if (!handler) throw new Error(`mensagem desconhecida: ${m?.type}`)
      await handler(m)
      await rpc('queue_ack', { p_queue: queue, p_msg_id: msg.msg_id })
      done++
    } catch (e) {
      failed++
      console.error(queue, m?.type, (e as Error).message)
      if (msg.read_ct >= MAX_READS) {
        if (m?.import_run_id) await rpc('ingest_fail', { p_run: m.import_run_id, p_error: (e as Error).message.slice(0, 400) })
        if (m?.post_id) await rpc('ingest_post_processed', { p_post: m.post_id, p_mentions: 0, p_failed: true })
        await rpc('queue_ack', { p_queue: queue, p_msg_id: msg.msg_id }) // desiste: o erro já está onde a tela mostra
      } // senão a mensagem volta sozinha depois do vt
    }
  }
  return { queue, read: msgs.length, done, failed }
}

// O gateway já valida a assinatura do JWT (verify_jwt). Aqui só exigimos o papel service_role.
const roleOf = (auth: string | null) => {
  try { return JSON.parse(atob((auth ?? '').replace(/^Bearer /, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role } catch { return null }
}

Deno.serve(async (req) => {
  if (roleOf(req.headers.get('authorization')) !== 'service_role') return new Response('forbidden', { status: 403 })
  const out = [await drain('ingest', 5), await drain('extract', 20)]
  return new Response(JSON.stringify({ ok: true, out }), { headers: { 'content-type': 'application/json' } })
})
