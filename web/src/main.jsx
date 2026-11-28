import './lib/base.js'
import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/archivo/400.css'
import '@fontsource/archivo/600.css'
import '@fontsource/archivo/700.css'
import '@fontsource/sofia-sans-condensed/600.css'
import '@fontsource/sofia-sans-condensed/700.css'
import '@fontsource/fraunces/500.css'
import '@fontsource/fraunces/700.css'
import '@fontsource/playfair-display/500.css'
import '@fontsource/playfair-display/700.css'
import 'leaflet/dist/leaflet.css'
import './ui.css'
import './public.css'
import './landing/landing.css'
import App from './App.jsx'

// domínio próprio: o servidor diz qual mapa abrir numa meta (a política de segurança não permite script embutido)
const slug = document.querySelector('meta[name="jm-slug"]')?.content
if (slug) window.__SLUG__ = slug

createRoot(document.getElementById('root')).render(<App />)
