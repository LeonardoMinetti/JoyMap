# JoyMap

**A creator's recommendations, turned into a public map with their own identity.**

Food and travel recommendations get lost in a social feed. JoyMap gathers them in one map that fits in a bio link: followers explore and save places, and restaurants can see who recommends them.

[**Open the example map**](https://joymap.com.br/@demo) · [Website](https://joymap.com.br/) · [For restaurants](https://joymap.com.br/para-restaurantes)

> **Status:** working prototype. The public demo runs entirely in the browser with illustrative data. The server is written and tested but not hosted yet, and there are no real payments or social network connections. The interface is in Brazilian Portuguese.

![Public map on desktop: a list of places next to the map](docs/images/map-desktop.jpg)

## One product, three audiences

| Who | What they get |
|---|---|
| **Creator** | Public map, style studio, itineraries and metrics |
| **Explorer** | Saved places from every map they follow |
| **Restaurant** | Who recommended the place, with paid partnerships identified |

## Design decisions

- **The map is the creator's, not ours.** Colours, type, pins and categories can be changed, with a live preview.
- **Each card starts from where the place is.** A map crop gives the context, and the creator's own post sits on top of it.
- **Privacy by default.** A creator never sees who saved a place, and metrics are aggregated.
- **Paid is labelled as paid.** Sponsored itineraries and declared advertising are always identified.
- **Nothing pretends to work.** What is not real yet says so on screen.

## Screens

<table>
  <tr>
    <td width="30%"><img src="docs/images/map-phone.jpg" alt="Public map on a phone"></td>
    <td><img src="docs/images/creator-panel.jpg" alt="Creator dashboard with illustrative metrics"><br><sub><b>Creator dashboard:</b> a search with no results becomes a content idea. Numbers are illustrative.</sub><br><br><img src="docs/images/restaurant.jpg" alt="Restaurant dashboard"><br><sub><b>Restaurant panel:</b> says when there is not enough data instead of scoring.</sub></td>
  </tr>
</table>

## Built with

Vite and React on the front end, Hono and SQLite on the server, `node --test` for tests, OpenStreetMap data, GitHub Actions and GitHub Pages for the demo.

**My role:** product design and build, by [Leonardo Minetti](https://leonardominetti.com), working with AI coding tools (Claude Code).

## Run it

Requires Node 22.5 or newer.

```bash
npm install
npm test
npm run dev   # http://localhost:4300
```

All keys live in one file, `.env` at the repo root (git-ignored). Copy it from `.env.example`, which lists every variable. The server and `npm run dev` load it with `--env-file-if-exists`. For Supabase: `supabase db push --password "$SUPABASE_DB_PASSWORD"` and `supabase secrets set --env-file .env`. `npm test` does not load it, so tests never touch real keys.

Product specs (Portuguese): [backend](docs/backend_joymap.md), [frontend](docs/frontend_joymap.md), [stack decision](docs/DECISOES-STACK.md) and [backend roadmap](docs/ROADMAP-BACKEND.md).

Product rules, business model, structure and deploy process (in Portuguese): [docs/PRODUCT.md](docs/PRODUCT.md).

---

### Em português

O JoyMap transforma as indicações de quem cria conteúdo em um mapa público, com a identidade da pessoa, para usar na bio. É um protótipo funcional: a demonstração usa dados ilustrativos e o servidor ainda não está hospedado. Detalhes em [docs/PRODUCT.md](docs/PRODUCT.md).
