# JoyMap · Especificação do frontend

Versão 1 · 25/11/2026

Este documento descreve todas as rotas, telas, componentes e interações do frontend do JoyMap. Cada ação aponta para a função do backend que ela chama. Usa os mesmos IDs de user story do `backend_joymap.md` (US-x.y) e as mesmas perguntas abertas (Qn). As perguntas só de tela são Fn (seção 11).

O ponto de partida é o site atual em `leonardominetti.github.io/JoyMap` (lido em 25/11/2026). Não há zip do JoyMap: o que "já existe" é o que o site mostra hoje. O site é uma demonstração sem backend, com dados fictícios.

## 0. Como ler este documento

| Marca | Significa |
| --- | --- |
| **[Obs]** | Observado no site atual. |
| **[Dec]** | Decisão do Lucas no pedido desta spec. |
| **[Trad]** | Tradução do modelo (Supabase, Next.js) para Convex, Better Auth e Cloudflare. |
| **[Proj]** | Escolha de projeto. Pode ser trocada. |
| **[A definir]** | Não decidido. Está nas perguntas abertas. |
| **[Site]** | Já existe no site atual como tela ou demonstração, sem dados reais. |
| **[Falta]** | Ainda não existe. Precisa ser construído. |

Respostas do Lucas em 25/11/2026 **[Dec]**: login por e-mail (link mágico) ou Google; o Instagram é só a verificação que vincula o perfil de creator ou de estabelecimento; conta pessoal recebe uma mensagem pedindo para mudar para profissional; a primeira experiência do creator lê de 10 a 30 posts e precisa ser "uau".

Como "Site" significa "a tela existe com dados de exemplo", quase toda tela [Site] também tem uma parte [Falta]: ligar ao backend.

## 1. Base técnica

| Item | Escolha | Origem |
| --- | --- | --- |
| App | SPA feita com Vite | [Obs] [Site] |
| Framework de UI e roteador | o que o código atual usa | [A definir] o código não foi lido; ver F1 |
| Hospedagem | Cloudflare Workers com static assets e fallback de SPA. Sai do GitHub Pages. | [Dec] [Falta] |
| Meta e og por rota | o Worker injeta `title`, `description`, `og:*` em `/`, `/@:slug`, `/lugar/:slug` | [Proj] [Falta] (hoje não há og [Obs]) |
| Dados | cliente React do Convex: `useQuery` (leitura reativa), `useMutation`, `useAction` | [Dec] [Trad] [Falta] |
| Autenticação | cliente do Better Auth com o plugin do Convex | [Dec] [Falta] |
| Mapa | MapLibre GL com tiles OpenFreeMap (como hoje) e estilos CARTO no Estúdio | [Obs] OpenFreeMap; [Dec] CARTO; [A definir] MapKit JS (Q12) |
| Busca de endereço | autocomplete pela função `geo.autocomplete` (LocationIQ no servidor; proposta de 25/11, backend 7.5) | [Dec] [Falta] |
| Mapa público | lê o snapshot `GET /m/:slug.json` do Worker, não o Convex | [Proj] [Falta] (hoje lê dados fixos [Site]) |
| Eventos do mapa público | `navigator.sendBeacon('/e', ...)` em lote a cada 10 s e ao sair | [Proj] [Falta] |
| Medição | PostHog sem cookies e sem IP, pelo proxy `/ph`. Google Ads e HiMetrica só com consentimento. | [Dec] [Falta] |
| Proteção de formulário | Cloudflare Turnstile | [Proj] [Falta] |
| Idioma | português | [A definir] en, es (Q3) |
| Tema | o site tem visual claro | [Obs]; [A definir] escuro (F2) |

Estrutura de pastas [Proj], para ajustar ao código atual:

```
src/
  routes/
    public/        landing, pedir, mapa-publico, lugar, para-restaurantes, roteirosjoy, perguntas, termos, privacidade, entrar, voo
    creator/       painel, pedido, conexoes, importacao, sugestoes, lugares, lugar, estudio, insights, roteiros, plano, conta
    business/      reivindicar, kyb, painel, perfil, indicacoes, promocoes, unidades, equipe, plano, conta
    admin/         creators, kyb, lugares, moderacao, ajustes
  components/      ui, map, place, suggestion, visit, promotion, kyb, billing, notices
  lib/             convex.ts, auth.ts, analytics.ts, consent.ts, tz.ts, format.ts, errors.ts
  worker/          index.ts (rotas da seção 6.14 do backend), meta.ts, events.ts, insights.ts
convex/            schema.ts, funções, http.ts, crons.ts, prompts/
```

## 2. Mapa de rotas

| Rota | Tela | Login | Perfil | Stories | Estado |
| --- | --- | --- | --- | --- | --- |
| `/` | Landing para creators | não | | US-1.1, 1.4, 1.5 | [Site]; [Falta] formulário real |
| `/pedir` | Pedir meu mapa (@ e e-mail) e prévia | não | | US-1.1, 1.2, 1.6 | [Falta] [Proj] (hoje "Quero meu mapa" leva a `/entrar?criar=1` [Obs]) |
| `/@:slug` | Mapa público do creator | não | | E11, US-12.1 | [Site] `/@demo`; [Falta] dados reais |
| `/@:slug/lugar/:placeSlug` | Mapa com um lugar aberto (link compartilhável) | não | | US-11.1 | [Falta] |
| `/lugar/:slug` | Perfil público do estabelecimento | não | | US-8.6, 10.2, 14.3 | [Falta] |
| `/para-restaurantes` | Landing para estabelecimentos | não | | US-1.3 | [Site]; [Falta] busca real |
| `/roteirosjoy` | Roteiros escolhidos pela equipe | não | | US-11.8 | [Site] com dados de exemplo |
| `/perguntas` | Perguntas frequentes (15) | não | | | [Site] |
| `/termos` | Termos de uso | não | | US-16.5 | [Site] texto jurídico pendente [Obs] |
| `/privacidade` | Política de privacidade | não | | US-16.5 | [Falta] (hoje "Privacidade" aponta para `/termos` [Obs]) |
| `/contato` | Contato | não | | | [Falta] (hoje aponta para `/perguntas` [Obs]) |
| `/entrar` | Escolher tipo de conta e entrar | não | | US-2.1 a 2.3 | [Site] escolha; [Falta] login real |
| `/entrar/link` | Volta do link mágico | não | | US-2.1 | [Falta] |
| `/voo` | Entrada do explorador | não | explorador | | [Site]; fora do escopo [Dec], ver seção 10 |
| `/perfil` | Escolher perfil ativo | sim | | US-2.3 | [Falta] |
| `/criador` | Painel do creator | sim | creator | E5, E9, E12 | [Falta] |
| `/criador/pedido` | Completar pedido e status da análise | sim | creator | E3 | [Falta] |
| `/criador/conexoes` | Instagram | sim | creator | E4 | [Falta] (o site tem a demonstração da tela de autorização [Site]) |
| `/criador/importacao` | Importações e "Buscar posts novos", "Colar post" | sim | creator | E5 | [Falta] (o site tem a animação "Lendo suas publicações…" [Site]) |
| `/criador/sugestoes?aba=` | Caixa de sugestões | sim | creator | E9 | [Falta] |
| `/criador/lugares` | Lugares do meu mapa | sim | creator | E9 | [Falta] |
| `/criador/lugares/:id` | Lugar no meu mapa e relato da visita | sim | creator | E9, E10 | [Falta] |
| `/criador/estudio` | Estúdio de estilo | sim | creator | US-11.4, 11.5 | [Falta] (o site mostra o resultado do Estúdio nos exemplos [Site]) |
| `/criador/insights` | Painel de audiência | sim | creator | E12 | [Falta] (o site mostra o carrossel "Insights" [Site]) |
| `/criador/roteiros` | Roteiros | sim | creator | US-11.8 | [Falta] [A definir] Q14 |
| `/criador/plano` | Plano e cobrança | sim | creator | E15 | [Falta] (o site tem a tabela de planos [Site]) |
| `/criador/configuracoes` | Endereço do mapa, privacidade do mapa, aprovação automática, ofertas | sim | creator | US-3.5, 9.6, 11.7, 12.5, 14.5 | [Falta] |
| `/estabelecimento/reivindicar` | Buscar o lugar | sim | | US-13.1 | [Falta] |
| `/estabelecimento/reivindicar/:caseId` | Assistente do KYB | sim | estabelecimento | US-13.2 a 13.4 | [Falta] |
| `/estabelecimento` | Painel do estabelecimento | sim | estabelecimento | US-14.1, 14.7 | [Falta] (o site mostra um painel de exemplo [Site]) |
| `/estabelecimento/perfil/:placeId` | Editar o perfil do lugar | sim | estabelecimento | US-14.2 | [Falta] |
| `/estabelecimento/indicacoes` | Quem me indicou | sim | estabelecimento | US-14.1 | [Falta] |
| `/estabelecimento/promocoes` | Lista de promoções | sim | estabelecimento | US-14.3 a 14.6 | [Falta] |
| `/estabelecimento/promocoes/nova`, `/:id` | Criar e editar promoção | sim | estabelecimento | US-14.3, 14.4 | [Falta] |
| `/estabelecimento/unidades` | Unidades | sim | estabelecimento | US-13.7 | [Falta] |
| `/estabelecimento/equipe` | Equipe | sim | estabelecimento | US-13.7 | [Falta] |
| `/estabelecimento/plano` | Plano | sim | estabelecimento | US-15.5 | [Falta] [A definir] Q21 |
| `/conta` | Dados pessoais, sessões, consentimentos, exportar, excluir | sim | qualquer | US-2.4 a 2.7, 16.5 | [Falta] |
| `/avisos` | Notificações | sim | qualquer | US-16.4 | [Falta] |
| `/admin/*` | Filas de creators, KYB, lugares, moderação, ajustes | sim | admin | E16 | [Falta] |

