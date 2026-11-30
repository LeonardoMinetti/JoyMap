import React, { useEffect, useRef, useState } from 'react'
import MapCanvas from '../MapCanvas.jsx'
import raw from '../brand/logo.svg?raw'
import { applyTemplate, catOf, TEMPLATES } from '../theme.jsx'
import { DEMO_THEME, PLACES, makeTheme } from './pubpreview.jsx'
import { useCycle, useEver, useFit, useMedia, useScene } from './motion.jsx'
import './passos.css'

// TESTE LOCAL (versão 6): os quatro passos sem moldura de celular, com o mapa, os pinos e os modelos do próprio app.
// Pessoas, publicações e lugares são de demonstração.
const art = (n) => `${import.meta.env.BASE_URL}art/entrada/${n}.webp`
const foto = (n) => `${import.meta.env.BASE_URL}photos/${n}.jpg`
const LOGO = [...raw.matchAll(/ d="([^"]+)"/g)].map((m) => m[1])
const Logo = ({ w }) => <svg viewBox="0 0 37 17" width={w} aria-label="JoyMap">{LOGO.map((d, i) => <path key={i} d={d} fill="currentColor" />)}</svg>
const Lugar = () => <svg className="pm-ic" viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zM12 7.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" /></svg>

/* ---------- 1 · autorização ---------- */
const W = 480, H = 480
// [imagem, quando, legenda, lugar, tipo, x, y]
const POSTS = [
  [foto('latte'), 'há 2 dias', 'Latte com quintal', 'Vila Madalena', 'Foto', 10, 4],
  [art('c-trilha'), 'há 1 semana', 'Trilha de manhã', 'Cantareira', 'Reel', 10, 144],
  [foto('burger'), 'há 3 semanas', 'Smash de sexta', 'Itaim Bibi', 'Reel', 10, 284],
  [art('c-surfe'), 'há 5 dias', 'Onda boa cedinho', 'Maresias', 'Foto', 340, 4],
  [foto('sushi'), 'há 2 semanas', 'Balcão japonês', 'Liberdade', 'Foto', 340, 144],
  [art('c-ponte'), 'há 1 mês', 'Pôr do sol na ponte', 'Brooklin', 'Reel', 340, 284],
]
function Conectar() {
  const cena = useScene()
  const f = useCycle([1200, 800, 420, 420, 420, 420, 420, 420, 3600], cena)
  // no celular: quatro publicações maiores, em duas fileiras, para o texto ficar legível
  const mini = useMedia('(max-width: 600px)')
  const larg = mini ? 350 : W, alt = mini ? 592 : H, meio = [larg / 2, mini ? 226 : 207]
  const posts = mini ? [0, 3, 1, 4].map((i, k) => [...POSTS[i].slice(0, 5), k % 2 ? 192 : 8, k < 2 ? 4 : 366]) : POSTS
  const [ref, s] = useFit(larg)
  const ligado = f >= 1, n = Math.max(0, Math.min(posts.length, f - 1))
  return (
    <div ref={ref} className={'pm p1' + (mini ? ' mini' : '')} style={{ minHeight: alt * s }}>
      <div className="p1-in" role="img" aria-label="Depois da autorização, publicações de demonstração se ligam ao JoyMap. A senha não passa pelo JoyMap." style={{ width: larg, height: alt, transform: `translateX(-50%) scale(${s})` }}>
        <svg className="p1-fios" viewBox={`0 0 ${larg} ${alt}`}>
          {posts.map((p, i) => {
            const x = p[5] < larg / 3 ? p[5] + (mini ? 150 : 130) : p[5], y = p[6] + (mini ? 78 : 63)
            return <g key={i} className={i < n ? 'on' : ''}>
              <line x1={meio[0]} y1={meio[1]} x2={x} y2={y} pathLength="1" />
              <circle className="ponta" cx={x} cy={y} r="4.5" />
            </g>
          })}
        </svg>
        {posts.map(([img, quando, leg, onde, tipo, x, y], i) => (
          <figure key={leg} className={'p1-post' + (i < n ? ' on' : '')} style={{ left: x, top: y }}>
            <div className="foto"><img src={img} alt="" /><em>{tipo === 'Reel' ? '▶ Reel' : 'Foto'}</em></div>
            <figcaption><b>{leg}</b><span><Lugar />{onde}</span><small>{quando}</small></figcaption>
          </figure>))}
        <div className={'p1-no' + (ligado ? ' on' : '')}><Logo w={82} /></div>
        <div className={'p1-chave' + (ligado ? ' on' : '')}><i />{ligado ? 'Conta conectada' : 'Autorizar leitura'}</div>
        <div className="p1-conta"><b>{n}</b> de {posts.length} publicações lidas</div>
        <div className="p1-regras"><span><b>Lemos</b> legenda, local e data</span><span className="nao"><b>Nunca</b> senha nem mensagens</span></div>
      </div>
    </div>
  )
}

