import React from 'react'
import { Scene } from './motion.jsx'
import './adesivos.css'

// Chamada final: a colagem da abertura volta em adesivos, que "grudam" quando a seção aparece.
// [adesivo, lado, distância %, topo %, largura px, giro°, no celular: [lado, distância %, 't'op | 'b'ase, px, largura px]]
const COLA = [
  ['pedal', 'l', 1, 6, 180, -9, ['l', -3, 't', 66, 108]],
  ['bola', 'l', 16, 9, 86, 12, ['l', 31, 't', 22, 56]],
  ['sorvete', 'l', 28, 3, 78, -8],
  ['latte', 'l', 12, 23, 132, -12, ['l', 20, 't', 118, 92]],
  ['trilha', 'l', 1, 33, 100, -5],
  ['tacos', 'l', 8, 44, 200, 8],
  ['sushi', 'l', 0.5, 60, 148, -10],
  ['ramen', 'l', 13, 62, 162, 9, ['l', 27, 'b', 92, 100]],
  ['croissant', 'l', 3, 78, 175, -7, ['l', -3, 'b', 36, 118]],
  ['donut', 'l', 19, 81, 112, 14, ['l', 24, 'b', 8, 76]],
  ['bia-caio', 'l', 31, 85, 150, -4],
  ['massa', 'r', 29, 3, 118, 10, ['r', 28, 't', 104, 92]],
  ['torre', 'r', 19, 5, 62, -4],
  ['surfe', 'r', 1, 5, 205, 7, ['r', -4, 't', 62, 118]],
  ['pizza', 'r', 10, 19, 165, -8, ['r', 4, 't', 148, 82]],
  ['coquetel', 'r', 1.5, 26, 78, 9],
  ['martini', 'r', 11, 35, 76, -10],
  ['acai', 'r', 3, 43, 162, 6],
  ['fritas', 'r', 15, 60, 94, 12, ['r', 31, 'b', 20, 62]],
  ['bonde', 'r', 1, 62, 176, 6],
  ['burger', 'r', 11, 79, 196, 9, ['r', -3, 'b', 30, 128]],
  ['panquecas', 'r', 0.5, 83, 150, -7, ['r', 24, 'b', 104, 92]],
  ['duda-lu', 'r', 30, 85, 146, 4],
]
const noCelular = (m) => (m ? { [m[0] === 'l' ? '--ml' : '--mr']: `${m[1]}%`, [m[2] === 't' ? '--mt' : '--mb']: `${m[3]}px`, '--mw': `${m[4]}px` } : {})
export function Adesivos({ cola = COLA }) {
  return (
    <Scene className="ad" threshold={0.25} aria-hidden="true">
      {cola.map(([n, lado, x, y, w, giro, cel], i) => (
        <img key={n} className={'ad-i' + (cel ? ' ad-cel' : '')} src={`${import.meta.env.BASE_URL}art/adesivos/${n}.webp`} alt="" loading="lazy" draggable="false"
          style={{ [lado === 'l' ? 'left' : 'right']: `${x}%`, top: `${y}%`, '--w': `${w}px`, '--giro': `${giro}deg`, '--d': `${i * 0.04}s`, ...noCelular(cel) }} />))}
    </Scene>
  )
}