Guarda de rota [Proj] [Falta]:

- Rota logada sem sessão → `/entrar?volta=<rota>`.
- `/criador/*` sem perfil de creator → `/criador/pedido`. Com creator `pending_review` → `/criador/pedido` mostra o status. Só `approved` abre o resto.
- `/estabelecimento/*` sem empresa → `/estabelecimento/reivindicar`. Empresa ainda não verificada → só o assistente do KYB e o status.
- `/admin/*` sem `isAdmin` → 404.
- A guarda lê `me.get` (query reativa), então aprovar um creator no admin abre o painel dele sem recarregar.

## 3. Moldura

### 3.1 Cabeçalho e rodapé públicos [Site]

| Elemento | Comportamento | Estado |
| --- | --- | --- |
| "Entrar" e "Quero meu mapa" | levam a `/entrar` e a `/pedir` | [Site] (o destino de "Quero meu mapa" muda [Proj]) |
| Rodapé | Entrar como explorador, RoteirosJoy, Termos, Privacidade, Contato, Para restaurantes, Meu voo | [Site]; [Falta] Privacidade e Contato com páginas próprias [Obs] |
| Aviso de consentimento | "Aceito" ou "Agora não" para medição de campanhas (US-1.4) | [Falta] |

### 3.2 Moldura logada [Falta] [Proj]

| Elemento | Comportamento | Chamada |
| --- | --- | --- |
| Troca de perfil | mostra o perfil ativo (creator ou estabelecimento) e troca sem novo login | `me.get`, `me.setActiveProfile` |
| Menu do creator | Painel, Sugestões (com contador), Lugares, Estúdio, Insights, Roteiros, Plano, Configurações | `creatorPlaces.counts` |
| Menu do estabelecimento | Painel, Perfil do lugar, Indicações, Promoções, Unidades, Equipe, Plano | `businesses.getMine` |
| Sino de avisos | contador de não lidos, lista curta, "Ver todos" | `notifications.list`, `notifications.markRead` |
| Link do mapa | "Ver meu mapa" abre `/@:slug` em nova aba e "Copiar link" | `creators.getMine` |

### 3.3 Avisos no topo [Falta]

| Aviso | Fonte | Comportamento | Stories |
| --- | --- | --- | --- |
| Reconectar Instagram | `socialConnections.status = needs_reconnect` | botão "Reconectar" chama `instagram.authUrl` e redireciona | US-4.3 |
| Importação em andamento | `ingest.currentRun` | barra fina com "Lendo N de M posts"; some no fim | US-5.1 |
| Fim do período grátis | `billing.getPlan.trialEndsAt` em até 7 dias | leva a Plano | US-15.1 |
| Pagamento falhou | `subscriptions.status = past_due` | leva ao Portal | US-15.2 |
| Conta em exclusão | `appUsers.deletionRequestedAt` | "Cancelar exclusão" chama `me.cancelDeletion` | US-2.6 |
| KYB pendente | `kybCases.status` | "Seu pedido está em análise" ou "Precisamos de mais informação" | US-13.5 |

## 4. Telas públicas

### 4.1 Landing `/` [Site]

Mostra [Obs]: título "Suas indicações merecem um mapa.", mapa de demonstração, "Do feed para um lugar próprio" (sem e com JoyMap), "Como funciona" em 4 passos, exemplos de creators (Bia & Caio, Duda & Lu, Rafa à Mesa), Insights, Roteiros e monetização, Planos com comparativo, Perguntas frequentes.

Ações:

| Ação | Chamada | Estado |
| --- | --- | --- |
| "Quero meu mapa" | vai para `/pedir` | [Site] botão; [Falta] destino |
| "Explorar um mapa" | vai para `/@demo` | [Site] |
| Alternar Mensal e Anual nos planos | só tela | [Site] |
| "Comparar os planos em detalhe" | abre a tabela | [Site] |

Correções [Obs] [Falta]:

- Tirar `noindex,nofollow` quando o produto abrir.
- Trocar o rótulo "WAGLI INSIGHTS" (texto que sobrou) por "INSIGHTS".
- Meta e og pelo Worker.
- Textos que dizem "demonstração ilustrativa" e "integração não aprovada" mudam quando a integração estiver ativa. [Proj] controlados por flag (`flags.instagramLive`).

### 4.2 Pedir meu mapa `/pedir` [Falta] [Proj]

Passos:

1. Campo @ do Instagram e e-mail, Turnstile invisível.
2. Enviar: `POST /turnstile/verify` (Worker) e depois `waitlist.join`. Mostra "Pedido recebido. Enviamos um link para o seu e-mail."
3. Se a prévia estiver ligada (Q1): mostra "Lendo seus posts públicos…" e depois o resultado de `waitlist.preview` ("Encontramos 12 lugares em 30 posts", até 3 nomes).
4. Botão "Criar minha conta agora" envia o link mágico (`auth.sendMagicLink`).

Validações:

| Campo | Regra | Mensagem |
| --- | --- | --- |
| @ | tira "@" e espaços; `[a-z0-9._]`, 1 a 30 caracteres; não termina com ponto | "Digite só o seu @, sem espaços." |
| E-mail | formato válido | "Confira o e-mail." |

Estados: enviando (botão com carregando); já na fila (`alreadyQueued`: "Seu pedido já está na fila"); erro `rate_limited` ("Muitas tentativas. Tente de novo em alguns minutos."); prévia sem lugares ("Não achamos lugares nos posts recentes. A equipe vai olhar o perfil inteiro.").

Medição: `waitlist_joined`, `preview_seen` (US-1.6), com UTMs da URL guardados ao abrir a página.

### 4.3 Mapa público do creator `/@:slug` [Site]

Carrega `GET /m/:slug.json` (Worker). Com domínio próprio, o mesmo app abre em `https://<domínio>/` e o Worker resolve o slug.

Mostra [Obs] [Site]:

