// Limites de abuso: quantidade de pedidos por janela, tamanho do corpo e conferência de imagens enviadas.
import { getConnInfo } from '@hono/node-server/conninfo'

const MIN = 60000
// [pedidos, janela]. "email" conta por endereço digitado; os demais, por IP.
export const LIMITS = {
  email: [5, 15 * MIN],
  access: [20, 15 * MIN], // pedir link de acesso e candidatura
  report: [10, 60 * MIN],
  event: [300, 10 * MIN],
}
export const BODY_MAX = 1024 * 1024
export const ROUTES_BODY_MAX = 12 * 1024 * 1024 // roteiros levam fotos de produtos embutidas

// Contador em memória (um servidor só). Reiniciar zera.
export function makeLimiter(now = Date.now) {
  const hits = new Map()
  return (kind, key) => {
    const [max, window] = LIMITS[kind]
    const t = now()
    if (hits.size > 10000) for (const [k, v] of hits) if (v.until <= t) hits.delete(k)
    const id = `${kind}:${key}`
    let h = hits.get(id)
    if (!h || h.until <= t) hits.set(id, h = { n: 0, until: t + window })
    h.n += 1
    return h.n <= max
  }
}

// IP da conexão. X-Forwarded-For é escrito por quem pede: só vale atrás de um proxy nosso (TRUST_PROXY=on), e só a última entrada.
export function clientIp(c, trustProxy = process.env.TRUST_PROXY === 'on') {
  if (trustProxy) {
    const last = String(c.req.header('x-forwarded-for') || '').split(',').pop().trim()
    if (last) return last
  }
  try { return getConnInfo(c).remote.address || 'local' } catch { return 'local' }
}

// Em HTTP/1.1 o corpo vem com Content-Length (que o Node faz valer) ou em pedaços. O app nunca envia em pedaços,
// então esses são recusados; assim o tamanho é conhecido antes de ler qualquer coisa.
export async function limitBody(c, next) {
  if (c.req.header('transfer-encoding')) return c.json({ error: 'envio_sem_tamanho' }, 411)
  const max = c.req.path === '/api/creator/routes' ? ROUTES_BODY_MAX : BODY_MAX
  if (Number(c.req.header('content-length') || 0) > max) return c.json({ error: 'envio_grande' }, 413)
  await next()
}

// o conteúdo tem de ser mesmo uma imagem do tipo declarado
export function isImage(buf, mime) {
  if (mime === 'image/jpeg') return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  if (mime === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (mime === 'image/webp') return buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP'
  return false
}
