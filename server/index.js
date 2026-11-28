import { serve } from '@hono/node-server'
import { openDb } from './db.js'
import { createApp } from './app.js'

const port = Number(process.env.PORT || 4300)
const app = createApp(openDb())
// em desenvolvimento só este computador alcança o servidor (o link de acesso aparece na tela)
const dev = process.env.NODE_ENV === 'development'
const hostname = process.env.HOST || (dev ? '127.0.0.1' : undefined)
serve({ fetch: app.fetch, port, hostname }, () => console.log(`JoyMap (MVP) em http://localhost:${port}${dev ? ' (desenvolvimento)' : ''}`))
