import L from 'leaflet'
import 'maplibre-gl/dist/maplibre-gl.css'
import '@maplibre/maplibre-gl-leaflet'
import './basemap.css'

// Base vetorial gratuita e sem chave (OpenFreeMap, dados © OpenStreetMap), usando os estilos nativos como foram desenhados.
const STYLES = { light: 'positron', bright: 'bright', fiord: 'fiord', dark: 'dark' }
const LEGACY = { sepia: 'bright', liberty: 'bright', mint: 'bright', blue: 'fiord' } // tons antigos (Snazzy) dos mapas já salvos
export const styleName = (tone) => STYLES[tone] || STYLES[LEGACY[tone]] || 'positron'
const cache = {}
const load = (name) => (cache[name] ||= fetch(`https://tiles.openfreemap.org/styles/${name}`).then((r) => { if (!r.ok) throw new Error('style'); return r.json() }).catch((e) => { delete cache[name]; throw e }))

export const ATTRIBUTION = '© <a href="https://openmaptiles.org" target="_blank" rel="noopener">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'

// REGRA DO PRODUTO: em qualquer mapa (principalmente no celular) o crédito pesa o mínimo possível.
// O nome OpenFreeMap é opcional (README deles) e não aparece. OpenMapTiles e OpenStreetMap são obrigatórios:
// aparecem pequenos só no primeiro mapa da visita, recolhem no botão "i" em 5 segundos ou ao primeiro toque,
// e os mapas seguintes já abrem recolhidos.
const credited = new WeakSet()
let shown = false // o crédito aberto já foi apresentado nesta visita
function foldCredit(map) {
  const box = map.attributionControl?.getContainer()
  if (!box || credited.has(map)) return
  credited.add(map)
  let timer
  const fold = (on) => {
    clearTimeout(timer)
    if (on) shown = true
    box.classList.toggle('folded', on)
    for (const [k, v] of [['role', 'button'], ['tabindex', '0'], ['aria-label', 'Créditos do mapa'], ['title', 'Créditos do mapa']]) on ? box.setAttribute(k, v) : box.removeAttribute(k)
  }
  const open = (e) => {
    if (!box.classList.contains('folded')) return
    e.preventDefault(); e.stopPropagation()
    fold(false); timer = setTimeout(() => fold(true), 5000)
  }
  L.DomEvent.disableClickPropagation(box)
  box.addEventListener('click', open)
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(e) })
  if (shown) fold(true)
  else {
    timer = setTimeout(() => fold(true), 5000)
    const el = map.getContainer(), kinds = ['pointerdown', 'touchstart', 'wheel']
    const touched = (e) => { if (box.contains(e.target)) return; kinds.forEach((k) => el.removeEventListener(k, touched, true)); fold(true) }
    kinds.forEach((k) => el.addEventListener(k, touched, { capture: true, passive: true }))
  }
  map.once('unload', () => clearTimeout(timer))
}

// O plugin ajusta o desenho no quadro seguinte (após zoom ou mudança de tamanho). Se o mapa for fechado nesse
// intervalo, a versão original quebra com "getZoom of null": esta repete o ajuste e confere antes se ainda há mapa.
function guardTransition(layer) {
  layer._transitionEnd = function () {
    L.Util.requestAnimFrame(() => {
      const map = this._map, gl = this._glMap
      if (!map || !gl) return
      const center = map.getCenter(), zoom = map.getZoom()
      L.DomUtil.setTransform(gl._actualCanvas, map.latLngToContainerPoint(map.getBounds().getNorthWest()), 1)
      gl.once('moveend', () => { if (this._map && this._glMap) this._zoomEnd() })
      gl.jumpTo({ center, zoom: zoom - 1 })
    })
  }
}

// Adiciona ao mapa Leaflet uma camada vetorial com o estilo `tone`; devolve uma função que remove a camada.
export function addBasemap(map, tone, { labels = true, labelOpacity = 1, attribution = true } = {}) {
  let layer = null, dead = false
  load(styleName(tone)).then((st) => {
    if (dead) return
    const style = JSON.parse(JSON.stringify(st))
    if (!labels) style.layers = style.layers.filter((l) => l.type !== 'symbol')
    else if (labelOpacity < 1) for (const l of style.layers) if (l.type === 'symbol') { l.paint = l.paint || {}; l.paint['text-opacity'] = labelOpacity; l.paint['icon-opacity'] = labelOpacity }
    layer = L.maplibreGL({ style, attribution: attribution ? ATTRIBUTION : '', interactive: false, padding: 0.2 })
    guardTransition(layer)
    layer.addTo(map)
    if (attribution) foldCredit(map)
  }).catch(() => {})
  return () => { dead = true; if (layer) map.removeLayer(layer) }
}
