import React from 'react'
import { SceneCtx, useInView, usePause, useReducedMotion } from './motion.jsx'
import { MOTIONS } from './passos.jsx'

// Como funciona
const TITULOS = ['Conecte sua conta.', 'A gente conecta os pontos.', 'Deixe tudo com a sua cara.', 'Seu mapa, na sua bio.']
const CURTOS = ['Pelas integrações oficiais, quando disponíveis. Sem senha.', 'Os lugares citados vão para o mapa.', 'Revise, ajuste e escolha o visual.', 'Um link só, sem aplicativo nem cadastro.']
// Um quadro só. Cada passo fica o tempo do seu motion; ao escolher um, a troca automática para.
const TEMPOS = [8200, 14000, 12200, 8200]
export function HowItWorks() {
  const [i, setI] = React.useState(0)
  const [auto, setAuto] = React.useState(true)
  const [ref, on] = useInView(0.35)
  const rm = useReducedMotion()
  const { paused } = usePause()
  const run = auto && on && !rm && !paused
  const botoes = React.useRef([])
  React.useEffect(() => {
    if (!run) return
    const t = setTimeout(() => setI((x) => (x + 1) % TITULOS.length), TEMPOS[i])
    return () => clearTimeout(t)
  }, [run, i])
  const ir = (n) => { setAuto(false); setI(n) }
  const tecla = (e) => {
    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const n = (i + d + TITULOS.length) % TITULOS.length
    ir(n); botoes.current[n]?.focus()
  }
  return (
    <section id="como-funciona" className="sec palco" aria-labelledby="como" style={{ background: 'var(--cream)' }}>
      <div ref={ref} className="w st">
        <div className="st-l">
          <div className="sec-h"><span className="eb">Como funciona</span><h2 id="como" className="d h-sec">Do conteúdo ao mapa em quatro passos.</h2></div>
          <ol className="st-lista" role="tablist" aria-label="Passos" aria-orientation="vertical" onKeyDown={tecla}>
            {TITULOS.map((t, k) => (
              <li key={t} className={k === i ? 'on' : ''} role="presentation">
                <button type="button" role="tab" id={`st-aba-${k}`} aria-selected={k === i} aria-controls="st-palco" tabIndex={k === i ? 0 : -1} ref={(el) => { botoes.current[k] = el }} onClick={() => ir(k)}>
                  <b aria-hidden="true">{k + 1}</b>
                  <span><strong>{t.replace(/\.$/, '')}</strong>
                    {k === i && <><em>{CURTOS[k]}</em><span className={'st-barra' + (run ? ' corre' : '')} aria-hidden="true"><i key={`${k}-${run}`} style={{ animationDuration: `${TEMPOS[k]}ms` }} /></span></>}
                  </span>
                </button>
              </li>))}
          </ol>
          <div className="st-atual" aria-hidden="true"><strong>{TITULOS[i]}</strong><em>{CURTOS[i]}</em></div>
        </div>
        <div id="st-palco" className="st-palco" role="tabpanel" aria-labelledby={`st-aba-${i}`}>
          {MOTIONS.map((m, k) => (
            <div key={k} className={`st-camada c${k} scene${k === i ? ' on' : ''}${rm ? ' rm' : ''}${paused ? ' paused' : ''}`} aria-hidden={k !== i}>
              {/* só o passo visível se move; os mapas já abertos continuam carregados */}
              <SceneCtx.Provider value={{ on: on && k === i, rm, paused }}>{m}</SceneCtx.Provider>
            </div>))}
        </div>
      </div>
    </section>
  )
}