/* ---------- mapa de verdade, com posições calculadas para ligar elementos aos pinos ---------- */
const proj = (lat, lon, z) => { const sc = 256 * 2 ** z, sin = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * sc, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * sc] }
function useCaixa() {
  const ref = useRef(null)
  const [t, setT] = useState([560, 470])
  useEffect(() => {
    const ro = new ResizeObserver(() => ref.current && setT([ref.current.clientWidth, ref.current.clientHeight]))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, t]
}
const ponto = (p, v, [w, h]) => { const a = proj(p.lat, p.lon, v.zoom), c = proj(v.lat, v.lon, v.zoom); return [w / 2 + a[0] - c[0], h / 2 + a[1] - c[1]] }
const comVista = (base, v, extra = {}) => makeTheme({ ...base, start: 'pick', startView: v, pinSize: 100, mapLabels: true, labelDensity: 45, selected: 'outline', ...extra })
const porId = (id) => PLACES.find((p) => p.id === id)

/* ---------- 2 · publicação vira ponto ---------- */
const ACHADOS = [
  [9, foto('pizza'), 'Noite de pizza na ', 'Pizza Exemplo'],
  [5, foto('burger'), 'O smash da ', 'Burger Exemplo'],
  [6, foto('bolo'), 'Fila que vale: ', 'Doceria Exemplo'],
  [1, foto('sushi'), 'Combinado no ', 'Izakaya Exemplo'],
  [7, foto('drink'), 'Drink autoral no ', 'Bar Exemplo'],
]
function Pontos() {
  const cena = useScene()
  const ever = useEver(cena.on)
  const f = useCycle([...ACHADOS.flatMap(() => [800, 1000, 900]), 3600], cena)
  const [ref, t] = useCaixa()
  const estreito = t[0] < 460
  const vista = { lat: -23.576, lon: estreito ? -46.668 : -46.672, zoom: estreito ? 12.4 : 13 }
  const tema = React.useMemo(() => comVista(DEMO_THEME, vista), [vista.lon, vista.zoom])
  const fim = f === ACHADOS.length * 3
  const k = Math.min(ACHADOS.length - 1, Math.floor(f / 3)), etapa = fim ? 2 : f % 3
  const n = fim ? ACHADOS.length : k + (etapa === 2 ? 1 : 0)
  const lista = React.useMemo(() => ACHADOS.slice(0, n).map((a) => porId(a[0])), [n])
  const [id, img, antes, nome] = ACHADOS[k]
  const lugar = porId(id), [px, py] = ponto(lugar, vista, t)
  return (
    <div ref={ref} className="pm pm-mapa p2" role="img" aria-label="O nome do lugar é reconhecido em cada publicação e marcado no mapa.">
      {ever && <MapCanvas key={vista.zoom} places={lista} theme={tema} symbols={{}} interactive={false} />}
      {!fim && etapa >= 1 && <>
        <i key={'o' + k} className="p2-onda" style={{ left: px, top: py }} />
      </>}
      {!fim && <div key={k} className={'p2-post' + (etapa >= 1 ? ' lido' : '')}>
        <div className="topo"><img src={art('rafa')} alt="" /><b>@criador_demo</b></div>
        <img className="grande" src={img} alt="" />
        <p>{antes}<mark>{nome}</mark></p>
        <small><Lugar />{lugar.neighborhood}</small>
      </div>}
      <div className="p2-barra">
        <b>{n}<small>{n === 1 ? 'lugar' : 'lugares'}</small></b>
        <div>{ACHADOS.slice(0, n).reverse().map(([i, foto2]) => <span key={i}><img src={foto2} alt="" /><em>{porId(i).neighborhood}</em></span>)}{!n && <em className="vazio">Lendo suas publicações…</em>}</div>
      </div>
    </div>
  )
}

/* ---------- 3 · estúdio: os modelos do app aplicados ao mapa ---------- */
const MODELOS = ['solar', 'noite', 'mare', 'doce'].map((id) => TEMPLATES.find((x) => x.id === id))
const CRIADOR = { solar: ['Sabor da Cidade', 'rafa'], noite: ['Noite Boa', 'bia-caio'], mare: ['Mar e Mesa', 'c-surfe'], doce: ['Grão & Pausa', 'duda-lu'] }
const BLOCOS = [['Agenda', 'Marcas', 'Roteiros'], [1, 0, 1], [1, 1, 1], [0, 1, 1], [1, 0, 0]]
const FORMAS = ['drop', 'circle', 'square', 'hex']
const VISTA3 = { lat: -23.575, lon: -46.656, zoom: 12.25 }
const SEIS = [9, 5, 3, 6, 7, 1].map(porId)
const TEMAS = MODELOS.map((m) => comVista(applyTemplate(DEMO_THEME, m), VISTA3, { mapLabels: false }))
function Cara() {
  const cena = useScene()
  const ever = useEver(cena.on)
  const f = useCycle([3000, 3000, 3000, 3000], { ...cena, rmFrame: 0 })
  const m = MODELOS[f], tema = TEMAS[f], [nome, av] = CRIADOR[m.id]
  return (
    <div className="pm p3" role="img" aria-label="O mapa muda de modelo, tom, cor e formato de pino, e blocos da página podem ser ligados ou ocultados.">
      <div className="p3-cab" style={{ background: m.t.bg, color: tema.fg }}>
        <img src={art(av)} alt="" style={{ borderColor: m.t.accent }} />
        <div><b key={nome}>{nome}</b><span>joymap.com.br/@criador_demo</span></div>
        <em style={{ background: m.t.accent }}>Pré-visualização</em>
      </div>
      {/* um mapa por modelo, já carregado: a troca é uma passagem suave, sem tela em branco */}
      <div className="p3-mapa">{ever && TEMAS.map((t, i) => <div key={MODELOS[i].id} className={'p3-camada' + (i === f ? ' on' : '')}><MapCanvas places={SEIS} theme={t} symbols={{}} interactive={false} /></div>)}</div>
      <div className="p3-painel">
        <label>Modelo</label>
        <div className="chips">{MODELOS.map((x, i) => <span key={x.id} className={i === f ? 'on' : ''}><i style={{ background: x.t.accent }} />{x.name}</span>)}</div>
        <label>Pino</label>
        <div className="formas">{FORMAS.map((s) => <span key={s} className={s === m.t.shape ? 'on' : ''}><i className={s} style={{ background: s === m.t.shape ? m.t.accent : undefined }} /></span>)}</div>
        <label>Blocos</label>
        <div className="blocos">{BLOCOS[0].map((b, i) => <span key={b} className={BLOCOS[f + 1][i] ? 'on' : ''}>{b}<i style={BLOCOS[f + 1][i] ? { background: '#1FA97F' } : undefined} /></span>)}</div>
      </div>
    </div>
  )
}

/* ---------- 4 · um link que abre o mapa ---------- */
const VISTA4 = { lat: -23.578, lon: -46.656, zoom: 12.25 }
const TEMA4 = comVista(DEMO_THEME, VISTA4, { mapLabels: false })
function Link4() {
  const cena = useScene()
  const ever = useEver(cena.on)
  const f = useCycle([2300, 700, 1700, 3400], { ...cena, rmFrame: 3 })
  const aberto = f >= 2
  return (
    <div className="pm p4" role="img" aria-label="Um toque no link da bio abre o mapa do criador, sem aplicativo e sem cadastro.">
      <div className={'p4-bio' + (f === 0 ? ' escreve' : '')}>
        <div className="linha"><img src={art('rafa')} alt="" /><span><b>128</b>publicações</span><span><b>84,2 mil</b>seguidores</span></div>
        <b className="nome">Criador Demo</b>
        <p>Restaurantes, cafés e achados de São Paulo<br />Mapa dos lugares que eu indico 👇</p>
        <span className="p4-link"><em>joymap.com.br/@criador_demo</em></span>
        <i className={'p4-toque' + (f === 1 ? ' on' : '')} />
      </div>
      <div className={'p4-tela' + (aberto ? ' aberto' : '')}>
        {ever && <MapCanvas places={SEIS} theme={TEMA4} symbols={{}} interactive={false} />}
        <div className="p4-url">joymap.com.br/@criador_demo</div>
        <div className="p4-cab"><img src={art('rafa')} alt="" /><div><b>Criador Demo</b><span>6 lugares em São Paulo</span></div></div>
        <div className="p4-filtros">{[['Todos'], ['Restaurantes', 'rest'], ['Doces', 'cake'], ['Drinks', 'bar']].map(([n, c], i) => <span key={n} className={i ? '' : 'on'}>{c && <i style={{ background: catOf(TEMA4, c).color }} />}{n}</span>)}</div>
        <div className={'p4-ficha' + (f === 3 ? ' sobe' : '')}>
          <img src={foto('sushi')} alt="" />
          <div><b>Izakaya Exemplo</b><span><i style={{ background: catOf(TEMA4, 'rest').color }} />Restaurantes · Liberdade</span></div>
          <em>Como chegar</em>
        </div>
        <div className="p4-selo">Sem aplicativo, sem cadastro</div>
      </div>
    </div>
  )
}

// usados também pelas comparações
export { art, foto, Lugar, ponto, useCaixa, comVista, porId }
export const MOTIONS = [<Conectar />, <Pontos />, <Cara />, <Link4 />]
