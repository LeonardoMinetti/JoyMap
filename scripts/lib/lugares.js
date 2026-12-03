// Parte pura movida para supabase/functions/_shared/match.js (norm, dedupe, decide). Aqui ficam só o CSV e a junção ao mapa do protótipo.
import { norm } from '../../supabase/functions/_shared/match.js'
export { norm, dedupe, decide } from '../../supabase/functions/_shared/match.js'

export const COLS = ['aprovar', 'status', 'motivo', 'nome', 'categoria', 'rua', 'numero', 'bairro', 'cidade', 'lat', 'lon', 'publi', 'post', 'fonte']
// célula que começa como fórmula é neutralizada: o texto vem de legendas e da web e vai abrir numa planilha
const cell = (v) => { let s = String(v ?? ''); if (/^[=+@\t\r]|^-(?![\d.])/.test(s)) s = `'${s}`; return /[",;\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s }
export const toCsv = (rows) => [COLS.join(','), ...rows.map((r) => COLS.map((c) => cell(r[c])).join(','))].join('\n') + '\n'
export function fromCsv(text) {
  const sep = text.split('\n', 1)[0].includes(';') ? ';' : ',' // planilhas em português salvam com ;
  const rows = [[]]
  let cur = '', q = false
  const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c }
    else if (c === '"') q = true
    else if (c === sep) { rows.at(-1).push(cur); cur = '' }
    else if (c === '\n') { rows.at(-1).push(cur); cur = ''; rows.push([]) }
    else cur += c
  }
  if (cur || rows.at(-1).length) rows.at(-1).push(cur)
  const [head, ...body] = rows.filter((r) => r.length > 1)
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').replace(/^'(?=[=+@-])/, '')])))
}

import { CATEGORY_IDS } from '../../server/categories.js'
export const CATEGORIES = CATEGORY_IDS
export const toPlace = (r, id) => ({
  id, name: r.nome, category: CATEGORIES.includes(r.categoria) ? r.categoria : 'rest', neighborhood: r.bairro || null,
  lat: Number(r.lat), lon: Number(r.lon), photo: null, address: [r.rua, r.numero].filter(Boolean).join(', '), municipality: r.cidade,
  hours: null, geoQuality: 'approx', postUrl: /^https:\/\//.test(r.post) ? r.post : null, postedOn: null, ad: /^(true|sim|s)$/i.test(String(r.publi)), tiktokId: null,
})
// junta os aprovados a um mapa existente, sem repetir nome na mesma cidade
export function apply(map, rows) {
  const have = new Set(map.places.map((p) => `${norm(p.name)}|${norm(p.municipality)}`))
  let id = Math.max(0, ...map.places.map((p) => p.id))
  const added = rows.filter((r) => /^(s|sim)$/i.test(r.aprovar.trim()) && r.lat && r.lon && !have.has(`${norm(r.nome)}|${norm(r.cidade)}`)).map((r) => toPlace(r, ++id))
  return { map: { ...map, places: [...map.places, ...added] }, added }
}
