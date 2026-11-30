import React from 'react'
import { Scene } from './motion.jsx'
import './adesivos.css'

// Chamada final (versão 6): a colagem da abertura volta em adesivos, que "grudam" quando a seção aparece.
// [recorte, lado, distância %, topo %, largura px, giro°, aparece no celular?]
const COLA = [
  ['pedal', 'l', 2, 7, 220, -9, true],
  ['bola', 'l', 21, 11, 96, 12],
  ['trilha', 'l', 1, 43, 125, -5],
  ['ramen', 'l', 9.5, 52, 175, 8],
  ['croissant', 'l', 5, 78, 200, -7, true],
  ['surfe', 'r', 2, 9, 250, 7, true],
  ['torre', 'r', 20, 6, 74, -4],
  ['cafe', 'r', 6.5, 38, 160, -10],
  ['bonde', 'r', 1.5, 58, 190, 6],
  ['burger2', 'r', 15, 77, 175, 9, true],
]
export function Adesivos() {
  return (
    <Scene className="ad" threshold={0.25} aria-hidden="true">
      {COLA.map(([n, lado, x, y, w, giro, cel], i) => (
        <img key={n} className={'ad-i' + (cel ? ' ad-cel' : '')} src={`${import.meta.env.BASE_URL}art/recortes/${n}.webp`} alt="" loading="lazy" draggable="false"
          style={{ [lado === 'l' ? 'left' : 'right']: `${x}%`, top: `${y}%`, '--w': `${w}px`, '--giro': `${giro}deg`, '--d': `${i * 0.07}s` }} />))}
    </Scene>
  )
}