- Cabeçalho com foto, nome, @, contagem de lugares.
- Abas Início, Bairros, Categorias, Roteiros.
- Filtros Abertos agora, Ao meu redor, Todos e categorias (Restaurantes, Drinks, Doces, Pizza, Lanches).
- Mapa com pins e contagens por região, botões + e −, atribuição "OpenFreeMap © OpenMapTiles · dados © colaboradores do OpenStreetMap".
- Lista "Novidades" e "Mais lugares", com nome, bairro, categoria e "ABERTO AGORA".
- Rodapé "Mapa feito com JoyMap" (some no Pro, US-11.5).

Novo [Falta]:

- Ficha do lugar ao tocar no pin ou na lista: nome, categoria, bairro, horário de hoje, selo "publi" se houver, selo "verificado", relato da visita do creator, "o que pedir", fotos, link para o post, botões "Como chegar", "Ver perfil do lugar", "Compartilhar".
- Faixa da oferta do estabelecimento na ficha, separada do relato e marcada "Oferta do estabelecimento" [Obs regra]. Carrega `GET /o/:placeId.json` só ao abrir a ficha de um lugar com `hasOffer`.
- Busca por texto sobre o snapshot, com "Nenhum lugar encontrado" que registra a busca sem resultado.

Ações:

| Ação | Chamada | Evento enviado (`/e`) |
| --- | --- | --- |
| Abrir o mapa | `GET /m/:slug.json` | `map_view` |
| Tocar num lugar | nenhuma (dados no snapshot) | `place_open` |
| Abrir a oferta | `GET /o/:placeId.json` | `offer_view`; tocar no botão da oferta: `offer_click` |
| Como chegar | abre `maps.apple.com/?daddr=lat,lng` no iOS e `google.com/maps/dir/?api=1&destination=lat,lng` nos outros | `route_click` |
| Buscar | filtro local | `search` com termo e número de resultados (enviado 1,5 s depois de parar de digitar) |
| Filtrar | filtro local | `filter` com a dimensão |
| Ao meu redor | `navigator.geolocation`; sem permissão, `GET /geo` e aviso "Usando sua cidade aproximada" | |
| Abertos agora | calcula com `hours` e `tz` de cada lugar | |
| Compartilhar | Web Share API ou copiar `/@:slug/lugar/:placeSlug` | `share` |

Estados:

| Estado | Tela |
| --- | --- |
| Carregando | esqueleto do cabeçalho e da lista; mapa com tiles já carregando |
| Mapa não existe ou saiu do ar | 404 do Worker com "Este mapa não está disponível" e link para a landing |
| Sem lugares no filtro | "Nenhum lugar com esse filtro" e "Limpar filtros" |
| Sem horário | lugar fica fora de "Abertos agora" e a ficha mostra "Horário não informado" |
| Sem rede | se o snapshot estiver em cache do navegador, mostra com aviso "Você está sem internet" [Proj] |

Regras:

- O mapa público não usa o Convex nem pede login. [Proj]
- Nenhum cookie. Eventos sem identificador. [Dec]
- O mapa nunca reordena lugares por causa de oferta. [Obs]

### 4.4 Perfil público do lugar `/lugar/:slug` [Falta] [Dec]

Carrega `GET /p/:slug.json` (Worker) e `GET /o/:placeId.json`.

Mostra:

- Nome, categoria, selo "verificado" se houver KYB, endereço, mini mapa, horário da semana com "Aberto agora" no fuso do lugar, telefone, WhatsApp, site, cardápio, reserva, faixa de preço, comodidades, fotos do estabelecimento.
- "Creators que indicaram": avatar, nome, link para o mapa do creator, data, selo "publi".
- "Como foi a visita": relatos publicados, um cartão por creator (texto, o que pedir, para quem é, etiquetas, fotos, data, link do post). Mais recente primeiro.
- Promoções ativas, num bloco próprio "Ofertas do estabelecimento".
- "Este lugar é seu? Reivindicar" para lugar sem dono → `/estabelecimento/reivindicar?lugar=<slug>`.
- "Sugerir correção" (precisa login) e "Denunciar" num relato.

Ações:

| Ação | Chamada |
| --- | --- |
| Como chegar | igual ao mapa, evento `route_click` com `map_id` vazio |
| Sugerir correção | `places.suggestEdit` (com login) |
| Avisar que fechou | `places.reportClosed` (com login) |
| Denunciar relato ou oferta | `reports.create` (com login; visitante com Turnstile) |
| Reivindicar | vai para o fluxo do estabelecimento |

Estados: lugar `closed` mostra faixa "Este lugar fechou"; lugar `merged` redireciona para o slug que ficou; sem relatos mostra só "Indicado por N creators".

Indexação: `indexable` vem do snapshot. Lugar sem indicação aprovada não tem página (404).

### 4.5 Para restaurantes `/para-restaurantes` [Site]

Mostra [Obs]: "Os creators já indicam o seu restaurante.", sem e com JoyMap, "O que você ganha" (veja quem indica, corrija o que aparece, entenda o efeito, avise o público da sua oferta), "Como funciona" em 3 passos, painel de exemplo, regras de confiança, condições ("Reivindicar é grátis"), perguntas.

Mudanças [Falta]:

| Item | Hoje [Obs] | Com o backend |
| --- | --- | --- |
| "Reivindicar meu restaurante" | botão sem destino real | busca na hora com `places.searchPublic` (sem login, Turnstile) e leva a `/entrar?como=estabelecimento&lugar=<slug>` |
| Passo 2 "Confirme que é o responsável" | "Perfil de Empresa do Google (em breve), e-mail do domínio ou verificação manual com documento" | [Dec] trocar por "Vincule o Instagram do seu estabelecimento". Os outros caminhos saem, também da pergunta 04 do FAQ da página |
| "Avise o público da sua oferta" | "EM DESENVOLVIMENTO" | tira o selo quando US-14.3 estiver pronta |
| Lugar não achado | | formulário de `waitlist.joinBusiness` ("Avisamos quando um creator indicar") |

### 4.6 RoteirosJoy `/roteirosjoy` [Site]

[Obs] roteiros de exemplo por cidade (São Paulo, Santos, Campinas), com autor e número de paradas. **[Proj]** Com o backend, lista roteiros publicados e marcados pela equipe. Fica com dados de exemplo enquanto Q14 não for respondida.

### 4.7 Perguntas, termos, privacidade e contato [Site]

- `/perguntas` [Site]: 15 perguntas com busca e filtros (Começar, Conexão, Mapa, Seguidores, Insights, Privacidade, Planos). [Falta] Atualizar respostas que mudam com esta spec: pergunta 04 vale; pergunta 14 depende de Q4.
- `/termos` [Site]: estrutura pronta, texto jurídico pendente [Obs]. Mostra os consentimentos "Aparecer no mapa geral" e "Dados agregados para restaurantes".
- `/privacidade` [Falta]: lista de serviços (Cloudflare, Convex e Better Auth, Google para login, LocationIQ, Overture, Foursquare, OpenStreetMap, OpenFreeMap e CARTO, PostHog sem cookies e sem IP, Google Ads e HiMetrica com permissão, e-mail, Apify, Instagram, Stripe, Claude), o que é lido e o que não é.
- `/contato` [Falta]: formulário simples com Turnstile; envia e-mail para a equipe por `email.send`. [Proj]

### 4.8 Entrar `/entrar` [Site]

Mostra [Obs]: "Como você quer entrar?" com "Sou creator", "Sou explorador", "Tenho um restaurante/estabelecimento". "Ainda não tem conta? Escolha o tipo e toque em Criar conta."

Fluxo [Falta]:

1. A escolha fica na URL (`?como=creator|estabelecimento`) para o depois do login.
2. Opções: e-mail com link mágico e "Continuar com Google" [Dec]. O Instagram não aparece aqui: ele é pedido depois, como verificação do perfil. Sem "Continuar com Apple" [Dec].
3. Link mágico: `auth.sendMagicLink` → tela "Enviamos um link para <e-mail>. Ele vale 15 minutos." com "Reenviar" liberado depois de 60 s.
4. `/entrar/link` recebe o token, cria a sessão (Better Auth) e chama `me.get`.
5. Destino:

