import test from 'node:test'
import assert from 'node:assert/strict'
import worker, { injectMeta } from '../worker/index.js'

const HTML = '<!doctype html><html><head><meta charset="UTF-8" /><meta name="robots" content="noindex, nofollow"><title>JoyMap</title></head><body><div id="root"></div></body></html>'
const kv = (data) => ({ get: async (k) => data[k] ?? null })
const mkEnv = (data = {}) => ({
  BASE_HOST: 'joymap.com.br', JOYMAP_KV: kv(data),
  // a SPA responde index.html para qualquer caminho (not_found_handling = single-page-application)
  ASSETS: { fetch: async () => new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } }) },
})
const get = (path, env, init = {}) => worker.fetch(Object.assign(new Request(`https://joymap.com.br${path}`, init), init.cf ? { cf: init.cf } : {}), env)

test('rota da SPA responde 200 com o index (sem 404 em /@x)', async () => {
  const r = await get('/@nao-existe', mkEnv())
  assert.equal(r.status, 200)
  assert.match(await r.text(), /id="root"/)
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
})

test('rota da SPA pede o index em / ao serviço de assets; arquivo com extensão passa direto', async () => {
  const asked = []
  const env = { ...mkEnv(), ASSETS: { fetch: async (r) => { asked.push(new URL(r.url).pathname); return new Response('x', { headers: { 'content-type': 'image/png' } }) } } }
  await get('/@demo', env); await get('/art/a.png', env)
  assert.deepEqual(asked, ['/', '/art/a.png'])
})

test('/@slug recebe título e og do KV; indexable true tira o noindex de teste', async () => {
  const meta = JSON.stringify({ title: 'Bia & Caio · mapa', description: '12 lugares "indicados"', image: 'https://x/og.jpg', indexable: true })
  const html = await (await get('/@biaecaio', mkEnv({ 'meta:biaecaio': meta }))).text()
  assert.match(html, /<title>Bia &amp; Caio · mapa<\/title>/)
  assert.match(html, /og:description" content="12 lugares &quot;indicados&quot;"/)
  assert.match(html, /summary_large_image/)
  assert.doesNotMatch(html, /noindex/)
})

test('mapa que não quer indexação mantém noindex', () => {
  assert.match(injectMeta(HTML, { title: 'a', description: 'b', indexable: false }), /noindex/)
})

test('slug antigo redireciona 301 para o novo', async () => {
  const r = await get('/@velho/lugar/x?a=1', mkEnv({ 'redirect:velho': 'novo' }))
  assert.equal(r.status, 301)
  assert.equal(r.headers.get('location'), 'https://joymap.com.br/@novo/lugar/x?a=1')
})

test('/m/:slug.json lê o snapshot, com cache de borda; 404 em JSON quando não existe', async () => {
  const env = mkEnv({ 'map:demo': '{"v":1}' })
  const ok = await get('/m/demo.json', env)
  assert.equal(ok.status, 200)
  assert.equal(await ok.text(), '{"v":1}')
  assert.match(ok.headers.get('cache-control'), /max-age=300.*stale-while-revalidate/)
  const no = await get('/m/outro.json', env)
  assert.equal(no.status, 404)
  assert.equal((await no.json()).error.code, 'not_found')
  assert.equal((await get('/m/..%2Fx.json', env)).status, 404)
})

test('domínio próprio resolve o slug pelo host', async () => {
  const env = mkEnv({ 'domain:meumapa.com': 'bia', 'map:bia': '{"v":1}', 'meta:bia': JSON.stringify({ title: 'Bia', description: 'd' }) })
  const r = await worker.fetch(new Request('https://meumapa.com/m/_.json'), env)
  assert.equal(await r.text(), '{"v":1}')
  const home = await (await worker.fetch(new Request('https://meumapa.com/'), env)).text()
  assert.match(home, /name="jm-slug" content="bia"/)
  assert.match(home, /<title>Bia<\/title>/)
})

test('/geo devolve só geografia aproximada, sem IP', async () => {
  const r = await worker.fetch(Object.assign(new Request('https://joymap.com.br/geo', { headers: { 'cf-connecting-ip': '1.2.3.4' } }), { cf: { country: 'BR', region: 'São Paulo', city: 'Santos', latitude: '-23.96', longitude: '-46.33' } }), mkEnv())
  const b = await r.json()
  assert.deepEqual(b, { country: 'BR', region: 'São Paulo', city: 'Santos', lat: -23.96, lng: -46.33, approximate: true })
  assert.doesNotMatch(JSON.stringify(b), /1\.2\.3\.4/)
})

test('/ph não repassa IP nem cookies e remove set-cookie da resposta', async (t) => {
  let seen
  t.mock.method(globalThis, 'fetch', async (url, init) => { seen = { url, headers: init.headers }; return new Response('ok', { headers: { 'set-cookie': 'a=b', 'x-ph': '1' } }) })
  const req = new Request('https://joymap.com.br/ph/e/?v=1', { method: 'POST', body: '{}', headers: { 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '1.2.3.4', cookie: 's=1', 'content-type': 'application/json' } })
  const r = await worker.fetch(req, mkEnv())
  assert.equal(seen.url, 'https://us.i.posthog.com/e/?v=1')
  for (const h of ['cf-connecting-ip', 'x-forwarded-for', 'cookie']) assert.equal(seen.headers.get(h), null)
  assert.equal(seen.headers.get('content-type'), 'application/json')
  assert.equal(r.headers.get('set-cookie'), null)
  assert.equal(r.headers.get('x-ph'), '1')
})

test('/ph/static vai para o host de assets; método estranho é recusado', async (t) => {
  let url
  t.mock.method(globalThis, 'fetch', async (u) => { url = u; return new Response('js') })
  await worker.fetch(new Request('https://joymap.com.br/ph/static/array.js'), mkEnv())
  assert.equal(url, 'https://us-assets.i.posthog.com/static/array.js')
  assert.equal((await worker.fetch(new Request('https://joymap.com.br/ph/x', { method: 'DELETE' }), mkEnv())).status, 405)
})

test('/api/* não cai na SPA e escrita em rota pública é recusada', async () => {
  assert.equal((await get('/api/qualquer', mkEnv())).status, 404)
  assert.equal((await worker.fetch(new Request('https://joymap.com.br/m/demo.json', { method: 'POST' }), mkEnv())).status, 405)
})
