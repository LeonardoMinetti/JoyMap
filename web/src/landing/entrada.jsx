import React, { useEffect, useRef, useState } from 'react'
import { Link } from '../lib/router.jsx'
import LogoWrite from '../lib/LogoWrite.jsx'
import { Phone, Native } from './device.jsx'
import { PubPreview, MAP_THEME, PLACES6, PLACES, DEMO_THEME } from './pubpreview.jsx'
import MapCanvas from '../MapCanvas.jsx'
import MapSnippet from '../lib/MapSnippet.jsx'
import { SAMPLE_ICON } from '../iconcat.js'
import { comVista } from './passos.jsx'
import './entrada.css'

// Abertura da página inicial: colagem com paradas em foto ligadas por uma rota.
// 1) o logo se escreve  2) os recortes sobem das bordas  3) ao rolar, a colagem se abre e o mapa aparece no meio.

const art = (n) => `${import.meta.env.BASE_URL}art/entrada/${n}.webp`
const adesivo = (n) => `${import.meta.env.BASE_URL}art/adesivos/${n}.webp`

// [foto, lado, distância da borda vw, base vh, largura vw, camada, giro°, entrada s, celular?]
const PECAS = [
  // fundo: a cidade sobe primeiro
  ['palmeiras', 'l', -1, 42, 11, 0, -4, 0.8],
  ['ponte', 'l', 1, 37, 25, 1, 0, 0.6, true],
  ['copan', 'r', -1, 37, 14, 0, 0, 0.7],
  ['torre', 'r', 23, 15, 8, 1, 0, 0.9],
  // esquerda, de trás para a frente
  ['duda-lu', 'l', -3, 14, 21, 3, 0, 1.2, true],
  ['fritas', 'l', 22, 20, 7, 2, 9, 1.55],
  ['trilha', 'l', 15, 12, 10, 4, -3, 1.6],
  ['sushi', 'l', 1, 7, 12, 6, -8, 1.4],
  ['latte', 'l', 22, 5, 10, 5, -10, 1.7],
  ['sorvete', 'l', 17, -4, 10, 6, 8, 1.65, true],
  ['croissant', 'l', -5, -7, 18, 7, -8, 1.0, true],
  // base
  ['tacos', 'l', 9, -7, 19, 7, 7, 1.3, true],
  ['bonde', 'l', 27, -3, 13, 8, 0, 1.35],
  ['ramen', 'l', 39, -11, 15, 8, -5, 1.1, true],
  ['donut', 'l', 53, -5, 9, 9, 12, 1.55, true],
  ['bola', 'l', 61, -6, 8, 8, -12, 1.5],
  ['pizza', 'r', 27, -13, 16, 7, 6, 1.2, true],
  ['pedal', 'r', 19, -1, 15, 8, 0, 1.45, true],
  ['acai', 'r', 11, -8, 14, 9, -8, 1.35, true],
  // direita
  ['surfe', 'r', 5, 49, 19, 4, -5, 1.9],
  ['bia-caio', 'r', -2, 14, 21, 3, 0, 1.25, true],
  ['martini', 'r', 16, 9, 9, 4, -10, 1.75],
  ['coquetel', 'r', 25, 6, 6, 5, 8, 1.8],
  ['panquecas', 'r', 6, 4, 13, 6, 5, 1.5],
  ['burger', 'r', 1.5, 2.5, 19, 12, 5, 1.05, true],
  // folhas na frente, fechando os cantos
  ['folhas', 'l', -8, -5, 17, 9, 16, 0.95, true],
  ['folhas', 'r', -8, -5, 16, 11, -16, 1.0],
]
// miniaturas de reels (demonstração) [foto, lado, distância vw, topo %, largura vw, giro°, legenda, celular?]
const REELS = [
  ['sushi', 'l', 23.5, 35, 6.6, -8, 'Japonês', true],
  ['latte', 'l', 10.5, 13, 5.8, 7, 'Café'],
  ['pizza', 'r', 10.5, 13, 5.8, -7, 'Pizza'],
  ['burger', 'r', 23.5, 34, 6.6, 8, 'Smash', true],
]
const foto = (n) => `${import.meta.env.BASE_URL}photos/${n}.jpg`
const emoji = (n) => `lib:fluent3d:${n}`
const NO_MAPA = comVista(DEMO_THEME, { lat: -23.572, lon: -46.652, zoom: 12.6 }, { mapLabels: true })
// o mapa de fundo mostra os mesmos pins em emoji
const CHAO = { ...NO_MAPA, cluster: false, pinSize: 90, categories: NO_MAPA.categories.map((c) => (SAMPLE_ICON.fluent3d[c.id] ? { ...c, icon: emoji(SAMPLE_ICON.fluent3d[c.id]) } : c)) }
const NO_CHAO = PLACES.slice(0, 12)
// paradas ligadas pela rota: um recorte de mapa real com o pin em emoji [categoria, x %, y %, rótulo, emoji, cor, lat, lon]
const PARADAS = [
  ['comer', 8, 34, 'Comer', 'hamburger', '#E0391C', -23.5666, -46.6908],
  ['cafes', 20, 18, 'Cafés', 'hot-beverage', '#8A5A2B', -23.5546, -46.6903],
  ['viajar', 80, 18, 'Viajar', 'balloon', '#1F6FE5', -23.5868, -46.6590],
  ['jogar', 92, 34, 'Jogar', 'trophy', '#1E8E4E', -23.5486, -46.6650],
]
const TEMA_PARADAS = { ...DEMO_THEME, tone: 'light', shape: 'drop', categories: PARADAS.map(([id, , , name, e, color]) => ({ id, name, color, icon: emoji(e) })) }
const ROTA = 'M8 34 C4 22 14 26 20 18 S32 6 40 12 S56 18 62 10 S76 10 80 18 S96 22 92 34'

