// Apify: entrada dos atores, normalização dos itens e assinatura do webhook. Sem rede (a rede fica nas Edge Functions).
// Roda em Node e em Deno (usa WebCrypto e btoa).
import { pickHandles } from './extract.js'

export const ACTOR_POSTS = 'apify/instagram-post-scraper'
export const ACTOR_PROFILE = 'apify/instagram-profile-scraper'
export const WEBHOOK_EVENTS = ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED']

const cleanHandle = (h) => String(h || '').toLowerCase().replace(/^@/, '').replace(/\.+$/, '')
const pick = (o, keys) => { for (const k of keys) { const v = k.split('.').reduce((a, p) => (a == null ? a : a[p]), o); if (v != null && v !== '') return v } return null }
const handlesOf = (arr) => [...new Set((Array.isArray(arr) ? arr : []).map((x) => cleanHandle(typeof x === 'string' ? x : x?.username || x?.userName)).filter(Boolean))]

// Entrada do ator de posts. single_post recebe a URL do post (a entrada exata do ator para URL de post ainda não foi testada).
export function postsInput(kind, { username, maxPosts, url } = {}) {
  if (kind === 'single_post') return { username: [url], resultsLimit: 1 }
  const limit = Math.max(1, Math.min(Number(maxPosts) || 30, 5000))
  return { username: [cleanHandle(username)], resultsLimit: limit }
}
export const profileInput = (username) => ({ usernames: [cleanHandle(username)] })

// Item bruto do dataset -> linha para ingest_upsert_posts. Devolve null se não der para identificar o post.
export function normalizeItem(it) {
  if (!it || it.error) return null
  const external = pick(it, ['id', 'pk', 'shortCode', 'shortcode'])
  if (!external) return null
  const shortcode = pick(it, ['shortCode', 'shortcode'])
  const caption = String(pick(it, ['caption', 'text', 'description', 'edge_media_to_caption.edges.0.node.text']) || '')
  const ts = pick(it, ['timestamp', 'takenAtTimestamp', 'taken_at', 'takenAt', 'createdAt', 'date'])
  const d = ts == null ? null : new Date(typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : ts)
  const locName = pick(it, ['locationName', 'location.name'])
  const loc = locName || pick(it, ['locationId', 'location.id']) ? { id: String(pick(it, ['locationId', 'location.id']) ?? '') || null, name: locName || null, lat: pick(it, ['location.lat']), lng: pick(it, ['location.lng']) } : null
  const hashtags = Array.isArray(it.hashtags) && it.hashtags.length ? it.hashtags.map((h) => String(h).replace(/^#/, '')) : [...caption.matchAll(/#([\wÀ-ÿ]+)/g)].map((m) => m[1])
  return {
    external_id: String(external),
    shortcode: shortcode ? String(shortcode) : null,
    permalink: pick(it, ['url', 'postUrl', 'permalink', 'link']) || (shortcode ? `https://www.instagram.com/p/${shortcode}/` : null),
    taken_at: d && !isNaN(d) ? d.toISOString() : null,
    caption,
    hashtags,
    caption_handles: pickHandles(caption),
    tagged_users: handlesOf(it.taggedUsers),
    coauthors: handlesOf(it.coauthorProducers ?? it.coauthors),
    location: loc,
    media_type: pick(it, ['type', 'productType', 'mediaType']),
    owner_username: cleanHandle(pick(it, ['ownerUsername', 'owner.username'])) || null, // só para conferir a posse; não vai ao banco
    thumbnail_url: pick(it, ['displayUrl', 'thumbnailUrl', 'imageUrl']), // baixado pela Edge Function; não vai para o banco
    sponsorship_hint: pick(it, ['isSponsored', 'paidPartnership', 'isPaidPartnership']) ? 'paid' : null,
  }
}

// ---- webhook: HMAC no endereço + segredo no cabeçalho (spec 10)
export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
export const webhookSig = (secret, runId) => hmacHex(secret, `apify-webhook:${runId}`)
function safeEqual(a, b) {
  a = String(a ?? ''); b = String(b ?? '')
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}
export async function verifyWebhook({ secret, runId, sig, headerSecret }) {
  if (!secret || !runId || !sig || !headerSecret) return false
  const expected = await webhookSig(secret, runId)
  return safeEqual(sig, expected) && safeEqual(headerSecret, secret)
}

// Parâmetro `webhooks` da chamada que inicia a execução (base64 de JSON, como a Apify espera).
export async function webhookParam({ baseUrl, runId, secret }) {
  const sig = await webhookSig(secret, runId)
  const hooks = [{ eventTypes: WEBHOOK_EVENTS, requestUrl: `${baseUrl}/functions/v1/apify-webhook?run=${runId}&sig=${sig}`, headersTemplate: JSON.stringify({ 'x-joymap-secret': secret }) }]
  return btoa(JSON.stringify(hooks))
}

// Perfil -> números da análise automática (3.2): seguidores, % de posts com indício de lugar, posts por semana
export function profileStats(item, hasPlaceHint) {
  const posts = Array.isArray(item?.latestPosts) ? item.latestPosts : []
  const caps = posts.map((p) => String(p.caption || ''))
  const times = posts.map((p) => new Date(p.timestamp || p.takenAt || 0).getTime()).filter((t) => t > 0).sort((a, b) => a - b)
  const weeks = times.length > 1 ? Math.max(1, (times.at(-1) - times[0]) / 6048e5) : 0
  return {
    followers: Number(item?.followersCount ?? item?.followers ?? 0) || 0,
    placesPct: caps.length ? caps.filter(hasPlaceHint).length / caps.length : 0,
    postsPerWeek: weeks ? Math.round(((times.length - 1) / weeks) * 100) / 100 : 0,
    isProfessional: !!(item?.isBusinessAccount ?? item?.isProfessionalAccount),
  }
}