| Situação | Vai para |
| --- | --- |
| Tem `?volta=` | a rota pedida |
| Escolheu creator e não tem perfil | `/criador/pedido` |
| Escolheu estabelecimento e não tem empresa | `/estabelecimento/reivindicar` (com `?lugar=` se veio de lá) |
| Tem um perfil só | o painel dele |
| Tem dois ou mais | `/perfil` |

Estados: link expirado ("Este link expirou. Peça outro."); link já usado; `rate_limited`; erro do Google (volta para `/entrar` com mensagem).

"Sou explorador" leva a `/voo` [Site], que continua como hoje e fica fora do escopo [Dec].

## 5. Área do creator

### 5.1 Pedido e status `/criador/pedido` (E3) [Falta]

Mostra um assistente curto e, depois de enviar, o status.

| Passo | Campos | Chamada | Validação |
| --- | --- | --- | --- |
| Seu perfil | @ (preenchido se veio do `/pedir`), nome de exibição, cidade (autocomplete) | `geo.autocomplete` | @ único: erro `handle_taken` mostra "Este @ já tem um mapa. É seu? Fale com a gente." |
| Seus temas | nichos: restaurantes e cafés, viagens, passeios, esportes e clubes [Obs] | | pelo menos 1 |
| Vincular Instagram | "Vincule o Instagram do seu perfil" (verificação, não login) | `instagram.authUrl({ purpose: 'creator' })` | obrigatório [Dec]; o @ que volta precisa bater com o digitado (`handle_mismatch`); conta pessoal mostra a mensagem de 5.3 |
| Termos | aceite dos termos e da privacidade | | obrigatório |
| Enviar | | `creators.submitApplication` | |

Status (query reativa `creators.getMine`):

| `status` | Tela |
| --- | --- |
| `pending_review` | "Estamos analisando seu perfil." Mostra o que a análise achou até agora (seguidores, lugares encontrados) quando `autoReview` termina. |
| `approved` | "Seu perfil foi aprovado." Botão "Ver sugestões". A tela muda sozinha quando a equipe aprova. |
| `rejected` | motivo padrão e "Falar com a gente" |
| `suspended` | aviso e contato |

### 5.2 Painel `/criador` [Falta]

Mostra:

- Cartão do mapa: link, "Copiar link", "Ver meu mapa", lugares publicados (e "de 20" no Grátis).
- Cartão de sugestões: "N lugares para revisar" com botão para a caixa.
- Cartão de importação: última leitura, próxima automática (pagos), "Buscar posts novos".
- Cartão de audiência: visitas dos últimos 7 dias (`GET /insights/:creatorId/summary`).
- Guia de primeiros passos [Proj]: conectar Instagram, revisar sugestões, aprovar o primeiro lugar, escrever um relato, personalizar o mapa, colocar o link na bio. Cada passo leva à tela certa e marca feito pelos dados (não por clique).

Chamadas: `creators.getMine`, `creatorPlaces.counts`, `ingest.currentRun`, Worker `/insights/:creatorId/summary`.

Tempo real: os três cartões do Convex atualizam sozinhos. O cartão de audiência atualiza ao abrir a tela.

### 5.3 Conexões `/criador/conexoes` (E4) [Site parcial]

Mostra [Obs] o texto da demonstração: "Você entra pela tela oficial da plataforma. A senha nunca passa pelo JoyMap." e os blocos "O JoyMap analisa: publicações autorizadas: legenda, localização e data" e "O JoyMap não lê: mensagens, lista de seguidores e comentários".

| Ação | Chamada | Resultado | Estado |
| --- | --- | --- | --- |
| Autorizar | `instagram.authUrl({ purpose: 'creator' })` e redireciona | volta para `/criador/conexoes?ok=1` ou `?erro=<code>` | [Site] botão de exemplo; [Falta] |
| Reconectar | mesma função | | [Falta] |
| Desconectar | `instagram.disconnect`, com confirmação | "O seu mapa continua no ar, mas não atualiza mais sozinho." | [Falta] |

Erros na volta do OAuth:

| `code` | Mensagem |
| --- | --- |
| `handle_mismatch` | "Você entrou com @<outro>. Entre com @<seu @> ou mude o @ do seu pedido." |
| `instagram_not_professional` | "Sua conta do Instagram é pessoal. Para vincular, mude para conta profissional (é grátis): Configurações > Tipo de conta e ferramentas > Mudar para conta profissional. Depois, toque em Vincular de novo." [Dec] sem caminho alternativo |
| autorização cancelada | "Você cancelou a autorização." |

Enquanto a integração não for aprovada pela Meta (`flags.instagramLive = false`), a tela mostra que a leitura é feita pelos posts públicos e que a conexão oficial chega depois. [Obs] o site já avisa que a integração "depende de aprovação das plataformas". [Proj] texto.

### 5.4 Importação `/criador/importacao` (E5) [Site parcial]

Mostra:

- **[Dec]** Primeira leitura ("uau"): logo após a aprovação, lê os 30 posts mais recentes (de 10 a 30) e mostra os lugares aparecendo um a um, com pin caindo no mapa e contador subindo, até o botão "Revisar meus lugares". Nos planos pagos, a tela avisa em seguida "Agora estamos lendo o resto do seu histórico". Perfil com menos de 10 posts: lê todos e oferece "Adicionar lugar à mão". [Proj] animação.
- Leitura atual com progresso: posts lidos, analisados, lugares achados (`ingest.currentRun`). **[Site]** o site já tem a animação "Lendo suas publicações… 0 lugares".
- Histórico de leituras (`ingest.listRuns`): data, tipo, posts, lugares novos, erro.
- Cotas do mês (`billing.getPlan.quotas`).

| Ação | Chamada | Regra |
| --- | --- | --- |
| Buscar posts novos | `ingest.startIncremental` | desativado durante uma leitura (`import_in_progress`) ou sem cota (`quota_exceeded`, mostra quando renova) |
| Colar link de post | `ingest.importPostUrl({ url })` | URL `instagram.com/p/...` ou `/reel/...`; erro `post_not_owned` mostra "Este post não é do seu perfil." |

Tempo real: a barra de progresso e a contagem de lugares sobem sozinhas.

### 5.5 Caixa de sugestões `/criador/sugestoes?aba=` (E9) [Falta]

Abas: Prontas, Escolha o lugar, Sem endereço, Recusadas. Contadores de `creatorPlaces.counts`.

Cada cartão (`SuggestionCard`):

- Nome, categoria, bairro, mini mapa com o pin.
- De onde veio, com ícone: Colab, @ na legenda, Pessoa marcada, Nome na legenda, Localização do post.
- Posts de origem (miniaturas, link para o post).
- Confiança como texto ("certeza alta", "pouca certeza"). Nunca só cor. [Proj]
- Selo "publi" sugerido, com troca rápida (espontânea, convite, parceria paga).

| Ação | Chamada | Resultado |
| --- | --- | --- |
| Aprovar | `creatorPlaces.approve` | o cartão sai da aba e o contador de "Lugares" sobe. Toast "Vai aparecer no seu mapa em instantes." |
| Aprovar selecionados | `creatorPlaces.approveMany` | |
| Recusar | `creatorPlaces.reject({ reason })` | pergunta o motivo em menu: Não é um lugar, Não indico, Lugar errado, Outro |
| Escolher o lugar certo (aba ambígua) | `creatorPlaces.chooseCandidate` | lista de candidatos com distância e endereço |
| Marcar no mapa (aba sem endereço) | `geo.autocomplete` → `creatorPlaces.setManualLocation` | `MapPinPicker` com busca e pin arrastável |
| Editar antes de aprovar | `creatorPlaces.update` | nome, categoria, emoji do pin |
| Mudar parceria | `creatorPlaces.setPaid` | |
| Recuperar recusada | `creatorPlaces.unhide` (volta para sugerida) | só na aba Recusadas |

