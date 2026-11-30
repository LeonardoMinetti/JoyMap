import React, { useState } from 'react'
import { Switch } from '../lib/ui.jsx'
import { NORES, REL } from './insights.jsx'
import { useCycle, useInView, usePause, useReducedMotion } from './motion.jsx'
import './bento.css'

// Versão 6: Insights em bento grid. Os cinco temas aparecem juntos, cada um com o seu subtexto e o seu desenho.
// Números, buscas e nomes são ilustrativos.
const foto = (n) => `${import.meta.env.BASE_URL}photos/${n}.jpg`
const hl = { background: 'linear-gradient(transparent 60%, var(--acc) 60%)', padding: '0 4px' }
const BUSCAS = ['japonês na liberdade', 'brunch em pinheiros', 'café pet friendly']
const ABERTOS = [['Izakaya Exemplo', 'Liberdade', 'sushi', 100], ['Cantina Exemplo', 'Bela Vista', 'massa', 78], ['Café Exemplo', 'Vila Madalena', 'cafe', 63], ['Pizza Exemplo', 'Moema', 'pizza', 41]]
// posição de cada bairro dentro do bloco (x %, y %)
const BOLHAS = [[19, 31], [55, 24], [83, 57], [32, 78], [60, 73]]

const ICONES = { ok: 'M5 12.5l4.5 4.5L19 7.5', nao: 'M7 7l10 10M17 7L7 17', mapa: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.500-6 11-6 11zM12 8.5a1.800 1.8 0 1 0 0 3.6a1.8 1.8 0 0 0 0-3.6z', dados: 'M5 20v-7M12 20V5M19 20v-10', volta: 'M8 7H4V3M4.5 7a8 8 0 1 1-.5 6' }
const Linha = ({ i, ic, t, d, fim }) => (
  <li style={{ '--d': `${i * 0.1}s` }}><span className={'bt-ic ' + ic} aria-hidden="true"><svg viewBox="0 0 24 24"><path d={ICONES[ic]} /></svg></span><div><b>{t}</b><span>{d}</span></div>{fim}</li>
)
const Topo = ({ tag, t, d }) => <div className="bt-tx"><span className="bt-tag">{tag}</span><h3>{t}</h3><p>{d}</p></div>

export function InsightsControl() {
  const [ref, on] = useInView(0.12)
  const rm = useReducedMotion()
  const { paused } = usePause()
  const f = useCycle([3200, 3200, 3200], { on, rm, paused, rmFrame: 0 })
  const [geral, setGeral] = useState(false)
  const [rest, setRest] = useState(false)
  const [visto, setVisto] = useState(false)
  React.useEffect(() => { if (on) setVisto(true) }, [on])
  return (
    <section id="insights" className="sec bt-sec" aria-labelledby="ins">
      <div className="w col" style={{ gap: 36 }}>
        <div className="sec-h"><span className="tag" style={{ alignSelf: 'flex-start' }}>Insights</span>
          <h2 id="ins" className="d h-sec">O que sua audiência <span style={hl}>procura?</span></h2>
          <p className="lead">O JoyMap pode mostrar, sem identificar ninguém. Dados ilustrativos.</p></div>
        <div ref={ref} className={'bt' + (visto || rm ? ' on' : '') + (rm || paused ? ' parado' : '')}>

          <article className="bt-c bt-ins">
            <Topo tag="Buscas sem resultado" t="Cada busca vira uma ideia." d="Veja o que as pessoas procuram no seu mapa e ainda não encontram." />
            <div className="bt-painel" aria-label="Exemplo de buscas sem resultado nos últimos 30 dias">
              <div className="bt-busca"><i aria-hidden="true" /><em key={f}>{BUSCAS[f]}</em></div>
              <div className="bt-cab"><b>Nenhum resultado</b><span>30 dias</span></div>
              <ul>{NORES.slice(0, 4).map(([t, v], i) => <li key={t}><span>{t}</span><i><b style={{ '--w': v / 87, '--d': `${0.2 + i * 0.12}s` }} /></i><strong>{v}</strong></li>)}</ul>
              <div className="bt-ideia"><b>Ideia de conteúdo</b>Um roteiro japonês na Liberdade.</div>
            </div>
          </article>

          <article className="bt-c bt-cat">
            <Topo tag="Em desenvolvimento" t="Os temas que mais atraem." d="Descubra quais categorias e bairros despertam mais interesse na sua audiência." />
            <div className="bt-bolhas" aria-label="Bairros por interesse relativo">
              {REL.hood.map(([t, v], i) => <span key={t} style={{ left: `${BOLHAS[i][0]}%`, top: `${BOLHAS[i][1]}%`, '--s': `${44 + v * 0.54}px`, '--a': 0.28 + v / 140, '--d': `${i * 0.12}s` }}>{t}</span>)}
            </div>
            <div className="bt-chips">{REL.cat.slice(0, 4).map(([t]) => <span key={t}>{t}</span>)}</div>
          </article>

          {/* a fileira de baixo usa a mesma estrutura: texto e quatro linhas de mesma altura */}
          <article className="bt-c bt-baixo bt-top">
            <Topo tag="Mais abertos" t="As indicações mais abertas." d="Saiba quais das suas indicações são mais abertas, sem identificar quem abriu." />
            <ol className="bt-linhas bt-rank">{ABERTOS.map(([n, bairro, k, v], i) => (
              <li key={n} style={{ '--d': `${i * 0.1}s` }}>
                <img src={foto(k)} alt="" loading="lazy" decoding="async" />
                <div><b>{n}</b><span>{bairro}</span><i><b style={{ '--w': v / 100, '--d': `${0.3 + i * 0.1}s` }} /></i></div>
                <strong>{v}</strong>
              </li>))}</ol>
          </article>

          <article className="bt-c bt-baixo bt-ctl">
            <Topo tag="Controle" t="Você decide o que vai ao ar." d="Nada vai ao ar sem a sua aprovação, e cada compartilhamento é uma decisão separada sua." />
            <ul className="bt-linhas">
              <Linha i={0} ic="ok" t="Aprovação" d="Nada sai sem revisão" fim={<em>Sempre</em>} />
              <Linha i={1} ic="mapa" t="Mapa geral" d="Desativado por padrão" fim={<Switch on={geral} onChange={setGeral} label="Participar do mapa geral" />} />
              <Linha i={2} ic="dados" t="Para restaurantes" d="Só dados agregados" fim={<Switch on={rest} onChange={setRest} label="Compartilhar dados agregados com restaurantes" />} />
              <Linha i={3} ic="volta" t="Consentimentos" d="Revogáveis" fim={<em>Sempre</em>} />
            </ul>
          </article>

          <article className="bt-c bt-baixo bt-priv">
            <Topo tag="Confiança" t="Sem senhas, sem expor ninguém." d="Você não precisa dar a senha das suas redes, e o JoyMap não lê mensagens nem identifica pessoas." />
            <ul className="bt-linhas">
              <Linha i={0} ic="ok" t="Legenda, local e data" d="É só o que lemos" fim={<em className="sim">Lemos</em>} />
              <Linha i={1} ic="nao" t="Senha das redes" d="Não pedimos" fim={<em className="nao">Nunca</em>} />
              <Linha i={2} ic="nao" t="Mensagens" d="Ficam com você" fim={<em className="nao">Nunca</em>} />
              <Linha i={3} ic="nao" t="Seguidores" d="Nem comentários" fim={<em className="nao">Nunca</em>} />
            </ul>
          </article>
        </div>
        <p className="xs mut bt-nota">Termos e privacidade ainda em revisão jurídica.</p>
      </div>
    </section>
  )
}
