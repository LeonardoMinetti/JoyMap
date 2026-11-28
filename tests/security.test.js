import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openDb } from '../server/db.js'
import { createApp } from '../server/app.js'
import { cleanPostUrl, safeUrl } from '../server/placelinks.js'
import { effectiveTier } from '../server/plans.js'

const send = (app, url, body) => app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('sem NODE_ENV=development o link de acesso nunca volta na resposta', async () => {
  const before = process.env.NODE_ENV
  delete process.env.NODE_ENV
  const app = createApp(openDb(':memory:'), { adminEmail: 'admin@x.com' })
  if (before !== undefined) process.env.NODE_ENV = before
  const r = await (await send(app, '/api/auth/request', { email: 'admin@x.com' })).json()
  assert.equal(r.devLink, undefined)
  assert.equal((await send(app, '/api/auth/demo', {})).status, 404)
  assert.equal((await (await app.request('/api/config')).json()).devLinks, false)
})

test('em desenvolvimento o link de acesso só vale para este computador', async () => {
  const app = createApp(openDb(':memory:'), { dev: true })
  assert.ok((await (await send(app, 'http://localhost/api/auth/request', { email: 'a@x.com' })).json()).devLink)
  assert.equal((await (await send(app, 'http://192.168.0.10/api/auth/request', { email: 'a@x.com' })).json()).devLink, undefined)
  assert.equal((await send(app, 'http://192.168.0.10/api/auth/demo', {})).status, 404)
})

test('link de postagem: só https; outros esquemas não passam', () => {
  assert.equal(cleanPostUrl('http://instagram.com/p/abc/'), 'https://instagram.com/p/abc/')
  assert.equal(cleanPostUrl('www.tiktok.com/@a/video/123'), 'https://www.tiktok.com/@a/video/123')
  assert.equal(cleanPostUrl(''), null)
  for (const bad of ['javascript:alert(1)', 'JavaScript://instagram.com/p/abcde%0aalert(1)', 'data:text/html,x', 'qualquer coisa']) assert.equal(cleanPostUrl(bad), undefined, bad)
  assert.equal(safeUrl('javascript:alert(1)'), null)
})