Regras:

- Plano Grátis com 20 aprovados: "Aprovar" mostra `plan_place_limit` com "Você chegou a 20 lugares. Assine o Criador para o mapa completo." e link para Plano. [Obs] limite.
- "Aprovar" fica desativado sem coordenada (`place_needs_location`).
- Aprovar em lote respeita o limite e diz quantos entraram.

Estados: vazio por aba ("Nada para revisar agora" / "Nenhuma sugestão recusada"); importando ("Ainda lendo seus posts. Novas sugestões vão aparecer aqui."); erro de carregamento com "Tentar de novo".

Tempo real: durante a importação, cartões novos entram no topo com destaque suave e o contador da aba sobe.

### 5.6 Lugares do meu mapa `/criador/lugares` [Falta]

Mostra lista e mapa dos lugares com status Aprovado ou Oculto. Filtros: categoria, bairro, com ou sem relato, publi. Busca por nome.

| Ação | Chamada |
| --- | --- |
| Abrir | `/criador/lugares/:id` |
| Ocultar e mostrar | `creatorPlaces.hide`, `unhide` |
| Remover | `creatorPlaces.remove`, com `ConfirmDialog` ("O relato desta visita também será apagado.") |
| Juntar duplicados | selecionar dois e `creatorPlaces.mergeEntries` |
| Adicionar lugar | `PlaceSearch` → `places.searchForCreator` → `creatorPlaces.addManual` |

Contador "N de 20" no Grátis.

### 5.7 Lugar no meu mapa e relato `/criador/lugares/:id` (E9, E10) [Falta]

Duas colunas no computador, uma no celular.

Bloco "Como aparece no meu mapa":

| Campo | Controle | Chamada | Validação |
| --- | --- | --- | --- |
| Nome no meu mapa | texto | `creatorPlaces.update` | 2 a 80 caracteres |
| Categoria | lista | `creatorPlaces.update` | uma |
| Emoji ou ícone do pin | seletor (Criador e Pro) | `creatorPlaces.update` | |
| Localização | `MapPinPicker` | `creatorPlaces.setManualLocation` | |
| Parceria | espontânea, convite, parceria paga | `creatorPlaces.setPaid` | |
| Esconder a oferta deste lugar | chave | `creatorPlaces.hideOffer` | |
| Sugerir correção do lugar para todos | botão | `places.suggestEdit` | |

Bloco "Como foi a visita" (`VisitForm`):

| Campo | Controle | Validação |
| --- | --- | --- |
| Quando foi | mês e ano | não no futuro |
| Como foi | texto | até 1.000 caracteres, contador |
| O que pedir | lista de até 5 itens | até 60 caracteres cada |
| Preço por pessoa | até R$ 50, R$ 50 a 100, R$ 100 a 200, acima de R$ 200 | opcional |
| Bom para | casal, família, amigos, sozinho, trabalho | vários |
| Etiquetas | pet friendly, opção vegana, aceita reserva, acessível, ao ar livre | vários |
| Recomendação | [A definir] Q8. Proposta: Recomendo muito, Recomendo, Para ocasião específica | |
| Fotos | até 5, subir ou escolher capas dos posts | 5 MB, JPEG, PNG, WEBP, HEIC |
| Mostrar no perfil do lugar | chave, ligada | |

| Ação | Chamada | Resultado |
| --- | --- | --- |
| "Escrever com base no post" | `visits.draftFromPost` | preenche o texto, o que pedir e etiquetas como rascunho; mostra que veio da legenda |
| Salvar rascunho | `visits.create` ou `visits.update` | |
| Publicar | `visits.publish` | toast "Publicado no seu mapa e no perfil do lugar"; erro `moderation_rejected` mostra o motivo |
| Despublicar | `visits.unpublish` | |
| Nova visita | `visits.create` | lista de visitas com data (`visits.list`) |
| Subir foto | `files.generateUploadUrl` → envio direto → `visits.setPhotos` | `UploadField` com progresso |

Regras:

- Sair com mudanças não salvas pede confirmação. [Proj]
- Publicar só com o lugar aprovado. Se o lugar estiver oculto, o botão explica "Mostre o lugar no mapa para publicar."
- Prévia ao lado: como a ficha fica no mapa e como o relato fica no perfil do lugar.

### 5.8 Estúdio de estilo `/criador/estudio` (US-11.4, 11.5) [Falta]

Mostra [Obs] as opções que o site lista: nome e foto, modelo (ex. Solar), formato dos pins (ex. gota), estilo do mapa (ex. Claro), bio, cor principal, símbolos (emoji e SVG próprio após revisão), layout, links da bio.

| Controle | Chamada | Plano | Validação |
| --- | --- | --- | --- |
| Nome, foto, bio | `me.update`, `creators.updateStyle` | todos | bio até 160 |
| Modelo | `creators.updateStyle` | Criador, Pro | |
| Formato do pin | `creators.updateStyle` | Criador, Pro | |
| Estilo do mapa (tiles) | `creators.updateStyle` | Criador, Pro | estilos com licença ok (Q12) |
| Cor principal | `creators.updateStyle` | Criador, Pro | hex; aviso se o contraste com o texto ficar abaixo de 4,5:1 [Proj] |
| Símbolos por categoria | `creators.updateStyle` | Criador, Pro | emoji ou SVG; SVG entra "em revisão" |
| Links da bio | `creators.updateStyle` | todos | até 5, https |
| Sem marca JoyMap | `creators.updateStyle` | Pro | |
| Domínio próprio | `creators.setCustomDomain` → mostra o CNAME → `domains.verify` | Pro | domínio válido; status "aguardando DNS", "ativo", "erro" |
| Endereço do mapa | `creators.setSlug` | todos | `[a-z0-9._-]`, 3 a 30; único |

Prévia ao vivo com `maps.preview` (query reativa) num quadro de celular, igual ao "9:41" do site [Site].

Grátis vê os controles travados com "Disponível no Criador" e link para Plano. [Obs] Grátis usa o tema padrão.

### 5.9 Insights `/criador/insights` (E12) [Site parcial]

Mostra [Obs] o desenho do site: "Buscas sem resultado", "Categorias e bairros", "Mais abertos", "Você decide", "Privacidade", com "Ideia de conteúdo".

| Bloco | Chamada (Worker) | Plano |
| --- | --- | --- |
| Visitas totais por dia | `GET /insights/:creatorId/summary?periodo=` | todos |
| Buscas sem resultado, com "Ideia de conteúdo" | `GET /insights/:creatorId/searches` + `insights.contentIdeas` no Convex | Criador, Pro |
| Categorias e bairros buscados | `GET /insights/:creatorId/rankings?tipo=dims` | Criador, Pro |
| Lugares mais abertos e cliques em rota | `GET /insights/:creatorId/rankings?tipo=places` | Criador, Pro |
| Compartilhar com os lugares | chave `creators.setShareAggregates` com texto "Os lugares veem só contagens do próprio pin, sem pessoas." | todos |

Período: 7, 30, 90 dias (365 no Pro). Datas no fuso do creator. Números abaixo da amostra mínima aparecem como "menos de 3".

Autenticação do Worker: o front pede um JWT ao Better Auth (plugin JWT) e manda em `Authorization`. [Proj]

Estados: sem dados ainda ("Compartilhe o link do mapa para ver os primeiros números"); Grátis vê os blocos pagos borrados com chamada para o Criador.

### 5.10 Roteiros `/criador/roteiros` (US-11.8) [Falta] [A definir]

Lista de roteiros, criar, editar paradas (arrastar para ordenar a partir dos lugares aprovados), publicar. Chamadas `itineraries.*`. Venda e patrocínio só depois de Q14.

### 5.11 Plano `/criador/plano` (E15) [Site parcial]

