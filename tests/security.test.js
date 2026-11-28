import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openDb } from '../server/db.js'
import { createApp } from '../server/app.js'
import { cleanPostUrl, safeUrl } from '../server/placelinks.js'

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