export function Entrada() {
  const ref = useRef(null)
  const [p, setP] = useState(0)
  const [fase, setFase] = useState(0)
  useEffect(() => {
    const rolar = () => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect(), total = r.height - window.innerHeight
      setP(total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 0)
    }
    rolar()
    window.addEventListener('scroll', rolar, { passive: true }); window.addEventListener('resize', rolar)
    const parado = matchMedia('(prefers-reduced-motion: reduce)').matches
    const t = setTimeout(() => setFase(1), parado ? 0 : 2600) // depois do logo escrito, entra a frase
    return () => { clearTimeout(t); window.removeEventListener('scroll', rolar); window.removeEventListener('resize', rolar) }
  }, [])
  const suave = (a, b) => { const x = Math.min(1, Math.max(0, (p - a) / (b - a))); return x * x * (3 - 2 * x) }
  const abre = suave(0.05, 0.6), mapa = suave(0.18, 0.62), rota = suave(0.3, 0.85), texto = 1 - suave(0.08, 0.3)
  return (
    <section ref={ref} className={'sec en' + (fase ? ' en-fase' : '')} aria-label="Abertura">
      <div className="en-palco" style={{ '--some': 1 - suave(0.28, 0.46) }}>
        <div className="en-pontos" />
        {/* o fundo acompanha o movimento: céu inteiro e, ao rolar, o amarelo da marca com o desenho das ruas */}
        <div className="en-ceu" aria-hidden="true">
          <i className="en-nuvens" style={{ translate: `${p * -12}vw 0`, opacity: 0.85 * (1 - suave(0.18, 0.36)) }} />
          {/* o amarelo da marca sobe de baixo e toma o céu */}
          <i className="en-sol" style={{ clipPath: `circle(${suave(0.16, 0.52) * 150}% at 50% 108%)` }} />
        </div>
        <div className="en-chao" style={{ '--chao': suave(0.42, 0.7) * 0.42 }} aria-hidden="true">{p > 0.2 && <MapCanvas places={NO_CHAO} theme={CHAO} symbols={{}} interactive={false} />}</div>
        {PECAS.map(([n, lado, x, y, w, z, giro, d, cel], i) => (
          <div key={n + lado} className={'en-peca en-p-' + n + (cel ? ' en-cel' : '') + ' en-' + lado}
            style={{ [lado === 'l' ? 'left' : 'right']: `${x}vw`, bottom: `${y}vh`, width: `calc(${w}vw * var(--esc, 1))`, zIndex: z,
              translate: `${(lado === 'l' ? -1 : 1) * abre * (y > 20 ? 9 : 5)}vw ${abre * (y < 0 ? 5 : -z * 1.1)}vh` }}>
            <img src={n === 'folhas' ? art(n) : adesivo(n)} alt="" draggable="false" style={{ '--giro': `${giro}deg`, animationDelay: `${d}s, ${d + 1.2}s`, animationDuration: `1.1s, ${7 + (i % 4)}s` }} />
          </div>
        ))}

        {REELS.map(([n, lado, x, y, w, giro, legenda, cel], i) => (
          <figure key={n} className={'en-reel ' + lado + (cel ? ' en-cel' : '')} aria-hidden="true"
            style={{ [lado === 'l' ? 'left' : 'right']: `${x}vw`, top: `${y}%`, '--w': `${w}vw`, '--giro': `${giro}deg`, animationDelay: `${2.5 + i * 0.22}s`, translate: `${(lado === 'l' ? -1 : 1) * abre * 12}vw ${-abre * 6}vh` }}>
            <img src={foto(n)} alt="" draggable="false" /><i /><figcaption>{legenda}</figcaption>
          </figure>
        ))}

        <svg className="en-rota" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style={{ clipPath: `inset(0 ${100 - (6 + rota * 90)}% 0 0)` }}>
          <path d={ROTA} />
        </svg>
        {PARADAS.map(([id, x, y, t, , , lat, lon], i) => (
          <div key={id} className="en-parada" style={{ left: `clamp(52px, ${x}%, calc(100% - 52px))`, top: `${y}%`, animationDelay: `${2.2 + i * 0.18}s` }} aria-hidden="true">
            <span><MapSnippet place={{ name: t, category: id, lat, lon }} theme={TEMA_PARADAS} symbols={{}} pinSize={190} /></span><b>{t}</b>
          </div>
        ))}

        <div className="en-meio" style={{ opacity: texto, translate: `0 ${-(1 - texto) * 6}vh`, pointerEvents: texto > 0.5 ? 'auto' : 'none' }}>
          <div className="en-logo"><LogoWrite height="100%" /></div>
          <div className="en-tx">
            <h1 className="d">Suas indicações merecem um mapa.</h1>
            <div className="row wrap" style={{ gap: 12, justifyContent: 'center' }}>
              <Link className="btn dk btn-lg" to="/entrar?criar=1">Pedir convite</Link>
              <Link className="btn ln btn-lg" to="/@demo">Ver um mapa de exemplo</Link>
            </div>
          </div>
        </div>

        <h2 className="d en-chamada" style={{ opacity: suave(0.4, 0.6) }}>Do seu feed para o mapa.</h2>
        <div className="en-fone" style={{ translate: `-50% ${(1 - mapa) * 110}%`, visibility: mapa > 0.01 ? 'visible' : 'hidden' }}>
          <Phone h={560} label="Mapa de demonstração de um criador">
            <Native h={560} theme={MAP_THEME}><PubPreview name="Sabor da Cidade" handle="sabordacidade.demo" theme={MAP_THEME} places={PLACES6} view="map" /></Native>
          </Phone>
        </div>

        <span className="en-role" style={{ opacity: 1 - suave(0, 0.08) }} aria-hidden="true">role para abrir o mapa ↓</span>
      </div>
    </section>
  )
}