Mostra [Obs] a mesma tabela do site (Grátis, Criador R$ 39,90, Pro R$ 79, mensal e anual com "2 meses grátis") e o plano atual de `billing.getPlan`: status, fim do período grátis, renovação, cancelamento agendado, cotas do mês.

| Ação | Chamada | Resultado |
| --- | --- | --- |
| Assinar | `billing.checkout({ planKey, period })` | redireciona ao Stripe; volta em `/criador/plano?ok=1` |
| Trocar de plano | `billing.changePlan` | confirmação com o valor do ajuste |
| Gerenciar pagamento, faturas, cancelar | `billing.portal` | abre o Portal do Stripe |

Regras:

- Antes do lançamento da cobrança, os botões mostram "Grátis durante o teste" e não abrem o Stripe. [Obs] "nenhuma cobrança está ativa". [Proj] flag `flags.billingLive`.
- Voltar do Stripe com `?ok=1` mostra "Confirmando pagamento…" até o webhook atualizar `billing.getPlan` (query reativa).
- Pix aparece se Q20 disser sim.

### 5.12 Configurações do mapa `/criador/configuracoes` [Falta]

| Opção | Chamada | Padrão |
| --- | --- | --- |
| Endereço do mapa | `creators.setSlug` | @ |
| Deixar o Google encontrar meu mapa | `creators.setIndexable` | ligado [Proj] |
| Aparecer no mapa geral | `creators.setNetworkMap` | desligado [Obs] |
| Compartilhar contagens com os lugares | `creators.setShareAggregates` | desligado [Obs] |
| Mostrar ofertas dos lugares | `creators.setShowOffers` | [A definir] Q19 |
| Aprovar sozinho sugestões com certeza alta | `creators.setAutoApprove` | desligado; só pagos [Proj] |
| Resumo diário de sugestões por e-mail | `me.update` (preferências) | ligado [Proj] |

Cada chave salva na hora e mostra "Salvo".

## 6. Área do estabelecimento

### 6.1 Buscar e reivindicar `/estabelecimento/reivindicar` (US-13.1) [Falta]

- Campo de busca com nome, bairro ou @. `places.searchPublic` com espera de 300 ms entre teclas.
- Cada resultado: nome, endereço, "indicado por N creators", estado (sem dono, verificado).

| Resultado | Botão | Chamada |
| --- | --- | --- |
| Sem dono | "É o meu lugar" | `businesses.createDraft` (se faltar) → `kyb.start({ placeId })` → `/estabelecimento/reivindicar/:caseId` |
| Verificado | "Faço parte da equipe" | mostra "Peça um convite ao responsável" [Proj] |
| Caso aberto por outra empresa | "É o meu lugar" | abre como disputa (US-13.6), com aviso |
| Não achou | "Meu lugar não aparece" | `waitlist.joinBusiness` |

Erros: `rate_limited`, `kyb_case_open` ("Você já tem um pedido para este lugar." com link).

### 6.2 Assistente do KYB `/estabelecimento/reivindicar/:caseId` (US-13.2 a 13.5) [Falta]

Passos com `KybStepper`. O estado de cada passo vem de `kyb.get` (query reativa).

| Passo | Mostra | Ação | Chamada | Validação |
| --- | --- | --- | --- | --- |
| 1. Responsável | nome, cargo, telefone, e-mail de contato | Salvar | `kyb.updateCompany` | telefone com DDD; e-mail válido |
| 2. Empresa | CNPJ (ou CPF, Q16), razão social preenchida pela consulta | Consultar | `kyb.updateCompany` → `kyb.checkCnpj` | CNPJ com 14 dígitos e dígito verificador; resultado: ativo, alerta ou inválido |
| 3. Instagram do lugar | @ esperado do lugar; texto "Entre com o Instagram do estabelecimento para provar que a conta é sua" | Entrar com Instagram | `instagram.authUrl({ purpose: 'kyb', refId: caseId })` | volta com `passed` ou erro `handle_mismatch` ("Você entrou com @x. Este lugar está ligado a @y.") |
| 4. Endereço | pin do lugar e endereço do CNPJ, com a distância | Confirmar | só leitura; alerta acima de 500 m | |
| 5. Revisão | resumo e "Enviar para análise" | Enviar | `kyb.updateCompany({ submit: true })` | todos os passos obrigatórios `passed` ou `warning` |

Depois de enviar: "Recebemos seu pedido. A equipe confere cada pedido antes de liberar o painel." [Obs]. A tela muda sozinha para aprovado, recusado ou "precisamos de mais informação" (com campo de resposta e upload de documento se a equipe pedir).

**[Dec]** A verificação é só pelo Instagram: o passo 3 é obrigatório. Conta pessoal recebe a mesma mensagem da tela de conexões (5.3) pedindo para mudar para profissional. **[Proj]** "Meu lugar não tem Instagram" abre contato com a equipe, fora do produto.

### 6.3 Painel `/estabelecimento` (US-14.1, 14.7) [Site parcial]

Mostra [Obs] o desenho do painel de exemplo do site: nome, "lugar verificado", contagens ("criadores indicaram", "indicações", "com publi declarada"), "Indicações recebidas" com creator e data, "Bandeira da semana", "Aberturas e pedidos de rota em desenvolvimento".

| Bloco | Chamada |
| --- | --- |
| Contagens e indicações recentes | `businessPanel.recommendations({ placeId })` |
| Oferta ativa | `promotions.list({ placeId, status: 'active' })` |
| Aberturas e rotas | Worker `GET /insights/business/:businessId/places` |
| Troca de unidade | seletor com `businesses.getMine` |

Regras: contagens com amostra mínima ("menos de 10"); explicação "Só aparecem números de creators que permitiram compartilhar." [Obs].

Tempo real: indicação nova entra na lista sozinha (query reativa), e o sino avisa.

### 6.4 Perfil do lugar `/estabelecimento/perfil/:placeId` (US-14.2) [Falta]

Formulário com prévia ao lado do perfil público.

| Campo | Controle | Validação |
| --- | --- | --- |
| Nome de exibição | texto | 2 a 80 |
| Descrição | texto | até 600, contador |
| Categoria | lista + até 3 secundárias | |
| Endereço e pin | `PlaceAddressField` (autocomplete) + `MapPinPicker` | mudança acima de 300 m mostra "Vai para análise antes de valer" |
| Horário | `HoursEditor`: por dia, vários turnos, fechado, exceções e feriados | abre antes de fechar, ou passa da meia-noite marcado |
| Telefone, WhatsApp | texto | formato BR |
| Site, cardápio, reserva | URL | https |
| Faixa de preço | 4 níveis | |
| Comodidades | chips | |
| Fotos e capa | `UploadField`, até 12, arrastar para ordenar | 5 MB cada |

| Ação | Chamada |
| --- | --- |
| Salvar seção | `placeProfile.update`, `placeProfile.setHours`, `placeProfile.setPhotos` |
| Ver histórico de edições | leitura de `placeEdits` (via `placeProfile.history` [Proj]) |
| Ver pedidos de correção | lista e "Aplicar" ou "Recusar" |

Regras: o relato dos creators aparece na prévia, mas sem botão de editar. Só "Denunciar". [Obs] regra de confiança. Papel "leitura" vê tudo travado.

### 6.5 Indicações `/estabelecimento/indicacoes` (US-14.1) [Falta]

Lista completa de creators que indicaram: avatar, nome, link do mapa, data da aprovação, publi, relato (se publicado). Filtros: unidade, período, publi. Chamada `businessPanel.recommendations`. Sem botão de contato direto nesta versão. [Proj]

### 6.6 Promoções `/estabelecimento/promocoes` (US-14.3 a 14.6) [Falta]

Lista com abas: Ativas, Agendadas, Rascunhos, Encerradas. Cada linha: título, unidades, janela no fuso do lugar, status, visualizações e toques (Worker `GET /insights/business/:businessId/promotions`).

