import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeItem, postsInput, webhookSig, verifyWebhook, webhookParam, profileStats } from '../supabase/functions/_shared/apify.js'
import { llmExtract, SCHEMA } from '../supabase/functions/_shared/llm.js'
import { buildMentions } from '../supabase/functions/_shared/mentions.js'
import { hasPlaceHint } from '../supabase/functions/_shared/resolve.js'

const ITEM = { id: '123', shortCode: 'Cabc', url: 'https://www.instagram.com/p/Cabc/', caption: 'Fomos no @bracabar 📍 Rua Augusto Tolle, 253 #sp', timestamp: '2026-11-01T12:00:00.000Z',
  locationName: 'Braca Bar', locationId: '99', taggedUsers: [{ username: 'BracaBar' }, 'amiga'], coauthorProducers: [{ username: 'mizuno' }], displayUrl: 'https://cdn/x.jpg', type: 'Image', isSponsored: false, hashtags: ['sp'] }

test('item do Apify vira linha de post', () => {
  const p = normalizeItem(ITEM)
  assert.equal(p.external_id, '123')
  assert.equal(p.shortcode, 'Cabc')
  assert.equal(p.taken_at, '2026-11-01T12:00:00.000Z')
  assert.deepEqual(p.tagged_users, ['bracabar', 'amiga'])
  assert.deepEqual(p.coauthors, ['mizuno'])
  assert.deepEqual(p.caption_handles, ['bracabar'])
  assert.deepEqual(p.location, { id: '99', name: 'Braca Bar', lat: null, lng: null })
  assert.equal(p.thumbnail_url, 'https://cdn/x.jpg')
  assert.equal(p.sponsorship_hint, null)
  assert.equal(normalizeItem({ ...ITEM, isSponsored: true }).sponsorship_hint, 'paid')
  assert.equal(normalizeItem({ error: 'x' }), null)
  assert.equal(normalizeItem({ caption: 'sem id' }), null)
  assert.equal(normalizeItem({ shortCode: 'S', timestamp: 1730462400 }).taken_at, '2024-11-01T12:00:00.000Z') // segundos
})

test('entrada do ator respeita o limite do plano', () => {
  assert.deepEqual(postsInput('first_look', { username: '@Ana', maxPosts: 30 }), { username: ['ana'], resultsLimit: 30 })
  assert.equal(postsInput('initial', { username: 'a', maxPosts: 99999 }).resultsLimit, 5000)
  assert.deepEqual(postsInput('single_post', { url: 'https://instagram.com/p/x/' }), { username: ['https://instagram.com/p/x/'], resultsLimit: 1 })
})

test('webhook: assinatura certa passa, qualquer outra falha', async () => {
  const sig = await webhookSig('segredo', 'run-1')
  assert.match(sig, /^[0-9a-f]{64}$/)
  assert.equal(await verifyWebhook({ secret: 'segredo', runId: 'run-1', sig, headerSecret: 'segredo' }), true)
  assert.equal(await verifyWebhook({ secret: 'segredo', runId: 'run-2', sig, headerSecret: 'segredo' }), false) // sig de outro run
  assert.equal(await verifyWebhook({ secret: 'segredo', runId: 'run-1', sig, headerSecret: 'errado' }), false)
  assert.equal(await verifyWebhook({ secret: 'segredo', runId: 'run-1', sig: sig.slice(0, 63) + '0', headerSecret: 'segredo' }), false)
  assert.equal(await verifyWebhook({ secret: '', runId: 'run-1', sig, headerSecret: '' }), false)
  const hooks = JSON.parse(atob(await webhookParam({ baseUrl: 'https://x.supabase.co', runId: 'run-1', secret: 'segredo' })))
  assert.ok(hooks[0].requestUrl.includes('run=run-1&sig=' + sig))
  assert.equal(JSON.parse(hooks[0].headersTemplate)['x-joymap-secret'], 'segredo')
  assert.ok(hooks[0].eventTypes.includes('ACTOR.RUN.FAILED'))
})

test('estatística do perfil para a nota (3.2)', () => {
  const s = profileStats({ followersCount: 25000, latestPosts: [
    { caption: 'Fomos no restaurante X', timestamp: '2026-11-01' }, { caption: 'bom dia', timestamp: '2026-11-08' }, { caption: 'pizzaria nova', timestamp: '2026-11-15' }] }, hasPlaceHint)
  assert.equal(s.followers, 25000)
  assert.ok(Math.abs(s.placesPct - 2 / 3) < 1e-9)
  assert.equal(s.postsPerWeek, 1)
  assert.deepEqual(profileStats({}, hasPlaceHint), { followers: 0, placesPct: 0, postsPerWeek: 0, isProfessional: false })
})

