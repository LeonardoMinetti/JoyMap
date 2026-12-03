// Monta as menções de um post (5.2, passos 1, 3 e 4): sinais determinísticos + regras de legenda + (opcional) modelo.
// Um candidato por @ ou nome; os sinais iguais se juntam e a confiança soma os pesos (5.3).
import { postSignals, confidence, DEFAULT_WEIGHTS } from './resolve.js'
import { extract } from './extract.js'
import { core, handleFor } from './match.js'

// categorias do extrator/modelo -> enum place_category
export const CATEGORY_MAP = { rest: 'restaurant', cafe: 'cafe', bar: 'bar', cake: 'sweets', ice: 'sweets', pizza: 'pizza', burger: 'burger', bread: 'bakery', tour: 'other' }
const LLM_CONFIDENCE = 0.8
const order = (w) => (a, b) => (w[b] ?? 0) - (w[a] ?? 0)

export function buildMentions(post, { self = '', llm = [], weights = DEFAULT_WEIGHTS } = {}) {
  const caption = post.caption || ''
  const cands = new Map(postSignals(post, self).map((c) => [c.key, { ...c, address: null, city: null, llmConfidence: null, category: null }]))
  const ex = extract(caption)
  const catOf = (c) => CATEGORY_MAP[c] || 'other'
  const byHandleOrName = (handle, name) => cands.get(handle ? `@${handle}` : '') || (name ? [...cands.values()].find((c) => c.name && core(c.name) === core(name)) : null)

  // endereço escrito na legenda: vai para o @ mais citado, senão para um candidato novo pelo nome do pin
  const unit = ex.units[0]
  if (unit?.address) {
    const target = ex.handles[0] && cands.get(`@${ex.handles[0]}`)
    if (target) target.address = unit.address
    else if (ex.name && ex.nameSource === 'pin_prefix') {
      const key = `n:${core(ex.name)}`
      const cur = cands.get(key) || { key, handle: null, name: ex.name, signals: [], lat: null, lng: null, rawText: null, address: null, city: null, llmConfidence: null, category: null }
      if (!cur.signals.includes('caption_name')) cur.signals.push('caption_name')
      cur.address = unit.address; cur.llmConfidence = 0.7
      cands.set(key, cur)
    }
  }
  for (const c of cands.values()) c.category ||= catOf(ex.category)

  // modelo: só lugares com indicação
  for (const l of llm.filter((x) => x.indicacao)) {
    const handle = handleFor(l.nome, [...cands.values()].filter((c) => c.handle).map((c) => `@${c.handle}`)).replace('@', '')
    let c = byHandleOrName(handle, l.nome)
    if (!c) { const key = `n:${core(l.nome)}`; c = { key, handle: null, name: l.nome, signals: [], lat: null, lng: null, rawText: null, address: null, city: null, llmConfidence: null, category: null }; cands.set(key, c) }
    if (!c.signals.includes('caption_name')) c.signals.push('caption_name')
    c.name ||= l.nome
    c.llmConfidence = Math.max(c.llmConfidence ?? 0, LLM_CONFIDENCE)
    c.category = catOf(l.categoria)
    if (l.rua) c.address ||= [l.rua, l.numero].filter(Boolean).join(', ')
    c.city ||= l.cidade || null
    c.bairro = l.bairro || null
  }

  return [...cands.values()].filter((c) => c.signals.length).map((c) => {
    const signals = [...c.signals].sort(order(weights))
    return {
      signal: signals[0], signals,
      raw_text: c.rawText || c.name || (c.handle ? `@${c.handle}` : null),
      handle: c.handle, name_guess: c.name, address_guess: c.address, city_guess: c.city, category_guess: c.category,
      llm_confidence: c.llmConfidence,
      confidence: confidence({ signals, llmConfidence: c.llmConfidence ?? 1 }, weights),
    }
  })
}