Criar e editar (`PromotionForm`):

| Campo | Controle | Validação |
| --- | --- | --- |
| Tipo | desconto %, valor, cortesia, combo, evento | |
| Título | texto | até 60 |
| Descrição | texto | até 280 |
| Regras | texto | até 500 |
| Desconto | número | 1 a 90% ou valor maior que 0 |
| Código | texto | opcional, `[A-Z0-9]` até 20 |
| Foto | `UploadField` | opcional |
| Unidades | seleção | pelo menos 1 |
| Começa e termina | data e hora no fuso do lugar, com o nome do fuso visível | fim depois do começo; até 90 dias [Proj]; erro `promotion_window_invalid` |
| Repetir | dias da semana e horas (ex. quintas, 18h a 23h) | opcional |
| Limite de usos | número | opcional |

| Ação | Chamada | Resultado |
| --- | --- | --- |
| Salvar rascunho | `promotions.create` ou `promotions.update` | |
| Enviar | `promotions.submit` | status "Em análise", depois "Agendada" ou "Ativa"; recusa mostra o motivo |
| Pausar, retomar, encerrar | `promotions.pause`, `resume`, `end` | |
| Duplicar | `promotions.create` com os dados | [Proj] |

Regras: limite de 3 ativas por unidade (`promotion_limit`). Prévia "como aparece no mapa", com o rótulo "Oferta do estabelecimento" fixo. Texto de ajuda: "A oferta aparece para quem abre o mapa de um creator que indicou você. Ela não muda a posição do seu lugar." [Obs].

Tempo real: a linha muda de "Agendada" para "Ativa" sozinha na hora marcada.

### 6.7 Unidades e equipe [Falta]

- `/estabelecimento/unidades`: lista de unidades verificadas e pendentes; "Adicionar unidade" abre a busca (6.1) e chama `kyb.addUnit`. [A definir] Q18.
- `/estabelecimento/equipe`: membros com papel (dono, gerente, leitura); convidar por e-mail (`businesses.invite`); remover (`businesses.removeMember`, com confirmação); convite aceito por `businesses.acceptInvite` ao entrar pelo link do e-mail.

### 6.8 Plano do estabelecimento `/estabelecimento/plano` [Falta] [A definir]

Hoje [Obs]: "Reivindicar é grátis" e "Acesso antecipado, sem cobrança nesta etapa". A tela mostra o plano grátis e o que está por vir. Checkout só quando Q21 for respondida.

## 7. Conta, avisos e administração

### 7.1 Conta `/conta` [Falta]

| Seção | Ações | Chamadas |
| --- | --- | --- |
| Dados pessoais | nome, foto, e-mail (confirma no novo), fuso | `me.update`, `auth.changeEmail`, `files.generateUploadUrl` |
| Formas de entrar | link mágico, Google (ligar ou desligar) | Better Auth |
| Instagram vinculado | @ vinculado a cada perfil, data, "Vincular de novo" | `instagram.authUrl` |
| Sessões | lista com aparelho, data e cidade aproximada; "Sair de todas" | `auth.listSessions`, `auth.revokeSessions` |
| Privacidade | medição de campanhas, mapa geral, dados agregados | `consents.list`, `consents.set` |
| Exportar dados | "Gerar arquivo" e link quando pronto | `exports.request`, `exports.get` (reativo) |
| Perfis | criar perfil de creator ou de estabelecimento | `creators.createDraft`, `businesses.createDraft` |
| Excluir conta | texto dos 7 dias, digitar "EXCLUIR" para confirmar | `me.requestDeletion` |

### 7.2 Avisos `/avisos` [Falta]

Lista de `notifications.list` com filtro lido e não lido, "Marcar todas como lidas". Cada aviso leva à tela certa.

### 7.3 Administração `/admin/*` [Falta]

| Tela | Mostra | Chamadas |
| --- | --- | --- |
| Creators | fila com nota, seguidores, amostra de lugares; aprovar ou recusar com motivo | `admin.creators.list`, `decide` |
| KYB | casos com passos, alertas e documentos; aprovar, recusar, pedir informação; disputas | `admin.kyb.list`, `decide`, `resolveDispute` |
| Lugares | duplicados, geocodificação duvidosa, votos de "não é lugar", correções sem dono; juntar, mudar pin, fechar | `admin.places.queue`, `merge`, `update`, `setStatus` |
| Moderação | denúncias, SVGs do Estúdio, promoções recusadas pelo filtro | `admin.moderation.*`, `admin.assets.review` |
| Ajustes | pesos dos sinais, limites, `billingLaunchAt`, `kybAutoApprove`, flags | `admin.settings.*` |
| Personificar | buscar pessoa e entrar como ela, com faixa fixa "Você está vendo como <nome>" | `admin.impersonate` |

## 8. Componentes

### 8.1 O que já existe no site [Site]

Os nomes de arquivo não são conhecidos (o código não foi lido). Os componentes abaixo foram vistos na tela:

| Componente visto | Onde | Reuso |
| --- | --- | --- |
| Mapa com pins, contagens por região, + e −, atribuição | landing, `/@demo`, `/para-restaurantes` | base do `PublicMap` |
| Cabeçalho do mapa (foto, nome, @, contagem) | `/@demo` | `MapHeader` |
| Abas Início, Bairros, Categorias, Roteiros | `/@demo` | `MapTabs` |
| Chips de filtro (Abertos agora, Ao meu redor, categorias) | `/@demo` | `FilterChips` |
| Cartão de lugar com bairro, categoria e "ABERTO AGORA" | `/@demo` | `PlaceListItem` |
| Moldura de celular "9:41" | landing | prévia do Estúdio e da ficha |
| Tabela de planos com mensal e anual | landing | `PlanTable` em `/criador/plano` |
| Painel de exemplo do restaurante | `/para-restaurantes` | base do painel 6.3 |
| Carrossel de Insights | landing | base dos blocos 5.9 |
| Lista de perguntas com busca e filtros | `/perguntas` | |
| Escolha de tipo de conta | `/entrar` | |
| Campo de e-mail com "Receber link" | `/voo` | base do login por link mágico |
| Cartões de roteiro | `/roteirosjoy` | |

### 8.2 A criar [Falta] [Proj]

| Componente | Uso |
| --- | --- |
| `AuthGate`, `ProfileSwitcher` | guarda de rota e troca de perfil |
| `AppShellCreator`, `AppShellBusiness` | moldura logada |
| `NoticeBar`, `NotificationBell` | avisos do topo e sino |
| `ConfirmDialog` | remover, desconectar, excluir conta, sair sem salvar |
| `UploadField` | upload direto para o storage do Convex com progresso, checagem de tipo e tamanho, conversão de HEIC no servidor |
| `MapPinPicker` | escolher ou arrastar pin, com geocodificação reversa |
| `PlaceAddressField`, `PlaceSearch` | autocomplete de endereço e busca de lugar |
| `ImportProgress` | progresso da importação |
| `SuggestionCard`, `SignalBadge`, `ConfidenceLabel` | caixa de sugestões |
| `CandidatePicker` | escolher entre candidatos ambíguos |
| `SponsorshipToggle`, `PubliBadge` | parceria e selo publi |
| `VisitForm`, `VisitCard` | relato no painel e no perfil público |
| `PlaceSheet` | ficha do lugar no mapa público |
| `OfferBanner` | oferta do estabelecimento, sempre rotulada |
| `HoursEditor`, `OpenNowLabel` | horário e "Aberto agora" no fuso do lugar |
| `StyleStudio`, `PhonePreview` | Estúdio com prévia |
| `InsightsCard`, `MinSampleValue` | painéis com amostra mínima |
| `KybStepper` | assistente do KYB |
| `PromotionForm`, `PromotionRow`, `TimezoneHint` | promoções |
| `PlanTable`, `QuotaMeter`, `PlanLock` | plano, cotas e recurso travado |
| `ConsentBanner` | consentimento de medição |
| `ErrorState`, `EmptyState`, `Skeleton` | estados padrão |

