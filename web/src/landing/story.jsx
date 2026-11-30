import React, { useMemo } from 'react'
import MapCanvas from '../MapCanvas.jsx'
import { DEMO_THEME } from './pubpreview.jsx'
import { foto, Lugar, ponto, useCaixa, comVista, porId } from './passos.jsx'
import { useCycle, useEver, useInView, useMedia, usePause, useReducedMotion } from './motion.jsx'
import './story.css'

// Feed x mapa. Mensagens, publicações e lugares são de demonstração.
// o seguidor pergunta no direct; à esquerda quem cria procura nos próprios posts, à direita o mapa dele responde
const PERGUNTAS = [
  { id: 1, busca: 'japonês', foto: 'sushi', texto: 'Qual era aquele japonês que você postou?', duvidas: ['Acho que foi em março…', 'Ou foi só nos stories?'] },
  { id: 4, busca: 'café', foto: 'latte', texto: 'Me passa aquele café que você indicou?', duvidas: ['Era o daquele domingo?', 'Não lembro o nome…'] },
  { id: 9, busca: 'pizza', foto: 'pizza', texto: 'E a pizza daquele story, onde é?', duvidas: ['O story já saiu do ar…', 'Será que eu salvei?'] },
]
const MEUS = ['pizza', 'latte', 'burger', 'bolo', 'drink', 'massa', 'sushi', 'brunch', 'croissant', 'ramen', 'espresso', 'sorvete', 'tacos', 'cafe', 'petisco'].map(foto)
const NO_MAPA = [1, 4, 9, 5, 6, 3, 12, 7].map(porId)
const Dono = ({ children }) => <span className="cp-dono"><img src={foto('rafa')} alt="" />{children}</span>

function Cena() {
  const [ref, on] = useInView(0.3)
  const rm = useReducedMotion()
  const { paused } = usePause()
  const ever = useEver(on)
  const i = useCycle(PERGUNTAS.flatMap(() => [1500, 1100, 3600]), { on, rm, paused, rmFrame: 2 })
  const q = Math.floor(i / 3), f = i % 3
  const atual = PERGUNTAS[q]
  const lugar = porId(atual.id)
  const estreito = useMedia('(max-width:520px)')
  const [caixa, t] = useCaixa()
  const vista = estreito ? { lat: -23.5705, lon: -46.663, zoom: 11.8 } : { lat: -23.5765, lon: -46.663, zoom: 12.8 }
  const tema = useMemo(() => comVista(DEMO_THEME, vista, { mapLabels: true }), [vista.zoom])
  const [px, py] = ponto(lugar, vista, t)
  return (
    <div ref={ref} className={'cp-mp' + (on && !paused ? ' corre' : '')}>
      <div className="cp-pergunta">
        <i aria-hidden="true" style={{ backgroundImage: `url(${foto('duda-lu')})` }} />
        <p key={q}><small>Um seguidor no seu direct</small>{atual.texto}</p>
      </div>
      <div className="cp-duas">
        <div className="cp-quadro cp-feed">
          <div className="cp-topo"><Dono>Seus posts</Dono><span className="cp-selo">Sem JoyMap</span></div>
          <div className="cp-rolo" aria-hidden="true">{[...MEUS, ...MEUS].map((img, n) => <img key={n} src={img} alt="" loading="lazy" />)}</div>
          <div className="cp-pensa" key={q}>
            <span>{atual.duvidas[0]}</span>
            <span className={f === 2 ? '' : 'depois'}>{atual.duvidas[1]}</span>
          </div>
          <div className="cp-status"><span className="gira" />Procurando nos seus posts…</div>
        </div>
        <div ref={caixa} className={'cp-quadro cp-mapa' + (f >= 1 ? ' achou' : '')}>
          {ever && <MapCanvas key={vista.zoom} places={NO_MAPA} theme={tema} symbols={{}} interactive={false} />}
          <div className="cp-topo"><Dono>Seu mapa</Dono><span className="cp-selo">Com JoyMap</span></div>
          <div className="cp-busca"><i aria-hidden="true" /><em key={atual.busca} className="digita">{atual.busca}</em></div>
          {f >= 1 && <React.Fragment key={q}><i className="cp-onda" style={{ left: px, top: py }} /><img className="cp-alvo" src={foto(atual.foto)} alt="" style={{ left: px, top: py }} /></React.Fragment>}
          <div className={'cp-achado' + (f === 2 ? '' : ' fora')}><img src={foto(atual.foto)} alt="" /><div><b>{lugar.name}</b><span><Lugar />{lugar.neighborhood}</span></div><em>Indicação sua</em></div>
        </div>
      </div>
    </div>
  )
}

export function FeedVsMap() {
  return (
    <section className="sec cp" aria-labelledby="comparativo">
      <div className="w col" style={{ gap: 36 }}>
        <div className="sec-h c"><h2 id="comparativo" className="d h-sec">O mesmo conteúdo. <span>Muito mais possibilidades.</span></h2><p className="cp-sub">Perguntaram de novo? Mande o link do seu mapa.</p></div>
        <Cena />
        <p className="xs mut c">Mensagens, publicações e lugares de demonstração. Créditos das fotos: /creditos-fotos.txt.</p>
      </div>
    </section>
  )
}
