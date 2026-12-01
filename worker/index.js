// Worker do JoyMap (Cloudflare): hospeda a SPA com fallback de rota, serve os snapshots do mapa (KV),
// põe título e cartão de compartilhamento por rota, devolve a geografia aproximada e faz o proxy do PostHog sem IP.
// Spec: docs/backend_joymap.md 6.14 e 7.12; docs/frontend_joymap.md 1 e 10.3 (passo 1).

const SLUG = /^[a-z0-9._-]{2,40}$/
const SNAPSHOT_CACHE = 'public, max-age=300, stale-while-revalidate=86400'
const DEFAULT_PH = 'https://us.i.posthog.com'
const DEFAULT_PH_ASSETS = 'https://us-assets.i.posthog.com'

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } })
const err = (code, message, status) => json({ error: { code, message } }, status, { 'cache-control': 'no-store' })

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// domínio próprio (Pro): domain:<host> -> slug. O host do produto e o de desenvolvimento não contam.
async function slugForHost(env, host) {
  const own = String(env.BASE_HOST || '').toLowerCase()
  if (!host || host === own || host === 'localhost' || host === '127.0.0.1' || host.endsWith('.workers.dev')) return null
  return (await env.JOYMAP_KV.get(`domain:${host}`)) || null
}

async function mapJson(slug, env) {
  if (!SLUG.test(slug)) return err('not_found', 'Este mapa não está disponível', 404)
  const body = await env.JOYMAP_KV.get(`map:${slug}`)
  if (!body) return err('not_found', 'Este mapa não está disponível', 404)
  return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': SNAPSHOT_CACHE } })
}

// Geografia aproximada do pedido (request.cf). Sem IP.
export function geo(request) {
  const cf = request.cf || {}
  return json({ country: cf.country || null, region: cf.region || null, city: cf.city || null,
    lat: cf.latitude != null ? Number(cf.latitude) : null, lng: cf.longitude != null ? Number(cf.longitude) : null, approximate: true }, 200, { 'cache-control': 'no-store' })
}

// Proxy do PostHog: nunca repassa o IP nem os cookies de quem está navegando.
const DROP = ['cf-connecting-ip', 'cf-connecting-ipv6', 'x-forwarded-for', 'x-real-ip', 'true-client-ip', 'forwarded', 'cookie', 'host']
export async function posthogProxy(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'OPTIONS') return err('invalid_input', 'Método não aceito', 405)
  const path = url.pathname.replace(/^\/ph/, '') || '/'
  const origin = path.startsWith('/static/') ? (env.POSTHOG_ASSETS_HOST || DEFAULT_PH_ASSETS) : (env.POSTHOG_HOST || DEFAULT_PH)
  const headers = new Headers(request.headers)
  for (const h of DROP) headers.delete(h)
  const res = await fetch(origin + path + url.search, { method: request.method, headers, body: request.method === 'POST' ? request.body : undefined })
  const out = new Headers(res.headers)
  out.delete('set-cookie')
  return new Response(res.body, { status: res.status, headers: out })
}

// Título, descrição e og no index.html para / e /@slug (o app roteia o resto no navegador).
export function injectMeta(html, meta) {
  if (!meta) return html
  const t = esc(meta.title), d = esc(meta.description)
  let out = html.replace(/<title>.*?<\/title>/s, () => `<title>${t}</title>`)
  const tags = [
    `<meta name="description" content="${d}">`,
    `<meta property="og:title" content="${t}">`, `<meta property="og:description" content="${d}">`, '<meta property="og:type" content="website">',
    ...(meta.image ? [`<meta property="og:image" content="${esc(meta.image)}">`] : []),
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}">`, `<meta name="twitter:title" content="${t}">`, `<meta name="twitter:description" content="${d}">`,
  ]
  // mapa que o creator não quer indexado: o noindex da página vale mais que o da versão de teste
  if (meta.indexable === false) tags.push('<meta name="robots" content="noindex, nofollow">')
  else out = out.replace(/<meta name="robots" content="[^"]*"\s*\/?>/, '')
  return out.replace('</head>', () => `${tags.join('')}</head>`)
}

async function spa(request, env, url, host) {
  const m = url.pathname.match(/^\/@([a-z0-9._-]+)(?:\/|$)/i)
  let slug = m ? m[1].toLowerCase() : null
  if (slug) {
    const to = await env.JOYMAP_KV.get(`redirect:${slug}`) // slug antigo: 90 dias de redirecionamento
    if (to && SLUG.test(to)) return Response.redirect(`${url.origin}${url.pathname.replace(/^\/@[^/]+/i, `/@${to}`)}${url.search}`, 301)
  }
  const hostSlug = !slug && url.pathname === '/' ? await slugForHost(env, host) : null
  slug ||= hostSlug
  // rota sem extensão = tela da SPA: pede o index direto (o serviço de assets redirecionaria /@x para /%40x)
  const isRoute = !/\.[a-z0-9]+$/i.test(url.pathname)
  const res = await env.ASSETS.fetch(isRoute ? new Request(new URL('/', url), request) : request)
  const isHtml = (res.headers.get('content-type') || '').includes('text/html')
  if (!isHtml) return res
  let html = await res.text()
  if (hostSlug) html = html.replace('</head>', () => `<meta name="jm-slug" content="${esc(hostSlug)}"></head>`)
  if (slug && SLUG.test(slug)) {
    const raw = await env.JOYMAP_KV.get(`meta:${slug}`)
    if (raw) { try { html = injectMeta(html, JSON.parse(raw)) } catch { /* meta inválida: segue com o padrão */ } }
  }
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  headers.set('cache-control', 'public, max-age=0, must-revalidate')
  return new Response(html, { status: 200, headers })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const host = url.hostname.toLowerCase()
    const p = url.pathname
    let res
    if ((request.method === 'GET' || request.method === 'HEAD') && (p === '/geo')) res = geo(request)
    else if (p === '/ph' || p.startsWith('/ph/')) res = await posthogProxy(request, env, url)
    else if (request.method === 'GET' || request.method === 'HEAD') {
      const mm = p.match(/^\/m\/([^/]+)\.json$/)
      if (mm) {
        // domínio próprio: /m/_.json devolve o mapa do host
        const slug = mm[1] === '_' ? await slugForHost(env, host) : mm[1].toLowerCase()
        res = slug ? await mapJson(slug, env) : err('not_found', 'Este mapa não está disponível', 404)
      } else if (p.startsWith('/api/')) res = err('not_found', 'Rota não encontrada', 404)
      else res = await spa(request, env, url, host)
    } else res = err('invalid_input', 'Método não aceito', 405)
    const out = new Response(res.body, res)
    out.headers.set('x-content-type-options', 'nosniff')
    return out
  },
}