test('o nome do lugar não entra como HTML no mapa e a página tem política de conteúdo', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
  assert.match(read('web/src/MapCanvas.jsx'), /bindTooltip\(document\.createTextNode\(/)
  assert.match(read('web/index.html'), /Content-Security-Policy[^>]*script-src 'self';/)
})

// candidatura → confirma o e-mail → aprovação; devolve quem chama a API como o criador e como o admin
async function creatorAndAdmin(app, db) {
  const open = async (res) => { const u = new URL((await res.json()).devLink); const v = await app.request(u.pathname + u.search); return v.headers.get('set-cookie').split(';')[0] }
  const creator = await open(await send(app, '/api/auth/request', { email: 'c@x.com' }))
  assert.equal((await app.request('/api/apply', { method: 'POST', headers: { Cookie: creator }, body: JSON.stringify({ email: 'c@x.com', handle: 'criadora', acceptTerms: true }) })).status, 200)
  const admin = await open(await send(app, '/api/auth/request', { email: 'admin@x.com' }))
  const as = (cookie) => (url, method = 'GET', body) => app.request(url, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const id = db.prepare("SELECT id FROM creators WHERE handle='criadora'").get().id
  await as(admin)(`/api/admin/creators/${id}/decision`, 'POST', { status: 'approved', followers: 1 })
  return { me: as(creator), adm: as(admin), id }
}

test('candidatura só é gravada depois de confirmar o e-mail, e não revela quem tem conta', async () => {
  const db = openDb(':memory:')
  const app = createApp(db, { dev: true })
  const body = { email: 'dona@x.com', handle: 'dona', acceptTerms: true }
  const first = await (await send(app, '/api/apply', body)).json()
  assert.equal(first.status, 'confirmar_email')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM creators').get().n, 0)
  const u = new URL(first.devLink)
  assert.equal((await app.request(u.pathname + u.search)).headers.get('location'), '/candidatura/enviada')
  assert.equal(db.prepare('SELECT plan_tier FROM creators').get().plan_tier, 'free')
  const again = await send(app, '/api/apply', { ...body, handle: 'outro' })
  assert.equal(again.status, 200)
  assert.equal((await again.json()).status, 'confirmar_email')
})

test('teste vence: o plano volta para o Grátis', () => {
  assert.equal(effectiveTier({ plan_tier: 'free', trial_ends: '2026-01-10' }, '2026-01-10'), 'creator')
  assert.equal(effectiveTier({ plan_tier: 'free', trial_ends: '2026-01-10' }, '2026-01-11'), 'free')
  assert.equal(effectiveTier({ plan_tier: 'free', trial_ends: null }), 'free')
  assert.equal(effectiveTier({ plan_tier: 'pro', trial_ends: '2000-01-01' }), 'pro')
})

test('plano Grátis: restaurar lugar removido não fura o limite, e rebaixar encerra o teste', async () => {
  const db = openDb(':memory:')
  const app = createApp(db, { dev: true, minFollowers: 0, adminEmail: 'admin@x.com', geocode: false })
  const { me, adm, id } = await creatorAndAdmin(app, db)
  const add = async (name) => me('/api/creator/places', 'POST', { name, lat: -23.5, lon: -46.6 })
  const old = []
  for (let i = 0; i < 20; i++) old.push((await (await add(`a${i}`)).json()).place.id)
  assert.equal((await add('a mais')).status, 403)
  for (const p of old) await me(`/api/creator/places/${p}`, 'PATCH', { status: 'removed' })
  for (let i = 0; i < 20; i++) await add(`b${i}`)
  assert.equal((await me(`/api/creator/places/${old[0]}`, 'PATCH', { status: 'confirmed' })).status, 403)

  await me('/api/creator/trial', 'POST', {})
  assert.equal((await me(`/api/creator/places/${old[0]}`, 'PATCH', { status: 'confirmed' })).status, 200)
  await adm(`/api/admin/creators/${id}/plan`, 'POST', { tier: 'free' })
  await me('/api/creator/trial', 'POST', {}) // pedir de novo não reabre o teste
  assert.equal((await (await me('/api/me')).json()).creator.plan.tier, 'free')
})

test('limite de pedidos: por e-mail e por IP, sem confiar no X-Forwarded-For', async () => {
  const app = createApp(openDb(':memory:'), { dev: true })
  for (let i = 0; i < 5; i++) assert.equal((await send(app, '/api/auth/request', { email: 'a@x.com' })).status, 200)
  assert.equal((await send(app, '/api/auth/request', { email: 'a@x.com' })).status, 429)
  const forged = (i) => app.request('/api/auth/request', { method: 'POST', headers: { 'X-Forwarded-For': `10.0.0.${i}` }, body: JSON.stringify({ email: `p${i}@x.com` }) })
  let last
  for (let i = 0; i < 20; i++) last = await forged(i)
  assert.equal(last.status, 429)
})

test('envio grande é recusado e a capa precisa ser mesmo a imagem declarada', async () => {
  const db = openDb(':memory:')
  const app = createApp(db, { dev: true, minFollowers: 0, adminEmail: 'admin@x.com', geocode: false })
  const { me } = await creatorAndAdmin(app, db)
  const big = JSON.stringify({ details: 'x'.repeat(1100000) })
  assert.equal((await app.request('/api/report', { method: 'POST', headers: { 'Content-Length': String(big.length) }, body: big })).status, 413)
  assert.equal((await app.request('/api/report', { method: 'POST', headers: { 'Transfer-Encoding': 'chunked' }, body: big })).status, 411)
  const cover = (mime, text) => me('/api/creator/cover', 'PUT', { mime, data: Buffer.from(text, 'latin1').toString('base64') })
  assert.equal((await cover('image/png', '<script>alert(1)</script>')).status, 400)
  assert.equal((await cover('image/png', '\xff\xd8\xff\xe0')).status, 400)
  assert.equal((await cover('image/jpeg', '\xff\xd8\xff\xe0')).status, 200)
  assert.equal((await app.request('/api/config')).headers.get('x-content-type-options'), 'nosniff')
  assert.equal((await me('/api/creator/accounts', 'PUT', { network: 'constructor', state: 'none' })).status, 400)
})
