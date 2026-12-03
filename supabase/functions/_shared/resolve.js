// Regras puras da extração por sinais (5.2) e da resolução (5.3). Sem rede e sem banco: as Edge Functions
// buscam os dados, chamam estas funções e gravam o resultado. Roda em Node e em Deno.
import { norm, core } from './match.js'

// Pesos base de cada sinal (4.2). Os valores vigentes vêm de settings.signal_weights.
export const DEFAULT_WEIGHTS = { coauthor: 0.5, tagged_user: 0.35, caption_handle: 0.3, location_tag: 0.25, caption_name: 0.2, manual: 1 }

// Limiares da 5.3
export const RESOLVED_MIN = 0.85
export const AMBIGUOUS_MIN = 0.6
export const NEAR_TAG_M = 300
export const NEAR_TAG_BONUS = 0.2
export const FOOD_PROFILE_BONUS = 0.15
// Dedupe de lugares (Q: 150 m com o mesmo @; 50 m com nome parecido)
export const DUP_SAME_HANDLE_M = 150
export const DUP_SIMILAR_NAME_M = 50
export const DUP_NAME_SIMILARITY = 0.85

const cleanHandle = (h) => String(h || '').toLowerCase().replace(/^@/, '').replace(/\.+$/, '')

// Indício barato de lugar na legenda: só aí vale pagar a chamada ao Claude (5.2, passo 2).
const PLACE_HINT = /📍|\b(rua|r\.|av\.?|avenida|alameda|travessa|pra[cç]a|rodovia|estrada)\s+\S|\b(fomos|conhecemos|voltamos|visitamos|provei|pedimos|almo[cç]amos|jantamos)\b|\b(restaurante|bar|cafeteria|padaria|pizzaria|hamburgueria|sorveteria|confeitaria|brunch|rooftop|boteco)\b/i
export const hasPlaceHint = (caption) => PLACE_HINT.test(String(caption || ''))

// Junta os sinais de um post em candidatos de lugar. Mesmo @ ou mesmo nome normalizado viram um candidato só,
// com a lista de sinais (sem repetir o tipo). `self` é o @ do próprio creator, que nunca é lugar.
export function postSignals(post, self = '') {
  const me = cleanHandle(self)
  const byKey = new Map()
  const add = (kind, { handle, name, lat, lng, rawText } = {}) => {
    const h = cleanHandle(handle)
    if (h && h === me) return
    const key = h ? `@${h}` : name ? `n:${core(name)}` : null
    if (!key) return
    const cur = byKey.get(key) || { key, handle: h || null, name: name || null, signals: [], lat: null, lng: null, rawText: rawText || null }
    if (!cur.signals.includes(kind)) cur.signals.push(kind)
    cur.handle ||= h || null
    cur.name ||= name || null
    if (lat != null && lng != null) { cur.lat = lat; cur.lng = lng }
    byKey.set(key, cur)
  }
  for (const h of post.coauthors || []) add('coauthor', { handle: h })
  for (const h of post.taggedUsers || post.tagged_users || []) add('tagged_user', { handle: h })
  for (const h of post.captionHandles || post.caption_handles || []) add('caption_handle', { handle: h })
  const loc = post.location
  if (loc && (loc.name || loc.lat != null)) add('location_tag', { name: loc.name, lat: loc.lat ?? null, lng: loc.lng ?? null, rawText: loc.name })
  return [...byKey.values()]
}

// Distância em metros entre dois pontos (haversine)
export function distanceM(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return Infinity
  const R = 6371008.8, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Similaridade de nome de 0 a 1: coeficiente de Dice sobre bigramas do nome normalizado (sem palavras genéricas).
export function nameSimilarity(a, b) {
  const x = core(a), y = core(b)
  if (!x || !y) return 0
  if (x === y) return 1
  const grams = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1) } return m }
  const gx = grams(x), gy = grams(y)
  let inter = 0
  for (const [g, n] of gx) inter += Math.min(n, gy.get(g) || 0)
  const total = Math.max(1, x.length - 1) + Math.max(1, y.length - 1)
  return (2 * inter) / total
}

// Duplicado: 150 m com o mesmo @, ou 50 m com nome parecido (> 0,85).
export function isDuplicate(a, b) {
  const d = distanceM(a, b)
  const ha = cleanHandle(a.handle ?? a.ig_handle), hb = cleanHandle(b.handle ?? b.ig_handle)
  if (ha && ha === hb && d <= DUP_SAME_HANDLE_M) return true
  return d <= DUP_SIMILAR_NAME_M && nameSimilarity(a.name, b.name) > DUP_NAME_SIMILARITY
}

// Nota do candidato: 0,5 × similaridade do nome + 0,3 × proximidade + 0,2 × categoria compatível.
// `reference` é o ponto esperado (localização marcada ou cidade); proximidade cai de 1 a 0 em 2 km.
export function candidateScore(candidate, query) {
  const sim = query.name ? nameSimilarity(candidate.name, query.name) : 0
  const d = distanceM(candidate, query.reference)
  const prox = Number.isFinite(d) ? Math.max(0, 1 - d / 2000) : 0
  const cat = query.category && candidate.category && query.category === candidate.category ? 1 : 0
  return Math.round((0.5 * sim + 0.3 * prox + 0.2 * cat) * 1000) / 1000
}

// Confiança final de um lugar no post: soma dos pesos dos sinais do mesmo lugar, mais bônus, no máximo 1.
export function confidence({ signals, nearTag = false, foodProfile = false, llmConfidence = 1 }, weights = DEFAULT_WEIGHTS) {
  let sum = 0
  for (const s of new Set(signals)) sum += s === 'caption_name' ? (weights[s] ?? 0) * llmConfidence : weights[s] ?? 0
  if (nearTag) sum += NEAR_TAG_BONUS
  if (foodProfile) sum += FOOD_PROFILE_BONUS
  return Math.round(Math.min(1, sum) * 1000) / 1000
}

export const isNearTag = (candidate, tagged) => distanceM(candidate, tagged) <= NEAR_TAG_M

// Decide o resultado da resolução (5.3).
//   sem coordenada -> no_location; >= 0,85 e um candidato -> resolved; 0,60 a 0,85 ou 2+ candidatos -> ambiguous;
//   abaixo de 0,60 -> low (fica em suggested com aviso "pouca certeza").
export function classify({ confidence: c, candidates = [] }) {
  const located = candidates.filter((x) => x.lat != null && x.lng != null)
  if (!located.length) return { resolution: 'no_location', lowConfidence: false }
  if (c < AMBIGUOUS_MIN) return { resolution: located.length === 1 ? 'resolved' : 'ambiguous', lowConfidence: true }
  if (c >= RESOLVED_MIN && located.length === 1) return { resolution: 'resolved', lowConfidence: false }
  return { resolution: 'ambiguous', lowConfidence: false }
}

// Escolhe o que mostrar ao creator quando há vários candidatos: do melhor para o pior, no máximo 5.
export const rankCandidates = (cands, query) =>
  cands.map((c) => ({ ...c, score: candidateScore(c, query) })).sort((a, b) => b.score - a.score).slice(0, 5)

// Chave estável para o cache de geocodificação (permanente, 7.x): mesmo texto normalizado, mesma chave.
export const geocodeKey = (text, city = '') => `${norm(text)}|${norm(city)}`
