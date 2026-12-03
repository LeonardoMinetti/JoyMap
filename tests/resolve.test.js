import test from 'node:test'
import assert from 'node:assert/strict'
import { postSignals, hasPlaceHint, distanceM, nameSimilarity, isDuplicate, candidateScore, confidence, classify, rankCandidates, geocodeKey, isNearTag } from '../supabase/functions/_shared/resolve.js'
import { core, dedupe } from '../supabase/functions/_shared/match.js'

const SP = { lat: -23.5614, lng: -46.6559 }

test('sinais do mesmo @ viram um candidato só, com cada tipo uma vez', () => {
  const s = postSignals({ coauthors: ['bracabar'], taggedUsers: ['@BracaBar', 'amiga'], captionHandles: ['bracabar.'], location: { name: 'Braca Bar', lat: -23.5, lng: -46.6 } }, '@eu')
  const braca = s.find((x) => x.handle === 'bracabar')
  assert.deepEqual(braca.signals, ['coauthor', 'tagged_user', 'caption_handle'])
  assert.ok(s.find((x) => x.handle === 'amiga'))
  const loc = s.find((x) => x.key.startsWith('n:'))
  assert.deepEqual(loc.signals, ['location_tag'])
  assert.equal(loc.lat, -23.5)
})

test('o @ do próprio creator nunca é lugar', () => {
  assert.deepEqual(postSignals({ coauthors: ['eu'], captionHandles: ['EU.'] }, '@eu'), [])
})

test('filtro barato: só legenda com indício de lugar vai para o Claude', () => {
  assert.equal(hasPlaceHint('Fomos no Braca Bar ontem'), true)
  assert.equal(hasPlaceHint('📍 Rua Augusto Tolle, 253'), true)
  assert.equal(hasPlaceHint('Bom dia, gente! Segunda-feira chegou'), false)
})

test('distância e duplicados (150 m com o mesmo @, 50 m com nome parecido)', () => {
  assert.ok(distanceM(SP, { lat: -23.5614, lng: -46.6559 }) < 1)
  const d100 = { lat: SP.lat + 0.0009, lng: SP.lng } // ~100 m
  assert.ok(distanceM(SP, d100) > 90 && distanceM(SP, d100) < 110)
  assert.equal(isDuplicate({ ...SP, handle: 'bracabar', name: 'Braca Bar' }, { ...d100, handle: '@bracabar', name: 'Outro nome' }), true)
  assert.equal(isDuplicate({ ...SP, name: 'Braca Bar' }, { ...d100, name: 'Braca Bar' }), false) // 100 m sem @ não junta
  const d30 = { lat: SP.lat + 0.00027, lng: SP.lng }
  assert.equal(isDuplicate({ ...SP, name: 'Braca Bar' }, { ...d30, name: 'Braça Bar' }), true)
  assert.equal(isDuplicate({ ...SP, name: 'Braca Bar' }, { ...d30, name: 'Sorveteria Gelato' }), false)
  assert.equal(distanceM(SP, { lat: null }), Infinity)
})

test('similaridade de nome ignora acento e palavra genérica', () => {
  assert.equal(nameSimilarity('Padaria Estrela', 'Estrela'), 1)
  assert.ok(nameSimilarity('Braca Bar', 'Braça Bar') > 0.85)
  assert.ok(nameSimilarity('Braca Bar', 'Pizzaria Napoli') < 0.3)
  assert.equal(nameSimilarity('', 'x'), 0)
})

test('nota do candidato: 0,5 nome + 0,3 proximidade + 0,2 categoria', () => {
  const q = { name: 'Braca Bar', reference: SP, category: 'bar' }
  assert.equal(candidateScore({ name: 'Braca Bar', ...SP, category: 'bar' }, q), 1)
  assert.equal(candidateScore({ name: 'Braca Bar', ...SP, category: 'cafe' }, q), 0.8)
  assert.equal(candidateScore({ name: 'Braca Bar', lat: SP.lat + 0.03, lng: SP.lng, category: 'bar' }, q), 0.7) // >2 km: sem proximidade
  const ranked = rankCandidates([{ name: 'Outro', ...SP }, { name: 'Braca Bar', ...SP, category: 'bar' }], q)
  assert.equal(ranked[0].name, 'Braca Bar')
})

test('confiança soma os pesos dos sinais, os bônus, e trava em 1', () => {
  assert.equal(confidence({ signals: ['caption_handle'] }), 0.3)
  assert.equal(confidence({ signals: ['coauthor', 'tagged_user'] }), 0.85)
  assert.equal(confidence({ signals: ['coauthor', 'coauthor'] }), 0.5) // sinal repetido conta uma vez
  assert.equal(confidence({ signals: ['caption_name'], llmConfidence: 0.5 }), 0.1)
  assert.equal(confidence({ signals: ['caption_handle'], nearTag: true, foodProfile: true }), 0.65)
  assert.equal(confidence({ signals: ['coauthor', 'tagged_user', 'caption_handle'], nearTag: true }), 1)
  assert.equal(confidence({ signals: ['manual'] }), 1)
  assert.equal(confidence({ signals: ['caption_handle'] }, { caption_handle: 0.9 }), 0.9) // pesos vêm do settings
  assert.equal(isNearTag(SP, { lat: SP.lat + 0.002, lng: SP.lng }), true) // ~220 m
  assert.equal(isNearTag(SP, { lat: SP.lat + 0.004, lng: SP.lng }), false) // ~440 m
})

test('classificação 5.3: resolved, ambiguous, no_location e pouca certeza', () => {
  const one = [{ lat: 1, lng: 1 }], two = [{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]
  assert.deepEqual(classify({ confidence: 0.9, candidates: one }), { resolution: 'resolved', lowConfidence: false })
  assert.equal(classify({ confidence: 0.85, candidates: one }).resolution, 'resolved')
  assert.equal(classify({ confidence: 0.7, candidates: one }).resolution, 'ambiguous')
  assert.equal(classify({ confidence: 0.95, candidates: two }).resolution, 'ambiguous')
  assert.equal(classify({ confidence: 0.95, candidates: [{ name: 'x' }] }).resolution, 'no_location')
  assert.equal(classify({ confidence: 0.95, candidates: [] }).resolution, 'no_location')
  assert.deepEqual(classify({ confidence: 0.4, candidates: one }), { resolution: 'resolved', lowConfidence: true })
})

test('chave do cache de geocodificação ignora acento, caixa e pontuação', () => {
  assert.equal(geocodeKey('Rua Augusto Tolle, 253', 'São Paulo'), geocodeKey('rua augusto tolle 253', 'Sao Paulo'))
})

test('match.js: core e dedupe continuam funcionando fora de scripts/', () => {
  assert.equal(core('Padaria Estrela (Pinheiros)'), 'estrela')
  assert.equal(dedupe([{ nome: 'Braca Bar', cidade: 'SP' }, { nome: 'braca bar', cidade: 'sp', rua: 'x' }]).length, 1)
})