test('menções: sinais do mesmo @ se juntam e a confiança soma os pesos', () => {
  const m = buildMentions(normalizeItem({ ...ITEM, coauthorProducers: [{ username: 'bracabar' }] }), { self: 'ana' })
  const braca = m.find((x) => x.handle === 'bracabar')
  assert.deepEqual(braca.signals, ['coauthor', 'tagged_user', 'caption_handle'])
  assert.equal(braca.signal, 'coauthor')
  assert.equal(braca.confidence, 1) // 0,5 + 0,35 + 0,3 trava em 1
  assert.equal(braca.address_guess, 'Rua Augusto Tolle, 253')
  assert.ok(m.find((x) => x.signals.includes('location_tag')))
  assert.ok(m.find((x) => x.handle === 'amiga')) // marcado vira candidato; a resolução decide se é lugar
})

test('menções: o @ do próprio creator nunca vira lugar', () => {
  assert.deepEqual(buildMentions({ caption: 'oi', coauthors: ['ana'], tagged_users: [] }, { self: '@Ana' }), [])
})

test('menções: nome com endereço no pin vira caption_name com confiança baixa', () => {
  const m = buildMentions({ caption: 'Melhor pastel! 📍 Pastelaria Zé - Rua das Flores, 10' }, { self: 'ana' })
  assert.equal(m.length, 1)
  assert.deepEqual(m[0].signals, ['caption_name'])
  assert.equal(m[0].confidence, 0.14) // 0,2 × 0,7
  assert.equal(m[0].address_guess, 'Rua das Flores, 10')
})

test('menções: lugar achado pelo modelo entra só quando há indicação', () => {
  const llm = [{ post: 1, nome: 'Café Aurora', categoria: 'cafe', rua: 'Rua A', numero: '5', bairro: 'Centro', cidade: 'Campinas', publi: false, indicacao: true },
    { post: 1, nome: 'Marca Patrocinadora', categoria: 'rest', rua: '', numero: '', bairro: '', cidade: '', publi: true, indicacao: false }]
  const m = buildMentions({ caption: 'Que café incrível' }, { self: 'ana', llm })
  assert.equal(m.length, 1)
  assert.equal(m[0].name_guess, 'Café Aurora')
  assert.equal(m[0].category_guess, 'cafe')
  assert.equal(m[0].city_guess, 'Campinas')
  assert.equal(m[0].llm_confidence, 0.8)
  assert.equal(m[0].confidence, 0.16) // 0,2 × 0,8
})

test('modelo desligado não faz chamada; provedores montam o pedido certo', async () => {
  assert.deepEqual(await llmExtract({ provider: 'none', items: [{ i: 1, caption: 'x' }], fetchFn: () => { throw new Error('não deveria chamar') } }), [])
  await assert.rejects(llmExtract({ provider: 'anthropic', items: [{ i: 1, caption: 'x' }] }), /sem chave/)
  await assert.rejects(llmExtract({ provider: 'xpto', apiKey: 'k', items: [{ i: 1, caption: 'x' }] }), /desconhecido/)
  let seen
  const lugares = [{ post: 1, nome: 'Café Aurora', categoria: 'cafe', rua: '', numero: '', bairro: '', cidade: '', publi: false, indicacao: true }, { post: 'x', nome: '' }]
  const anth = await llmExtract({ provider: 'anthropic', apiKey: 'k', items: [{ i: 1, caption: 'Que café' }], fetchFn: async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ content: [{ type: 'tool_use', input: { lugares } }] }) } } })
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages')
  assert.equal(seen.init.headers['x-api-key'], 'k')
  const body = JSON.parse(seen.init.body)
  assert.equal(body.model, 'claude-haiku-5-5')
  assert.deepEqual(body.tool_choice, { type: 'tool', name: 'lugares' })
  assert.deepEqual(body.tools[0].input_schema, SCHEMA)
  assert.equal(anth.length, 1) // item inválido é descartado
  const gem = await llmExtract({ provider: 'gemini', apiKey: 'k', model: 'm1', items: [{ i: 1, caption: 'x' }], fetchFn: async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ lugares }) }] } }] }) } } })
  assert.ok(seen.url.includes('/models/m1:generateContent'))
  assert.equal(seen.init.headers['x-goog-api-key'], 'k') // a chave vai no cabeçalho, não no endereço
  assert.ok(!seen.url.includes('key='))
  assert.equal(JSON.parse(seen.init.body).generationConfig.responseSchema.type, 'OBJECT')
  assert.equal(gem.length, 1)
  await assert.rejects(llmExtract({ provider: 'anthropic', apiKey: 'k', items: [{ i: 1, caption: 'x' }], fetchFn: async () => ({ ok: false, status: 429, json: async () => ({ error: { type: 'rate_limit_error' } }) }) }), /429/)
})