## 9. Regras que valem em várias telas

### 9.1 Estados padrão [Proj]

Toda tela com dados tem: carregando (esqueleto, não spinner de página inteira), vazio (o que fazer a seguir), erro (mensagem pelo `code` e "Tentar de novo"), sem permissão (explica o plano ou o papel).

`useQuery` devolve `undefined` enquanto carrega: o esqueleto aparece só nesse caso. [Trad]

### 9.2 Tempo real [Trad]

O modelo assinava canais do Supabase Realtime e fechava ao sair da tela. Aqui, toda tela logada usa `useQuery` do Convex e atualiza sozinha. Não há canal para abrir ou fechar.

| Query | Telas |
| --- | --- |
| `me.get` | guarda de rota, troca de perfil |
| `creators.getMine` | pedido, painel, Estúdio, configurações |
| `ingest.currentRun` | painel, importação, aviso do topo |
| `creatorPlaces.counts`, `listSuggestions` | menu, caixa de sugestões |
| `maps.preview` | Estúdio |
| `kyb.get` | assistente do KYB, aviso do topo |
| `businessPanel.recommendations` | painel e indicações do estabelecimento |
| `promotions.list` | promoções |
| `billing.getPlan` | plano, avisos |
| `notifications.list` | sino, avisos |
| `exports.get` | conta |

O mapa público e o perfil público do lugar não são reativos: leem o snapshot do Worker. Insights leem o D1 pelo Worker ao abrir e ao trocar o período.

### 9.3 Validações comuns [Proj]

| Dado | Regra |
| --- | --- |
| @ do Instagram | sem "@", minúsculas, `[a-z0-9._]`, 1 a 30, não termina com ponto |
| E-mail | formato válido, minúsculas |
| Telefone | DDI 55 + DDD + número; aceita fixo e celular |
| CNPJ | 14 dígitos e dígitos verificadores |
| URL | https, até 300 caracteres |
| Cor | hex `#RRGGBB` |
| Imagens | até 5 MB, JPEG, PNG, WEBP, HEIC |
| Textos | contador visível perto do limite |

A validação da tela é só ajuda. O backend valida tudo de novo.

### 9.4 Erros [Trad]

- As funções do Convex lançam `ConvexError({ code, message })`. O Worker devolve `{ error: { code, message } }`.
- A tela escolhe a mensagem pelo `code` (lista na seção 6.15 do backend), em português, num dicionário em `lib/errors.ts`.
- `plan_place_limit`, `plan_feature_locked`, `quota_exceeded`: mostram `PlanLock` com link para Plano.
- `instagram_needs_reconnect`: abre o aviso de reconectar.
- `unauthenticated`: volta para `/entrar?volta=`.

### 9.5 Fuso e datas [Proj]

- Horário de funcionamento, "Aberto agora" e janelas de promoção: sempre no fuso do lugar. Quando o fuso do lugar for diferente do aparelho, mostrar o nome (ex. "horário de Lisboa").
- Painéis: no fuso do perfil (creator ou empresa), com o nome do fuso no seletor de período.
- Datas relativas ("há 2 meses" [Obs]) para posts; datas completas em listas de auditoria.
- `Intl.DateTimeFormat` com o fuso IANA; nada de cálculo manual de horas.

### 9.6 Medição e consentimento [Dec]

- PostHog inicia em todas as páginas sem cookies e sem IP, pelo proxy `/ph`.
- Google Ads e HiMetrica só carregam depois de "Aceito" no `ConsentBanner`. Revogar em `/conta` descarrega na próxima abertura.
- O mapa público não carrega PostHog nem anúncios. Só os eventos próprios do `/e`. [Proj] para o seguidor do creator não ser rastreado.
- Sem gravação de sessão no KYB e na conta. [Proj]

### 9.7 Planos na tela [Obs]

- Recurso pago no Grátis aparece travado, com o nome do plano que libera.
- Contador "N de 20 lugares" no Grátis.
- Antes do lançamento da cobrança, nenhum botão abre o Stripe (`flags.billingLive`).

### 9.8 Regras de confiança na tela [Obs]

- Selo "publi" sempre visível quando a indicação é convite ou paga, no mapa, na ficha e no perfil do lugar.
- Oferta sempre com "Oferta do estabelecimento", visualmente separada do relato.
- O estabelecimento nunca vê botão de editar relato.

### 9.9 Celular e acessibilidade [Proj]

- O mapa público é pensado primeiro para o celular (vem da bio). Painéis funcionam no celular, com tabelas virando listas.
- Botão só com ícone tem `aria-label`. Status nunca só por cor. Foco visível. Pins com alternativa em lista.
- Lista do mapa público navegável por teclado e leitor de tela.

## 10. Do site atual até a versão final

### 10.1 O que já existe [Site]

| Área | O que tem | O que falta |
| --- | --- | --- |
| Landing | conteúdo completo, mapa demo, planos, perguntas | formulário real, og, tirar `noindex`, corrigir "WAGLI INSIGHTS" |
| Mapa público `/@demo` | mapa, filtros, abas, lista, 15 lugares fictícios | dados do snapshot, ficha do lugar, busca com eventos, ofertas, "Como chegar" |
| Para restaurantes | conteúdo completo, painel de exemplo | busca real, passo de verificação pelo Instagram, fluxo de KYB |
| Entrar | escolha do tipo de conta | login real (link mágico, Google), destino por perfil |
| `/voo` | login de explorador por e-mail (tela) | fora do escopo |
| RoteirosJoy | roteiros de exemplo | dados reais (Q14) |
| Perguntas | 15 perguntas com busca | ajustes de texto |
| Termos | estrutura e consentimentos | texto jurídico, página de Privacidade e Contato |
| Hospedagem | GitHub Pages, rotas profundas com 404 | Worker do Cloudflare com fallback de SPA |

### 10.2 O que falta construir [Falta]

Toda a área logada (creator, estabelecimento, conta, admin), o perfil público do lugar, a página de pedir o mapa, o Worker e a ligação com o Convex.

### 10.3 Ordem sugerida [Proj]

1. Worker do Cloudflare: hospedar a SPA, corrigir os 404, meta e og, proxy do PostHog.
2. Convex e Better Auth: login por link mágico e Google, `me.get`, guarda de rota, troca de perfil.
3. Pedido do creator, análise automática e fila de aprovação no admin.
4. Importação pela Apify, extração e resolução, com a caixa de sugestões e o progresso em tempo real.
5. Lugares do mapa, relato da visita e snapshot do mapa público com dados reais.
6. Perfil público do lugar.
7. Eventos do mapa (Queue e D1) e Insights.
8. Conexão oficial do Instagram (depende da aprovação da Meta), usada pelo creator e pelo KYB.
9. Reivindicação e KYB, painel do estabelecimento, edição do perfil.
10. Promoções e ofertas no mapa.
11. Estúdio de estilo e domínio próprio.
12. Planos e Stripe (quando `billingLive`).
13. Roteiros, conforme Q14.

## 11. Perguntas abertas do frontend

As perguntas Q1 a Q32 estão no `backend_joymap.md`. Estas são só de tela:

| # | Pergunta |
| --- | --- |
| F1 | Qual framework de UI e roteador o código atual usa (React, Vue, Svelte)? O código não foi lido. Dá para anexar o repositório? |
| F2 | Vai ter tema escuro? |
| F3 | "Quero meu mapa" vai para uma página própria de pedido (`/pedir`, proposta) ou continua em `/entrar?criar=1`? |
| F4 | O perfil público do lugar fica em `/lugar/:slug` ou dentro do mapa do creator? |
| F5 | O painel do creator e do estabelecimento precisa funcionar bem no celular na primeira versão, ou primeiro no computador? |
| F6 | Nome do domínio final (o site está em github.io). |
| F7 | O mapa público pode guardar o snapshot no navegador para abrir sem internet? |
