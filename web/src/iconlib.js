import { useSyncExternalStore } from 'react'
import { LIBS, LIB_ID } from './iconcat.js'
import { withBase } from './lib/base.js'

// Bibliotecas de símbolos (carregadas sob demanda, uma por estilo). Id do símbolo: "lib:<estilo>:<nome>".
const loaders = { fluent3d: () => import('./iconlib/fluent3d.json'), noto: () => import('./iconlib/noto.json'), silhueta: () => import('./iconlib/silhueta.json') }
const data = {}, pending = {}
let version = 0
const subs = new Set()
const bump = () => { version++; subs.forEach((f) => f()) }

export function loadLib(set) {
  if (data[set] || !loaders[set]) return Promise.resolve()
  return (pending[set] ||= loaders[set]().then((m) => { data[set] = m.default || m; bump() }).catch(() => { delete pending[set] }))
}
export const useLibVersion = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => version)

// Resolve "lib:noto:pizza" -> { set, name, color, vb, body } (ou null enquanto carrega / se não existir).
export function libIcon(id) {
  const m = LIB_ID.exec(id || '')
  if (!m) return null
  const [, set, name] = m
  const lib = LIBS[set]
  // imagens prontas (3D): cada arquivo só é baixado quando aparece na tela
  if (lib.png) return lib.cat.some((c) => c[0] === name) ? { set, name, color: true, src: withBase(`/${lib.png}/${name}.png`) } : null
  loadLib(set)
  const body = data[set]?.[name]
  return body ? { set, name, color: LIBS[set].color, vb: LIBS[set].vb, body } : null
}
export const isLib = (id) => LIB_ID.test(id || '')

const uri = (vb, body) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`)
// HTML do símbolo da biblioteca no tamanho `s`; `c` = cor dos desenhos de uma cor só.
export function libHtml(ic, s, c = 'currentColor') {
  if (ic.src) return `<img src="${ic.src}" width="${s}" height="${s}" alt="" draggable="false" style="display:block"/>`
  if (ic.color) return `<img src="${uri(ic.vb, ic.body)}" width="${s}" height="${s}" alt="" draggable="false" style="display:block"/>`
  return `<svg width="${s}" height="${s}" viewBox="${ic.vb}" style="display:block;color:${c};fill:${c}">${ic.body}</svg>`
}
