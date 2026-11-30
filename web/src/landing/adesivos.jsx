import React from 'react'
import { Scene } from './motion.jsx'
import './adesivos.css'

// Chamada final montada como a abertura: peças grandes, em camadas, umas sobre as outras e vazando pelas bordas.
// [adesivo, lado, distância vw, base %, largura vw, camada, giro°, no celular: [lado, distância vw, 't'opo | 'b'ase, px, largura vw, camada]]
const COLA = [
  // canto de cima, à esquerda
  ['palmeiras', 'l', -2, 56, 10, 1, -6],
  ['pedal', 'l', -2, 72, 15, 4, -9, ['l', -9, 't', 52, 36, 3]],
  ['bola', 'l', 10, 83, 8, 3, 12, ['l', 17, 't', 40, 18, 2]],
  ['latte', 'l', 7, 65, 13, 5, 10, ['l', 16, 't', 84, 32, 4]],
  // parede da esquerda
  ['pizza', 'l', -6, 45, 18, 3, -8],
  ['trilha', 'l', 11, 43, 8, 4, 5],
  ['tacos', 'l', -1, 32, 22, 6, 9],
  ['sushi', 'l', -4, 20, 15, 7, -9],
  ['ponte', 'l', 7, 19, 17, 5, -3],
  ['duda-lu', 'l', 5, 4, 19, 8, 3],
  ['ramen', 'l', -5, 1, 17, 9, -7, ['l', 14, 'b', 56, 37, 5]],
  ['croissant', 'l', -5, -9, 19, 11, -6, ['l', -10, 'b', 18, 40, 6]],
  // base
  ['bonde', 'l', 20, -5, 13, 10, 4],
  ['donut', 'l', 30, -6, 11, 11, 12, ['l', 28, 'b', -6, 27, 8]],
  ['sorvete', 'l', 39, -8, 8, 9, -8],
  ['acai', 'l', 45, -13, 14, 10, 6],
  ['fritas', 'r', 33, -8, 9, 9, 10, ['r', 25, 'b', -8, 24, 7]],
  ['pizza', 'r', 22, -14, 17, 10, -6, ['r', 12, 't', 96, 31, 4]],
  // canto de cima, à direita
  ['torre', 'r', 15, 69, 6, 1, -4],
  ['surfe', 'r', -3, 74, 21, 4, 7, ['r', -11, 't', 54, 45, 3]],
  ['massa', 'r', 9, 62, 14, 3, 9, ['l', 35, 't', 42, 32, 1]],
  // parede da direita
  ['copan', 'r', -3, 50, 12, 1, 4],
  ['coquetel', 'r', 1, 55, 8, 5, 9],
  ['martini', 'r', 8, 43, 8, 5, -10],
  ['acai', 'r', -3, 34, 18, 6, 6, ['l', -7, 'b', 96, 28, 3]],
  ['latte', 'r', 11, 24, 13, 7, -12],
  ['fritas', 'r', -2, 22, 10, 8, 12],
  ['bia-caio', 'r', 7, 4, 19, 8, -3],
  ['panquecas', 'r', -4, 5, 15, 10, -7, ['r', 19, 'b', 64, 36, 4]],
  ['burger', 'r', -5, -9, 23, 12, 8, ['r', -10, 'b', 4, 45, 9]],
]
const noCelular = (m) => (m ? { [m[0] === 'l' ? '--ml' : '--mr']: `${m[1]}vw`, [m[2] === 't' ? '--mt' : '--mb']: `${m[3]}px`, '--mw': `${m[4]}vw`, '--mz': m[5] } : {})
export function Adesivos({ cola = COLA }) {
  return (
    <Scene className="ad" threshold={0.25} aria-hidden="true">
      {cola.map(([n, lado, x, y, w, z, giro, cel], i) => (
        <img key={i} className={'ad-i' + (cel ? ' ad-cel' : '') + (x >= 22 && lado === 'r' ? ' ad-longe' : '')} src={`${import.meta.env.BASE_URL}art/adesivos/${n}.webp`} alt="" loading="lazy" draggable="false"
          style={{ [lado === 'l' ? 'left' : 'right']: `${x}vw`, bottom: `${y}%`, '--w': `${w}vw`, '--z': z, '--giro': `${giro}deg`, '--d': `${i * 0.03}s`, ...noCelular(cel) }} />))}
    </Scene>
  )
}
