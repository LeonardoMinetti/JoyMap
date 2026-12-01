# JoyMap · Especificação do backend

Versão 1 · 25/11/2026

Este documento descreve o que o backend do JoyMap precisa fazer: user stories com critérios de aceite, regras de negócio (cotas, planos, fuso e publicação), serviços e funções, filas e tarefas agendadas, integrações externas (Apify, API do Instagram, Apple e mapas, Stripe, Claude, e-mail, PostHog) e o banco de dados completo. O formato segue o modelo do "Agendador de Posts", mas o produto, a stack e as regras são do JoyMap.

## 0. Como ler este documento

Cada item traz a sua origem entre colchetes:

| Marca | Significa |
| --- | --- |
| **[Obs]** | Observado no site atual (leonardominetti.github.io/JoyMap), em 25/11/2026. O site é uma demonstração sem backend. |
| **[Dec]** | Decisão do Lucas no pedido desta spec (perfis, fluxo de scraping, KYB pelo @, stack). |
| **[Trad]** | Tradução do modelo: o modelo usava Supabase (pgmq, pg_cron, Realtime, RLS, Storage, Vault). Aqui virou Convex ou Cloudflare. A tabela 1.4 mostra cada troca. |
| **[Proj]** | Escolha de projeto para o item funcionar. Não foi pedida. Pode ser trocada. |
| **[A definir]** | Não foi decidido. Não invento. Está nas perguntas abertas (seção 13). |

Decisões já tomadas:

- **[Dec]** A área logada tem dois perfis: **creator** e **estabelecimento**. Uma pessoa pode ter os dois com o mesmo e-mail. **[Obs]** O site já mostra isso em `/entrar` ("Dá para ter mais de uma com o mesmo e-mail") e tem também o perfil **explorador**, que fica fora desta versão (seção 12).
- **[Dec]** O JoyMap faz scraping do perfil do creator e procura, em cada post: colabs com estabelecimentos, nomes de estabelecimentos na legenda e @ de estabelecimentos.
- **[Dec]** Para cada estabelecimento achado, o JoyMap procura o @ no Instagram e/ou o endereço citado, obtém latitude e longitude e cria ou enriquece o perfil do estabelecimento na base.
- **[Dec]** O creator autoriza cada estabelecimento antes de ele aparecer no seu mapa, e pode contar como foi a visita. Esse relato aparece no perfil do estabelecimento.
- **[Dec]** A base de estabelecimentos (citados ou incluídos por creators) alimenta um processo de KYB. O estabelecimento cria conta, prova que é dono do @ do Instagram, e depois pode editar o perfil e criar promoções e descontos.
- **[Dec]** Stack: Cloudflare (hospedagem, proteção, cache, D1, KV, e-mail, limitação de requisições, geografia aproximada); Convex e Better Auth (banco, arquivos, funções, autenticação, perfis, integrações); Apple e provedores de mapas (login com Apple, MapKit, OpenStreetMap, CARTO); PostHog sem cookies e sem IP; Google Ads e HiMetrica só com consentimento; Cloudflare Email e Resend para e-mail.
- **[Dec]** Segunda rodada de 25/11/2026: sem login com Apple; o JoyMap não usa Google para mapas nem endereços (caro). A proposta de provedores está em 7.5.
- **[Dec]** Respostas do Lucas em 25/11/2026: (1) o login da pessoa é por e-mail ou Google (SSO); o Instagram não é login, é a verificação que vincula a conta do Instagram ao perfil de creator ou de estabelecimento. A verificação é só pelo Instagram. (2) Quase todos os creators e estabelecimentos têm conta profissional; quem tiver conta pessoal recebe uma mensagem simples pedindo para mudar. (3) A primeira experiência do creator precisa ser "uau" lendo de 10 a 30 posts.
- **[Dec]** Dos serviços do modelo entram: **Apify**, **API do Instagram**, **Stripe** e **Claude** (texto e extração).
- **Ficam fora, de forma explícita:**
  - **Blotato.** No modelo ela publica posts no Instagram e no TikTok. O JoyMap não publica nada nas redes do creator: ele só lê posts e mostra um mapa. Não há uso real. Entraria só se um dia o JoyMap publicar algo em nome do creator (por exemplo, um post automático "novo lugar no meu mapa"), o que não foi pedido.
  - **Remotion.** No modelo ele renderiza reels. O JoyMap não gera vídeo nesta versão. Um uso possível no futuro é gerar um vídeo ou story do mapa ou de um roteiro para o creator compartilhar. Fica registrado como ideia na seção 12, sem spec.
  - **Supabase.** Substituído por Convex e Cloudflare (ver 1.4).

## 1. Visão geral

### 1.1 Entidades principais

```
Pessoa (conta Better Auth, um e-mail)
  ├─ Perfil de creator  (0 ou 1)  → mapa público, posts importados, lugares aprovados, relatos de visita
  └─ Membro de estabelecimento (0 ou N) → empresa (KYB) → 1 ou N lugares (unidades) → promoções

Lugar (place): registro canônico de um estabelecimento na base, com lat/long
  ├─ nasce de menções em posts de creators ou de inclusão manual de um creator
  ├─ pode ser reivindicado por uma empresa verificada (KYB)
  └─ mostra: dados do lugar, creators que indicaram, relatos de visita, promoções ativas
```

**[Proj]** "Lugar" é a unidade física com coordenada. "Empresa" é quem passou pelo KYB. Uma empresa pode ter várias unidades. **[Obs]** O site diz: "Rede com várias unidades? Cada unidade vira um pin."

### 1.2 Peças

```
Navegador (SPA atual, Vite)                                     [Obs]
  ├─ lê dados por queries reativas do Convex (área logada)       [Dec] [Trad]
  ├─ chama mutations e actions do Convex para ações com efeito   [Dec]
  ├─ mapa público lê um snapshot servido pelo Worker (KV + cache) [Proj]
  └─ PostHog sem cookies e sem IP, via proxy no Worker           [Dec] [Proj proxy]
Cloudflare                                                       [Dec]
  ├─ Worker + static assets: hospeda a SPA com fallback de rota  [Proj] (corrige o 404 de rotas do GitHub Pages [Obs])
  ├─ WAF, Bot Fight, Turnstile: proteção                         [Dec] [Proj Turnstile]
  ├─ Cache: snapshot de mapas e perfis de lugar                  [Dec]
  ├─ KV: snapshots, domínios próprios, flags, redirecionamentos   [Dec]
  ├─ D1: eventos agregados do mapa público (buscas, aberturas, rotas, ofertas) [Dec] [Proj uso]
  ├─ Queues: ingestão de eventos do mapa → D1                     [Trad]
  ├─ Cron Triggers: consolidação e limpeza do D1                  [Trad]
  ├─ Rate limiting: rotas públicas                                [Dec]
  ├─ request.cf: país, região e cidade aproximados               [Dec]
  └─ Email Service: e-mails transacionais                         [Dec]
Convex                                                           [Dec]
  ├─ banco de documentos com índices e busca textual             [Dec]
  ├─ file storage: fotos de lugares, avatares, documentos do KYB [Dec]
  ├─ queries, mutations, actions, HTTP actions                    [Dec]
  ├─ scheduler e crons: pipelines e tarefas recorrentes           [Trad]
  ├─ componentes: Better Auth, Workpool, Rate Limiter, Action Retrier [Proj]
  └─ reatividade: a tela atualiza sozinha (substitui o Realtime)  [Trad]
Externos
  ├─ Apify: scraping de posts do creator e de perfis citados      [Dec]
  ├─ API do Instagram (login do Instagram): prova de dono do @ e leitura oficial de mídia [Dec]
  ├─ Claude: extração de lugares em legendas e textos             [Dec] [Proj papel]
  ├─ Base própria de lugares (Overture Maps, Brasil) no D1: nome → estabelecimento [Proj] proposta de 25/11
  ├─ LocationIQ: endereço → lat/long, reverso e autocomplete [Proj] proposta de 25/11
  ├─ Foursquare Places API: reserva para nome → estabelecimento [Proj] proposta de 25/11
  ├─ OpenStreetMap (Overpass): horário de funcionamento (`opening_hours`) [Proj]
  ├─ Apple Maps Server API: checagem auxiliar opcional [A definir] termos (Q28)
  ├─ CARTO / OpenFreeMap: tiles do mapa                            [Dec] [Obs OpenFreeMap no site]
  ├─ Stripe: assinaturas, portal, (Connect para roteiros [A definir]) [Dec]
  ├─ Cloudflare Email / Resend: e-mail                             [Dec]
  ├─ PostHog: produto e funil                                      [Dec]
  ├─ Google Ads, HiMetrica: campanhas, só com consentimento       [Dec]
  └─ BrasilAPI ou similar: consulta de CNPJ no KYB                [Proj] [A definir provedor]
```

### 1.3 Ciclo de vida de um lugar no mapa do creator

```
post importado ─(extração)→ menção (signal) ─(resolução)→ lugar candidato
   lugar candidato:
     resolvido (confiança alta)   → sugestão "pronta para revisar"
     ambíguo (2+ candidatos)      → sugestão "escolha o lugar certo"
     sem coordenada               → sugestão "marque no mapa"
     não é estabelecimento        → descartado (o creator pode recuperar)

sugestão ─(creator aprova)→ aprovado ─(publicação do snapshot)→ visível no mapa público
        └(creator recusa)→ recusado (não volta a ser sugerido pelo mesmo post)
aprovado ─(ocultar)→ oculto ─(mostrar)→ aprovado
aprovado ─(remover)→ removido
aprovado + relato ─(publicar relato)→ relato visível no perfil do lugar
```

### 1.4 Tradução do modelo (Supabase) para Convex e Cloudflare [Trad]

| No modelo | No JoyMap | Por quê |
| --- | --- | --- |
| Postgres + RLS | Tabelas do Convex. Cada query e mutation checa quem chama (`requireCreator`, `requireBusinessMember`, `requireAdmin`). Não existe RLS; a regra fica na função. | Convex não tem RLS. O navegador nunca acessa tabela direto, só funções. |
| Supabase Realtime (canais `posts:`) | Queries reativas do Convex (`useQuery`). | No Convex toda query assinada atualiza sozinha. Não há canal para abrir ou fechar. |
| Fila `pgmq` + Edge Functions | `ctx.scheduler.runAfter` + componente Workpool (concorrência e nova tentativa) para jobs do produto. Cloudflare Queues só para eventos do mapa público. | Jobs do produto mexem no banco do Convex. Eventos públicos são muitos e ficam na borda. |
| `pg_cron` | `crons.ts` do Convex para jobs do produto. Cron Triggers do Cloudflare para jobs do D1 e do KV. | Cada cron roda perto dos dados que mexe. |
| Supabase Storage | File storage do Convex. | Stack pedida. Imagens públicas passam pelo cache do Cloudflare. |
| Supabase Vault | Tokens cifrados com AES-GCM numa action, chave em variável de ambiente do Convex. | Convex não tem cofre. |
| Supabase Auth | Better Auth com o componente do Convex. | Stack pedida. |
| Rotas `/api` do Next.js | Funções do Convex (chamadas pelo cliente) e HTTP actions (webhooks). Rotas públicas de leitura e eventos ficam num Worker. | Não existe servidor Next.js nesta stack. |

## 2. User stories

Formato: "Como [quem], quero [o quê], para [por quê]". Cada story tem critérios de aceite (CA) e as funções que usa (seção 6). São 16 grupos e 101 stories.

### E1. Landing, lista de espera e aquisição

**US-1.1 Pedir meu mapa** [Obs] [Proj]
Como creator visitante, quero deixar meu @ e e-mail em "Quero meu mapa", para entrar na fila de análise.
- CA1: campos @ do Instagram e e-mail. O @ é normalizado (sem "@", minúsculas, só `[a-z0-9._]`, até 30 caracteres).
- CA2: protegido por Turnstile e por limite de 5 pedidos por IP por hora no Worker. O IP não é guardado.
- CA3: o mesmo @ não cria dois pedidos. Repetir só atualiza o e-mail e avisa "Seu pedido já está na fila".
- CA4: e-mail de confirmação com link mágico para criar a conta (US-2.1).
- Funções: `waitlist.join`, `auth.sendMagicLink`.

**US-1.2 Ver a prévia do meu mapa antes da aprovação** [Proj]
Como creator visitante, quero ver quantos lugares o JoyMap achou nos meus posts públicos, para ter vontade de continuar.
- CA1: depois do pedido, o sistema roda uma análise curta (até 30 posts recentes) pela Apify.
- CA2: mostra só contagens ("encontramos 12 lugares em 30 posts") e até 3 nomes. Não publica nada.
- CA3: a análise curta conta na cota de custo da Apify (3.1) e não roda de novo para o mesmo @ em 7 dias.
- Funções: `waitlist.preview`, `ingest.startPreviewRun`.
- [A definir] Se a prévia entra na primeira versão. Ver Q1.

**US-1.3 Entrar na lista como estabelecimento** [Obs]
Como dono de restaurante visitante, quero buscar o meu lugar e pedir acesso, para ver quem me indica.
- CA1: busca por nome entre lugares já na base (US-13.1). Se não achar, deixa nome, cidade, @ e contato.
- CA2: **[Obs]** "Você só precisa do nome do lugar e de um contato."
- CA3: se o lugar não está na base, o pedido fica salvo e o sistema avisa por e-mail quando um creator indicar o lugar. **[Obs]** "Se ainda não foi, avisamos quando acontecer."
- Funções: `places.searchPublic`, `waitlist.joinBusiness`.

**US-1.4 Consentimento de medição** [Dec]
Como visitante, quero escolher se aceito medição de campanhas, para controlar meus dados.
- CA1: PostHog roda sempre, sem cookies e sem IP.
- CA2: Google Ads e HiMetrica só carregam depois de "Aceito" no aviso. Recusar não muda nada no uso.
- CA3: a escolha fica no navegador e, com conta, em `consents` (kind `ads_measurement`).
- Funções: `consents.set`.

**US-1.5 Páginas públicas indexáveis** [Obs] [Proj]
Como dono do produto, quero que a landing, os mapas e os perfis de lugar apareçam no Google e com prévia nas redes, para crescer.
- CA1: o Worker devolve 200 em toda rota da SPA (hoje rotas profundas devolvem 404 [Obs]).
- CA2: o Worker injeta `title`, `description`, `og:*` e `twitter:*` em `/`, `/@:handle` e `/lugar/:slug` a partir do snapshot no KV.
- CA3: a home deixa de ter `noindex` [Obs] quando o produto abrir. Mapas e lugares só são indexáveis se o creator ou o lugar permitirem (US-11.7).
- CA4: `sitemap.xml` gerado pelo Worker a partir do KV.
- Funções: Worker `GET /*` (SSR de meta), `GET /sitemap.xml`.

**US-1.6 Atribuição de campanha** [Dec] [Proj]
Como dono do produto, quero saber de qual campanha veio cada pedido, para medir o funil.
- CA1: `utm_*`, `gclid` e referrer ficam no pedido da lista (`waitlist.source`).
- CA2: conversões vão para Google Ads e HiMetrica só com consentimento (US-1.4).
- CA3: eventos de funil no PostHog: `waitlist_joined`, `preview_seen`, `account_created`, `creator_approved`, `instagram_connected`, `first_place_approved`, `map_published`, `business_claim_started`, `business_verified`, `subscription_started`.
- Funções: `waitlist.join`, `analytics.track` (servidor, sem IP).

### E2. Conta, autenticação e perfis

**US-2.1 Entrar com link mágico** [Obs] [Dec]
Como pessoa, quero entrar sem senha, recebendo um link por e-mail, para não decorar outra senha.
- CA1: **[Obs]** `/voo` já mostra "Sem senha: mandamos um link para o seu e-mail".
- CA2: Better Auth com plugin de link mágico. Link vale 15 minutos e uma vez. [Proj] prazo.
- CA3: limite de 3 links por e-mail a cada 10 minutos e 20 por IP por hora.
- CA4: a resposta é a mesma para e-mail novo ou existente (não revela se há conta).
- Funções: `auth.sendMagicLink`, `auth.verifyMagicLink` (Better Auth).

**US-2.2 Entrar com Google** [Dec]
Como pessoa, quero entrar com a minha conta Google, para entrar com um toque.
- CA1: Better Auth com provedor Google (SSO).
- CA2: se o e-mail já existe por link mágico, liga as duas formas na mesma conta.
- CA3: o login não pede nem usa o Instagram. O Instagram entra depois, como verificação do perfil (US-4.1 e US-13.3). [Dec]
- CA4: **[Dec]** sem login com Apple (resposta de 25/11).
- Funções: `auth.signInSocial('google')`.

**US-2.3 Escolher e trocar de perfil** [Obs] [Dec]
Como pessoa com mais de um perfil, quero escolher se entro como creator ou como estabelecimento, para ver o painel certo.
- CA1: depois de entrar, se a pessoa tem só um perfil, vai direto para ele. Se tem dois ou mais, escolhe.
- CA2: o perfil ativo fica em `appUsers.activeProfile` e a troca não pede novo login.
- CA3: criar um perfil novo (creator ou estabelecimento) a partir da conta existente.
- Funções: `me.get`, `me.setActiveProfile`, `creators.createDraft`, `businesses.createDraft`.

**US-2.4 Dados pessoais** [Proj]
Como pessoa, quero mudar nome, foto, e-mail e idioma, para manter a conta em dia.
- CA1: trocar e-mail pede confirmação no e-mail novo.
- CA2: idiomas: pt nesta versão. [A definir] en e es. Ver Q3.
- Funções: `me.update`, `auth.changeEmail`, `files.generateUploadUrl`.

**US-2.5 Sessões e saída** [Proj]
Como pessoa, quero ver onde estou logado e sair de tudo, para proteger a conta.
- CA1: lista de sessões com aparelho e data. A cidade vem do `request.cf` no momento do login, aproximada. [Dec] geografia aproximada.
- CA2: "Sair de todas as sessões".
- Funções: `auth.listSessions`, `auth.revokeSessions`.

**US-2.6 Excluir conta** [Proj] [Trad]
Como pessoa, quero excluir minha conta, para apagar meus dados.
- CA1: 7 dias de arrependimento com acesso bloqueado. Depois, exclusão definitiva. [Trad] regra do modelo, mantida como proposta.
- CA2: o mapa público sai do ar na hora do pedido.
- CA3: relatos de visita do creator somem dos perfis de lugar. Os lugares continuam na base, sem a ligação com o creator.
- CA4: se a pessoa é a única dona de uma empresa verificada, a exclusão pede antes passar a posse ou encerrar a empresa.
- CA5: assinaturas do Stripe são canceladas no fim do período.
- Funções: `me.requestDeletion`, `me.cancelDeletion`, cron `account-deletion`.

**US-2.7 Exportar meus dados** [Obs]
Como pessoa, quero baixar meus dados em JSON e CSV, para ter uma cópia.
- CA1: **[Obs]** todos os planos têm "Exportar dados (JSON e CSV)".
- CA2: o arquivo é gerado numa action, salvo no storage e enviado por link que vale 24 horas.
- Funções: `exports.request`, `exports.get`.

### E3. Cadastro e aprovação do creator

**US-3.1 Completar o pedido de creator** [Obs] [Proj]
Como creator com conta, quero completar meu perfil de creator, para ser analisado.
- CA1: campos: @ do Instagram, nome de exibição, cidade principal, nichos (restaurantes e cafés, viagens, passeios, esportes e clubes [Obs]), aceite dos termos.
- CA2: o @ precisa ser único entre creators ativos.
- CA3: **[Dec]** o perfil de creator só é ativado depois de vincular o Instagram (US-4.1). O @ digitado aqui é só o esperado; quem vale é o @ que o Instagram devolve.
- Funções: `creators.submitApplication`.

**US-3.2 Análise automática do perfil** [Obs] [Dec]
Como dono do produto, quero que o sistema leia o perfil público do creator, para decidir a entrada.
- CA1: o scraping do perfil (Apify) traz seguidores, bio, categoria, se é conta profissional e os posts recentes.
- CA2: **[Obs]** "A entrada depende da análise do perfil e de um número mínimo de seguidores". O mínimo fica em `settings.creatorMinFollowers`. [A definir] valor. Ver Q4.
- CA3: o sistema calcula uma nota: seguidores, % de posts com lugar detectado, frequência de posts. Abaixo do mínimo, o pedido vai para revisão manual, não é recusado sozinho.
- Funções: `creators.autoReview`, `ingest.startProfileRun`.

**US-3.3 Revisão manual** [Obs]
Como equipe JoyMap, quero aprovar ou recusar creators, para controlar a qualidade.
- CA1: fila com nota, seguidores, amostra de lugares achados e posts.
- CA2: aprovar libera o painel e dispara a importação completa (US-5.1). Recusar manda e-mail com motivo padrão.
- Funções: `admin.creators.list`, `admin.creators.decide`.

**US-3.4 Aviso de aprovação** [Proj]
Como creator, quero ser avisado quando for aprovado, para começar.
- CA1: e-mail e aviso no painel.
- CA2: **[Obs]** "30 dias grátis após aprovação e lançamento": o período grátis começa no que vier por último, aprovação ou lançamento da cobrança (3.2).
- Funções: `notifications.send`, `email.send`.

**US-3.5 Escolher o endereço do meu mapa** [Obs] [Proj]
Como creator aprovado, quero escolher o link do meu mapa, para colocar na bio.
- CA1: padrão `joymap.../@<handle>`. **[Obs]** o site usa `/@demo`.
- CA2: o slug é único. Trocar o slug cria um redirecionamento do antigo por 90 dias (KV `redirect:`).
- Funções: `creators.setSlug`.

### E4. Conexão do Instagram do creator

**US-4.1 Vincular o Instagram ao perfil (verificação)** [Obs] [Dec]
Como creator, quero autorizar o JoyMap pelo login oficial do Instagram, para provar que o perfil é meu sem dar senha.
- CA0: **[Dec]** a vinculação é a verificação do perfil, não um login. É obrigatória para o perfil de creator ficar ativo. A conta da pessoa continua sendo a de e-mail ou Google.
- CA1: **[Obs]** "Você entra pela tela oficial da plataforma. A senha nunca passa pelo JoyMap."
- CA2: OAuth em `https://www.instagram.com/oauth/authorize` com `client_id`, `redirect_uri`, `response_type=code`, `scope=instagram_business_basic` e `state` assinado.
- CA3: o callback (HTTP action do Convex) troca o código por token curto, depois por token longo (60 dias), e lê `/me?fields=user_id,username,account_type`.
- CA4: o `username` precisa bater com o @ do pedido. Se não bater, a conexão é recusada com aviso.
- CA5: token guardado cifrado (`socialConnections.tokenEncrypted`).
- Funções: `instagram.authUrl`, HTTP `GET /oauth/instagram/callback`.
- CA6: **[Dec]** a API só aceita contas profissionais (Business ou Creator). Se `account_type` vier pessoal, ou a autorização falhar por isso, o sistema devolve `instagram_not_professional` e mostra uma mensagem simples com o passo a passo para mudar para conta profissional (é grátis) e tentar de novo. Não há caminho alternativo.

**US-4.2 Manter a conexão viva** [Proj]
Como creator, quero que a conexão não expire sozinha, para o mapa seguir atualizado.
- CA1: cron diário renova tokens com menos de 10 dias de validade (`refresh_access_token`).
- CA2: falha na renovação marca `needs_reconnect` e manda e-mail.
- Funções: cron `instagram-token-refresh`, `instagram.refreshToken`.

**US-4.3 Reconectar** [Trad]
Como creator, quero reconectar quando a conexão cair, para voltar a atualizar.
- CA1: o painel mostra "Reconecte o Instagram" quando `status = needs_reconnect`.
- Funções: `instagram.authUrl` (mesma função).

**US-4.4 Desconectar e revogar** [Obs] [Proj]
Como creator, quero desconectar o Instagram, para parar a leitura.
- CA1: apaga o token. O mapa e os lugares aprovados continuam.
- CA2: para o sync automático. O plano continua, mas o mapa só muda manualmente.
- CA3: o callback de "remoção de autorização" e o de "exclusão de dados" da Meta apagam token e posts importados daquele perfil.
- Funções: `instagram.disconnect`, HTTP `POST /webhooks/meta/deauthorize`, `POST /webhooks/meta/data-deletion`.

**US-4.5 Ver o que o JoyMap lê** [Obs]
Como creator, quero ver claramente o que é lido e o que não é, para confiar.
- CA1: **[Obs]** "O JoyMap analisa: publicações autorizadas: legenda, localização e data. O JoyMap não lê: mensagens, lista de seguidores e comentários."
- CA2: o scraping é configurado para não trazer comentários nem seguidores (7.1). Esta promessa é um requisito técnico, não só texto.

### E5. Scraping e importação dos posts do creator

**US-5.1 Importação inicial** [Dec]
Como creator aprovado, quero que o JoyMap leia todo o meu histórico, para achar todos os lugares que já indiquei.
- CA1: **[Dec]** primeiro roda uma leitura curta dos 30 posts mais recentes (de 10 a 30), para as primeiras sugestões chegarem rápido. Depois, nos planos Criador e Pro, roda o histórico completo em segundo plano. No Grátis, só a leitura curta (3.1).
- CA2: os posts entram em `posts` em lotes de 100. Cada post entra uma vez (`network + externalId` único).
- CA3: o progresso aparece na hora no painel: posts lidos, posts analisados, lugares achados.
- CA4: falha da Apify tenta de novo até 3 vezes com espera crescente. Depois, `importRuns.status = failed` e aviso.
- Funções: `ingest.startImport`, HTTP `POST /webhooks/apify`, `ingest.fetchDataset`, `ingest.upsertPosts`.

**US-5.2 Atualização automática** [Obs] [Dec]
Como creator do plano Criador ou Pro, quero que posts novos entrem sozinhos, para o mapa ficar em dia.
- CA1: **[Obs]** "Atualização automática do mapa, a partir dos seus posts" nos planos pagos.
- CA2: cron a cada 6 horas pega creators pagos com `lastSyncAt` mais antigo e roda a Apify só nos posts mais novos que o último importado (`onlyPostsNewerThan`).
- CA3: lugares novos viram sugestões. Nada vai ao ar sem aprovação, a não ser que o creator ligue a aprovação automática (US-9.6).
- Funções: cron `creator-sync`, `ingest.startIncremental`.
- [A definir] Frequência. Ver Q6.

**US-5.3 Atualizar agora** [Proj]
Como creator, quero pedir uma leitura na hora, para incluir um post que acabei de fazer.
- CA1: botão "Buscar posts novos". Limite por plano (3.1).
- CA2: com uma leitura em andamento, o botão fica desativado.
- Funções: `ingest.startIncremental`.

**US-5.4 Colar um post** [Obs]
Como creator, quero colar o link de um post, para incluir um lugar sem esperar a leitura.
- CA1: **[Obs]** "é possível começar colando as publicações ou adicionando lugares".
- CA2: aceita link de post ou reel do próprio creator. Link de outro perfil é recusado.
- CA3: roda a Apify só naquele link e segue a extração normal.
- Funções: `ingest.importPostUrl`.

**US-5.5 Leitura oficial como fonte complementar** [Dec] [Proj]
Como dono do produto, quero usar a API oficial do Instagram quando ela estiver aprovada, para depender menos do scraping.
- CA1: com conexão ativa, o sync lê `/me/media` (legenda, data, permalink, tipo, mídia) pela API oficial.
- CA2: a Apify continua sendo usada para o que a API oficial não traz: colaboradores, pessoas marcadas e localização do post.
- CA3: os dois caminhos gravam o mesmo formato em `posts`, com `source = 'apify' | 'ig_api'`.
- Funções: `instagram.fetchMedia`, `ingest.mergePost`.

**US-5.6 Histórico de importações** [Proj]
Como creator, quero ver as leituras feitas e o resultado, para entender o que mudou.
- CA1: lista de `importRuns` com data, tipo, posts lidos, lugares novos e erro.
- Funções: `ingest.listRuns`.

### E6. Detecção de estabelecimentos nos posts

**US-6.1 Colabs com estabelecimentos** [Dec]
Como creator, quero que posts em colab com um restaurante virem sugestão, para não perder parcerias.
- CA1: lê os coautores do post (`coauthorProducers` na Apify). Cada coautor que não é o creator vira um sinal `coauthor`.
- CA2: um sinal `coauthor` tem peso alto (5.2).
- CA3: colab marca a indicação como "parceria" por padrão. O creator pode mudar (US-10.4).
- Funções: `extract.processPost`.

**US-6.2 @ mencionados na legenda e pessoas marcadas** [Dec]
Como creator, quero que os @ que cito e marco virem sugestões, para o mapa nascer sozinho.
- CA1: extrai `@handle` da legenda com a regra `@([A-Za-z0-9._]{1,30})`, sem e-mails.
- CA2: lê as contas marcadas na foto (`taggedUsers`).
- CA3: ignora o próprio creator e uma lista de @ que não são lugares (marcas de produto, outros creators conhecidos). A lista começa vazia e cresce com a revisão (US-6.6).
- Funções: `extract.processPost`.

**US-6.3 Nomes de estabelecimentos na legenda** [Dec] [Proj]
Como creator, quero que o nome de um lugar escrito na legenda, sem @, seja reconhecido, para pegar indicações antigas.
- CA1: o Claude lê a legenda e devolve JSON: lista de `{name, handle?, addressText?, neighborhood?, city?, category?, isPaid?, evidence, confidence}`.
- CA2: a chamada usa saída estruturada com esquema fixo. Resposta inválida é descartada e o post fica `extractionStatus = failed` para nova tentativa.
- CA3: só manda a legenda, o nome do local marcado e a cidade do creator. Não manda imagem nem dados de pessoas.
- CA4: só roda em post com indício de lugar (palavras de comida, endereço, localização marcada) ou quando não há @. [Proj] filtro barato para economizar.
- Funções: `extract.llmCaption`.

**US-6.4 Localização marcada no post** [Dec] [Proj]
Como creator, quero que a localização do post ajude a achar o lugar, para acertar a unidade certa.
- CA1: lê `locationName` e `locationId` do post. Quando a Apify traz lat/long do local, guarda como sinal geográfico forte.
- CA2: um post com localização e sem @ vira sinal `location_tag`.
- Funções: `extract.processPost`.

**US-6.5 Parceria paga** [Obs] [Proj]
Como seguidor, quero saber quando uma indicação foi paga, para confiar no mapa.
- CA1: **[Obs]** "Indicações pagas aparecem sempre com a marca de publi."
- CA2: marca `isPaid` quando: há rótulo de parceria paga no post (se a Apify trouxer), ou a legenda tem #publi, #ad, #publicidade, "parceria", "publipost", ou o Claude marcar.
- CA3: o creator confirma ou corrige na revisão. Depois de publicado, só o creator muda.
- Funções: `extract.processPost`, `creatorPlaces.setPaid`.

**US-6.6 Descartar o que não é lugar** [Proj]
Como creator, quero que pessoas, marcas e produtos não virem sugestão, para não perder tempo.
- CA1: cada @ passa por um classificador: perfil comercial com categoria de comida, bebida, hospedagem, lazer ou varejo local, endereço na bio ou link de reserva ou cardápio → provável lugar.
- CA2: recusar uma sugestão como "não é um lugar" grava o @ em `handleVerdicts` (`not_a_place`), que vale para todos os creators depois de 3 votos ou de revisão da equipe.
- Funções: `resolve.classifyHandle`, `creatorPlaces.reject`.

**US-6.7 Reprocessar com regras novas** [Proj]
Como equipe, quero reprocessar posts quando a extração melhorar, para achar lugares que ficaram de fora.
- CA1: cada post guarda `extractionVersion`. Subir a versão permite reprocessar por creator ou em lote.
- CA2: reprocessar não recria sugestões já recusadas.
- Funções: `admin.extract.reprocess`.

### E7. Resolução e geolocalização do estabelecimento

**US-7.1 Achar o lugar pelo @** [Dec]
Como sistema, quero transformar um @ citado num lugar com coordenada, para colocar no mapa.
- CA1: se o @ já existe em `places.igHandle`, liga o sinal a esse lugar.
- CA2: se não existe, roda o scraping do perfil do @ (cache de 30 dias em `igProfileCache`): nome, bio, categoria, site, telefone e endereço comercial quando o perfil mostra.
- CA3: o endereço achado vai para a geocodificação (US-7.3).
- Funções: `resolve.byHandle`, `ingest.scrapeProfile`.

**US-7.2 Achar o lugar pelo nome** [Dec] [Proj]
Como sistema, quero achar um lugar citado só pelo nome, para cobrir legendas sem @.
- CA1: busca primeiro na base própria de lugares (`places` do Convex e a referência Overture no D1, ver 7.4) com o nome, a categoria e a região: coordenada da localização do post, senão a cidade do creator.
- CA2: se nada passar do limite de nota, consulta a Foursquare Places API (Search ou Place Match) como reserva. [Proj] proposta.
- CA3: cada candidato recebe nota (5.2). Um candidato acima do limite resolve. Dois ou mais perto um do outro na nota viram "ambíguo".
- Funções: `resolve.byName`, `geo.searchPlaces`, `geo.searchFoursquare`.

**US-7.3 Geocodificar o endereço** [Dec]
Como sistema, quero obter latitude e longitude de um endereço, para marcar o pin.
- CA1: LocationIQ (`/v1/search` para endereço, `/v1/reverse` para coordenada). [Proj] proposta de 25/11, ver 7.4. Antes de chamar, usa a coordenada que já vier do post marcado ou do perfil do @, quando houver.
- CA2: guarda `lat`, `lng`, `geoSource`, `geoConfidence` e o endereço normalizado (rua, número, bairro, cidade, UF, CEP, país).
- CA3: resultado que cai fora do país ou da cidade esperada fica com confiança baixa e vai para revisão.
- CA4: cache por endereço normalizado (`geocodeCache`) para não pagar duas vezes.
- Funções: `geo.geocode`, `geo.reverseGeocode`.

**US-7.4 Escolher a unidade certa de uma rede** [Obs] [Proj]
Como creator, quero escolher qual unidade visitei quando o restaurante tem várias, para o pin ficar no lugar certo.
- CA1: um @ com várias unidades na base vira "ambíguo" com as unidades como opções.
- CA2: a localização do post, se houver, escolhe a unidade mais próxima e só pede confirmação.
- Funções: `resolve.byHandle`, `creatorPlaces.chooseCandidate`.

**US-7.5 Evitar lugares duplicados** [Proj]
Como sistema, quero que o mesmo lugar não exista duas vezes, para juntar as indicações.
- CA1: mesmo `igHandle` e menos de 150 m: mesmo lugar.
- CA2: nomes parecidos (similaridade acima de 0,85 após normalizar) e menos de 50 m: mesmo lugar.
- CA3: mesmo `appleId` ou `osmId`: mesmo lugar.
- CA4: casos no meio vão para a fila de revisão da equipe (US-16.2). Juntar dois lugares move tudo para o que fica e deixa `mergedInto` no outro.
- Funções: `places.findDuplicates`, `admin.places.merge`.

**US-7.6 Fuso e horário do lugar** [Proj]
Como sistema, quero saber o fuso e o horário de funcionamento do lugar, para mostrar "Aberto agora".
- CA1: o fuso (IANA, ex. `America/Sao_Paulo`) sai da coordenada.
- CA2: horário de funcionamento vem, nesta ordem: o estabelecimento verificado, o OpenStreetMap (`opening_hours`, via Overpass ou o próprio LocationIQ), a Foursquare quando o lugar foi resolvido por ela. Ver Q7.
- CA3: sem horário conhecido, o lugar não entra no filtro "Abertos agora" [Obs] e mostra "Horário não informado".
- Funções: `geo.timezoneFor`, `places.enrichHours`.

**US-7.7 Marcar no mapa à mão** [Obs] [Proj]
Como creator, quero arrastar o pin quando o sistema não achar o endereço, para não perder a indicação.
- CA1: o creator busca um endereço ou solta o pin no mapa. A coordenada é confirmada por geocodificação reversa.
- CA2: a coordenada manual vale só para o mapa do creator até a equipe ou o estabelecimento confirmar. [Proj] para um creator não mudar o pin de todos.
- Funções: `creatorPlaces.setManualLocation`, `geo.reverseGeocode`.

### E8. Base de estabelecimentos

**US-8.1 Criar o perfil do lugar** [Dec]
Como sistema, quero criar um perfil público para cada lugar resolvido, para reunir as indicações.
- CA1: o perfil nasce com `status = unverified` e os dados de origem (Instagram, Overture, LocationIQ, Foursquare, OSM), cada campo com a fonte.
- CA2: o slug é `<nome>-<bairro>` normalizado, com número no fim se repetir.
- CA3: o perfil só fica público quando pelo menos um creator aprovou o lugar.
- Funções: `places.create`, `places.publicProfile`.

**US-8.2 Enriquecer o perfil** [Dec]
Como sistema, quero completar dados que faltam, para o perfil ficar útil.
- CA1: campos enriquecidos: categoria, telefone, site, link de reserva ou cardápio, horário, faixa de preço, foto de capa.
- CA2: cron semanal refaz o enriquecimento de lugares com dados mais velhos que 60 dias e com indicação ativa.
- CA3: dados de um estabelecimento verificado nunca são sobrescritos pelo enriquecimento.
- Funções: cron `places-refresh`, `places.enrich`.

**US-8.3 Categorias** [Obs]
Como seguidor, quero filtrar por tipo de lugar, para achar o que quero.
- CA1: categorias observadas: Restaurante, Cafeteria & comidinhas, Doces & confeitaria, Hamburgueria & lanches, Pizza, Bar & cervejaria, Padarias. Filtros: Restaurantes, Drinks, Doces, Pizza, Lanches [Obs].
- CA2: cada lugar tem uma categoria principal e até 3 secundárias. O creator pode trocar a categoria só no seu mapa.
- Funções: `places.setCategory`, `creatorPlaces.update`.

**US-8.4 Lugar fechado** [Proj]
Como creator, quero saber se um lugar do meu mapa fechou, para tirar do mapa.
- CA1: a equipe, o estabelecimento ou 3 avisos de creators marcam `closed`.
- CA2: lugar fechado some dos mapas e mostra "fechado" no perfil. O creator recebe aviso.
- Funções: `places.reportClosed`, `admin.places.setStatus`.

**US-8.5 Pedido de correção** [Obs]
Como creator ou visitante, quero avisar um dado errado do lugar, para corrigir.
- CA1: **[Obs]** "Endereço, nome e categoria errados queimam a indicação."
- CA2: o pedido vai para o estabelecimento verificado, ou para a equipe se não houver dono.
- Funções: `places.suggestEdit`.

**US-8.6 Perfil público do lugar** [Dec]
Como seguidor, quero abrir o perfil do lugar, para ver quem indicou e o que disseram.
- CA1: mostra nome, categoria, endereço, mapa, horário, links, creators que indicaram (só os que aprovaram), relatos de visita publicados e promoções ativas.
- CA2: promoções aparecem sempre separadas e marcadas como "do estabelecimento" [Obs].
- CA3: selo "verificado" quando há empresa com KYB aprovado.
- Funções: `places.publicProfile` (snapshot no KV, ver 7.12).

### E9. Revisão e aprovação pelo creator

**US-9.1 Caixa de sugestões** [Dec] [Obs]
Como creator, quero ver os lugares achados nos meus posts, para decidir o que vai ao mapa.
- CA1: **[Obs]** "Nada vai ao ar sem a sua aprovação."
- CA2: cada sugestão mostra nome, categoria, endereço, pin, de onde veio (colab, @ na legenda, pessoa marcada, nome na legenda, localização), os posts de origem e a confiança.
- CA3: abas: Prontas, Escolha o lugar (ambíguas), Sem endereço, Recusadas.
- CA4: a lista atualiza sozinha enquanto a importação roda. [Trad] reatividade do Convex.
- Funções: `creatorPlaces.listSuggestions`, `creatorPlaces.counts`.

**US-9.2 Aprovar um lugar** [Dec]
Como creator, quero autorizar um lugar, para ele aparecer no meu mapa.
- CA1: aprovar muda para `approved`, grava `approvedAt` e agenda a publicação do snapshot (US-11.6).
- CA2: no plano Grátis, aprovar além de 20 lugares é bloqueado com o erro `plan_place_limit` [Obs limite].
- CA3: aprovar só é possível com coordenada (resolvida ou manual).
- Funções: `creatorPlaces.approve`.

**US-9.3 Aprovar em lote** [Proj]
Como creator, quero aprovar várias sugestões de uma vez, para ir rápido.
- CA1: seleciona várias "Prontas" e aprova. A regra de limite vale para o total.
- CA2: a publicação do snapshot acontece uma vez só, no fim.
- Funções: `creatorPlaces.approveMany`.

**US-9.4 Recusar, ocultar e remover** [Obs]
Como creator, quero tirar um lugar do mapa, para mostrar só o que indico.
- CA1: **[Obs]** "ocultar ou remover qualquer lugar".
- CA2: recusar (sugestão) pede motivo opcional: não é um lugar, não indico, lugar errado.
- CA3: ocultar tira do mapa e guarda tudo. Remover tira do mapa e apaga o relato.
- Funções: `creatorPlaces.reject`, `creatorPlaces.hide`, `creatorPlaces.unhide`, `creatorPlaces.remove`.

**US-9.5 Editar e juntar** [Obs]
Como creator, quero corrigir nome, endereço e categoria e juntar duplicados, para o mapa ficar certo.
- CA1: **[Obs]** "Você pode editar nome, endereço e categoria, juntar duplicados".
- CA2: a edição do creator vale só no mapa dele (`creatorPlaces.overrides`). Ela vira pedido de correção do lugar (US-8.5).
- CA3: juntar duas entradas do mapa que são o mesmo lugar une os posts e mantém um relato.
- Funções: `creatorPlaces.update`, `creatorPlaces.mergeEntries`.

**US-9.6 Aprovação automática** [Proj]
Como creator de plano pago, quero que sugestões de alta confiança entrem sozinhas, para não revisar tudo.
- CA1: desligada por padrão. Liga em Configurações do mapa.
- CA2: só entram sugestões com confiança acima de 0,9 e de colab ou @ com lugar verificado. As outras continuam na caixa.
- CA3: o creator recebe um resumo do que entrou e pode desfazer.
- Funções: `creators.setAutoApprove`, `extract.autoApprove`.

**US-9.7 Incluir lugar à mão** [Obs]
Como creator, quero adicionar um lugar sem post, para indicar algo que ainda não postei.
- CA1: busca por nome na base própria e, sem resultado, na Foursquare. Escolher um resultado cria ou liga o lugar.
- CA2: **[Dec]** "inclusos por creators": o lugar entra na base com origem `creator_manual`.
- Funções: `places.searchForCreator`, `creatorPlaces.addManual`.

### E10. Relato da visita

**US-10.1 Contar como foi a visita** [Dec]
Como creator, quero escrever como foi a minha visita, para ajudar quem segue e o próprio lugar.
- CA1: campos: data da visita (mês e ano basta), texto (até 1.000 caracteres), o que pedir (até 5 itens), faixa de preço por pessoa, para quem é (casal, família, amigos, sozinho, trabalho), etiquetas (pet friendly, tem opção vegana, aceita reserva, acessível etc.).
- CA2: nota numérica: [A definir]. Ver Q8. **[Proj]** sugestão: não usar nota de 1 a 5, para não virar site de avaliação. Usar "Recomendo muito / Recomendo / Vale para ocasião específica".
- CA3: o relato pode puxar a legenda do post como rascunho, com o Claude resumindo em até 300 caracteres. O creator revisa antes de publicar.
- Funções: `visits.create`, `visits.update`, `visits.draftFromPost`.

**US-10.2 Publicar o relato no perfil do lugar** [Dec]
Como creator, quero que o meu relato apareça no perfil do estabelecimento, para dar crédito à minha indicação.
- CA1: publicar o relato exige o lugar aprovado no mapa.
- CA2: o relato aparece no perfil do lugar com nome, foto e link do mapa do creator, e link para o post original.
- CA3: chave "Mostrar no perfil do lugar" ligada por padrão. Desligar deixa o relato só no mapa do creator. [Proj] padrão.
- Funções: `visits.publish`, `visits.setVisibility`.

**US-10.3 Fotos da visita** [Proj]
Como creator, quero escolher fotos para o relato, para mostrar o lugar.
- CA1: até 5 fotos. Podem ser subidas ou escolhidas entre as capas dos posts de origem.
- CA2: capa de post é guardada como miniatura no storage do Convex, nunca como link direto do Instagram (que expira).
- CA3: limite de 5 MB por foto, JPEG, PNG, WEBP ou HEIC, convertidas para WEBP.
- Funções: `files.generateUploadUrl`, `visits.setPhotos`.
- [A definir] Direito de uso das capas dos posts no perfil do lugar. Ver Q9.

**US-10.4 Indicar parceria** [Obs]
Como creator, quero marcar se a visita foi paga ou a convite, para ser transparente.
- CA1: opções: espontânea, convite (cortesia), parceria paga.
- CA2: convite e parceria paga mostram o selo "publi" [Obs] no mapa e no perfil do lugar.
- Funções: `creatorPlaces.setPaid`.

**US-10.5 Várias visitas ao mesmo lugar** [Proj]
Como creator, quero registrar mais de uma visita, para atualizar a indicação.
- CA1: cada visita é um relato com data. O mapa mostra a mais recente e "mais N visitas".
- Funções: `visits.list`.

**US-10.6 O estabelecimento não muda o relato** [Obs]
Como creator, quero que o restaurante não possa editar ou apagar o meu relato, para manter a confiança.
- CA1: **[Obs]** "Reivindicar o lugar não dá poder sobre o que os criadores publicam."
- CA2: o estabelecimento pode só denunciar um relato (US-16.3).
- CA3: o estabelecimento pode responder ao relato? [A definir] Ver Q10.

### E11. Mapa público do creator e Estúdio de estilo

**US-11.1 Abrir o mapa pela bio** [Obs]
Como seguidor, quero abrir o mapa pelo link da bio, sem app e sem cadastro, para achar os lugares.
- CA1: **[Obs]** "Sem aplicativo, sem cadastro e sem complicação para quem acessa."
- CA2: o Worker serve o snapshot do mapa (`GET /m/:handle.json`) do KV, com cache de borda de 5 minutos e `stale-while-revalidate`.
- CA3: o mapa mostra pins, lista, contagem de lugares, abas Início, Bairros, Categorias e Roteiros [Obs].
- Funções: Worker `GET /m/:handle.json`.

**US-11.2 Filtrar e buscar** [Obs]
Como seguidor, quero buscar e filtrar, para achar o lugar certo.
- CA1: filtros: categoria, bairro, cidade, "Abertos agora", "Ao meu redor" [Obs].
- CA2: busca por nome, categoria, bairro e itens do relato, feita no navegador sobre o snapshot (até 2.000 lugares). [Proj]
- CA3: "Abertos agora" usa o horário do lugar no fuso do lugar (3.3).
- CA4: "Ao meu redor" pede a localização do navegador. Sem permissão, usa a cidade aproximada do `request.cf` e diz que é aproximada. [Dec] geografia aproximada.

**US-11.3 Como chegar** [Dec]
Como seguidor, quero abrir a rota até o lugar, para ir.
- CA1: botão "Como chegar" abre Apple Maps no iPhone e Google Maps nos outros, com a coordenada do lugar.
- CA2: o clique conta como evento `route_click` (US-12.1).
- CA3: **[Proj]** só o link para o app de mapas do aparelho, que é grátis. Rota dentro do JoyMap fica fora. Ver Q11.

**US-11.4 Estúdio de estilo** [Obs]
Como creator dos planos Criador ou Pro, quero mudar a cara do mapa, para ter a minha identidade.
- CA1: **[Obs]** opções: nome e foto, modelo (ex. "Solar"), formato dos pins (ex. gota), estilo do mapa (ex. "Claro"), bio, cor principal, símbolos (inclusive emoji e SVG próprio, após revisão), layout e links da bio.
- CA2: Grátis usa o tema padrão [Obs].
- CA3: SVG enviado passa por limpeza (sem scripts) e revisão da equipe antes de valer.
- CA4: estilos de tiles: os que a licença de CARTO e OpenFreeMap permitem. [A definir] licença comercial da CARTO. Ver Q12.
- Funções: `creators.updateStyle`, `admin.assets.review`.

**US-11.5 Sem marca e domínio próprio** [Obs]
Como creator Pro, quero tirar a marca JoyMap e usar meu domínio, para ter um site próprio.
- CA1: **[Obs]** Pro: "Sem a marca JoyMap na página" e "Domínio personalizado".
- CA2: domínio próprio via Cloudflare for SaaS (hostnames personalizados), com verificação por CNAME. O KV guarda `domain:<host> → handle`.
- Funções: `creators.setCustomDomain`, `domains.verify` (action que chama a API do Cloudflare).
- [Proj] Cloudflare for SaaS para domínios. Ver Q13 sobre custo.

**US-11.6 Publicar o snapshot do mapa** [Proj]
Como sistema, quero gerar uma versão pronta do mapa a cada mudança, para o mapa abrir rápido e aguentar picos.
- CA1: aprovar, ocultar, editar, mudar estilo ou publicar relato agenda `maps.rebuild(creatorId)` com 20 segundos de espera, juntando mudanças próximas.
- CA2: a action monta o JSON (lugares aprovados, campos públicos, estilo, relatos resumidos, promoções ativas resumidas) e grava no KV pela API do Cloudflare. Depois limpa o cache da URL.
- CA3: o snapshot não tem dado privado: nada de e-mail, token, posts recusados, lugares ocultos.
- Funções: `maps.rebuild`, `cloudflare.kvPut`, `cloudflare.purge`.

**US-11.7 Mapa geral e indexação** [Obs]
Como creator, quero escolher se meu mapa entra na descoberta em rede, para controlar a exposição.
- CA1: **[Obs]** "Aparecer no mapa geral" é opcional, desligado por padrão, e o mapa geral "ainda é um protótipo".
- CA2: chave separada para deixar o Google indexar o mapa. [Proj] ligada por padrão para creators aprovados.
- Funções: `creators.setNetworkMap`, `creators.setIndexable`.

**US-11.8 Roteiros** [Obs] [A definir]
Como creator, quero montar roteiros com paradas do meu mapa, para guiar quem segue.
- CA1: **[Obs]** roteiros têm título, cidade, descrição, paradas em ordem. RoteirosJoy lista os roteiros escolhidos pela equipe.
- CA2: nesta versão: roteiro grátis com paradas e ordem. Venda de roteiros (8% Criador, 5% Pro [Obs]) e patrocinados [Obs] ficam [A definir]. Ver Q14.
- Funções: `itineraries.create`, `itineraries.update`, `itineraries.publish`.

### E12. Painel e insights do creator

**US-12.1 Medir o uso do mapa público sem identificar pessoas** [Obs] [Dec]
Como dono do produto, quero contar buscas, aberturas e rotas, para gerar insights sem dados pessoais.
- CA1: o mapa manda eventos para o Worker (`POST /e`): `map_view`, `place_open`, `route_click`, `search` (termo e número de resultados), `filter`, `offer_view`, `offer_click`.
- CA2: o Worker não grava IP nem identificador. Só guarda o país, a região e a cidade aproximados do `request.cf`.
- CA3: o Worker põe os eventos na Cloudflare Queue `map-events`. O consumidor soma por dia em D1 (`*_daily`).
- CA4: limite de 60 eventos por minuto por IP no Worker (rate limiting); o excesso é descartado sem erro.
- Funções: Worker `POST /e`, consumidor `map-events`.

**US-12.2 Painel de visitas** [Obs]
Como creator Grátis, quero ver as visitas totais, para saber se o mapa funciona.
- CA1: **[Obs]** Grátis tem "Visitas totais no painel".
- Funções: Worker `GET /insights/:creatorId/summary`.

**US-12.3 Buscas sem resultado** [Obs]
Como creator Criador ou Pro, quero ver o que a audiência busca e não acha, para ter ideia de conteúdo.
- CA1: **[Obs]** lista de buscas sem resultado em 30 dias com contagem (ex. "Restaurantes japoneses na Liberdade 87").
- CA2: termos normalizados (minúsculas, sem acento, sem palavras vazias). Termo com menos de 3 buscas não aparece. [Proj] amostra mínima.
- CA3: o Claude agrupa termos parecidos e sugere uma "Ideia de conteúdo" [Obs]. Roda uma vez por semana por creator, não a cada abertura.
- Funções: Worker `GET /insights/:creatorId/searches`, `insights.contentIdeas` (action semanal).

**US-12.4 Categorias, bairros, lugares mais abertos e rotas** [Obs]
Como creator Criador ou Pro, quero ver o que mais interessa à audiência, para planejar.
- CA1: rankings de categorias e bairros buscados, lugares mais abertos e cliques em rota.
- CA2: período 7, 30 e 90 dias. Pro tem histórico maior [Obs]: [A definir] quanto. Ver Q15.
- Funções: Worker `GET /insights/:creatorId/rankings`.

**US-12.5 Compartilhar dados agregados com os lugares** [Obs]
Como creator, quero decidir se os lugares veem as contagens do meu mapa, para controlar meus dados.
- CA1: **[Obs]** "Os dados de visitas só chegam a você se o criador decidir compartilhar, em uma escolha separada e revogável." Desligado por padrão [Obs].
- CA2: o lugar só vê números do seu próprio pin, somados entre creators que permitiram, com amostra mínima de 10 por período [Proj].
- Funções: `creators.setShareAggregates`.

### E13. Reivindicação e KYB do estabelecimento

**US-13.1 Encontrar o meu lugar** [Obs]
Como dono de estabelecimento, quero buscar o meu lugar na base, para reivindicar.
- CA1: busca textual do Convex em `places` (nome, bairro, cidade, @). Mostra só lugares com pelo menos uma indicação aprovada.
- CA2: limite de 30 buscas por minuto por pessoa.
- CA3: lugar já verificado mostra "Este lugar já tem dono. Faz parte da equipe? Peça acesso ao dono."
- Funções: `places.searchPublic`.

**US-13.2 Começar a reivindicação** [Dec] [Proj]
Como dono, quero começar o cadastro da empresa, para provar que o lugar é meu.
- CA1: cria `businesses` (rascunho) e `kybCases` ligado ao lugar.
- CA2: pede: nome do responsável, cargo, telefone, e-mail de contato, razão social e CNPJ (ou CPF para MEI e autônomos [A definir], ver Q16).
- CA3: um mesmo lugar não pode ter dois casos abertos de empresas diferentes. O segundo entra como "disputa" (US-13.6).
- Funções: `kyb.start`, `kyb.updateCompany`.

**US-13.3 Provar a posse pelo @ do Instagram** [Dec]
Como dono, quero entrar com o Instagram do estabelecimento, para provar que a conta é minha.
- CA1: mesmo fluxo OAuth de US-4.1, com `state` ligado ao caso de KYB.
- CA2: o `username` devolvido pelo Instagram precisa ser igual ao `igHandle` do lugar. Se o lugar não tem @, o @ da conta conectada passa a ser o do lugar depois da revisão.
- CA3: o `user_id` do Instagram fica guardado. Se o @ mudar de nome depois, o vínculo segue pelo `user_id`.
- CA4: a mesma conta do Instagram só pode ser dona de uma empresa (pode ter várias unidades).
- Funções: `instagram.authUrl` (com `purpose = kyb`), HTTP `GET /oauth/instagram/callback`, `kyb.confirmInstagram`.
- CA5: **[Dec]** a verificação é só pelo Instagram. Conta pessoal recebe a mesma mensagem de US-4.1 CA6 (mudar para profissional).
- CA6: **[Dec]** os caminhos que o site cita hoje (Perfil de Empresa do Google, e-mail do domínio, documento) saem. O texto de `/para-restaurantes` muda (ver frontend 4.5).
- CA7: **[Proj]** estabelecimento sem Instagram não reivindica pelo produto: deixa contato e a equipe trata caso a caso.

**US-13.4 Checar o CNPJ e o endereço** [Proj]
Como equipe, quero conferir os dados da empresa, para evitar fraude.
- CA1: consulta o CNPJ num serviço público (ex. BrasilAPI): situação ativa, razão social, CNAE e endereço.
- CA2: o endereço do CNPJ é geocodificado e comparado com o pin do lugar. Mais de 500 m vira alerta, não bloqueio (sede pode ser diferente da unidade).
- CA3: CNAE fora de alimentação, hospedagem ou lazer vira alerta.
- Funções: `kyb.checkCnpj`, `geo.geocode`.

**US-13.5 Revisão e decisão** [Obs]
Como equipe, quero aprovar cada pedido antes de liberar o painel, para garantir a confiança.
- CA1: **[Obs]** "A equipe confere cada pedido antes de liberar o painel."
- CA2: o caso mostra o resultado de cada passo e os alertas. Decisões: aprovar, recusar com motivo, pedir mais informação.
- CA3: aprovar muda a empresa para `verified`, o lugar para `verified`, cria `businessPlaces` e manda e-mail.
- CA4: caso com Instagram confirmado, CNPJ ativo e sem alertas pode ser aprovado sozinho. [Proj] Desligado no começo (`settings.kybAutoApprove = false`).
- Funções: `admin.kyb.list`, `admin.kyb.decide`.

**US-13.6 Disputa e perda de posse** [Proj]
Como equipe, quero resolver quando duas empresas reivindicam o mesmo lugar, para manter um dono só.
- CA1: o lugar fica com quem provou o @. A disputa abre caso para a equipe.
- CA2: se a conexão do Instagram do dono for revogada, a empresa continua verificada, mas o painel avisa para reconectar em 30 dias.
- Funções: `admin.kyb.resolveDispute`.

**US-13.7 Equipe e unidades** [Obs] [Proj]
Como dono, quero convidar pessoas e juntar unidades, para gerir a rede.
- CA1: papéis: dono, gerente (edita perfil e promoções), leitura. [Proj] papéis.
- CA2: cada unidade nova reivindicada pela mesma empresa reaproveita o KYB da empresa e só prova o @ da unidade, se ela tiver um @ próprio.
- CA3: **[Obs]** "Rede com várias unidades? ... Em definição." [A definir] Ver Q18.
- Funções: `businesses.invite`, `businesses.removeMember`, `kyb.addUnit`.

### E14. Perfil e promoções do estabelecimento

**US-14.1 Ver quem me indicou** [Obs]
Como estabelecimento verificado, quero ver quais creators indicaram o meu lugar e quando, para conhecer quem fala de mim.
- CA1: **[Obs]** painel com "criadores indicaram", "indicações", "com publi declarada" e a lista "Indicações recebidas" com creator e data.
- CA2: mostra só indicações aprovadas e públicas. Não mostra sugestões que o creator ainda não aprovou.
- Funções: `businessPanel.recommendations`.

**US-14.2 Editar o perfil do lugar** [Dec]
Como estabelecimento verificado, quero editar o perfil como quiser, para mostrar meu lugar do jeito certo.
- CA1: campos: nome de exibição, descrição (até 600), categoria, endereço e pin, horário (por dia, com exceções e feriados), telefone, WhatsApp, site, cardápio, reserva, faixa de preço, comodidades, fotos (até 12), capa.
- CA2: mudar endereço ou pin mais de 300 m vai para revisão da equipe. [Proj] para evitar abuso.
- CA3: toda edição fica em `placeEdits` com quem, quando, antes e depois.
- CA4: a edição atualiza os snapshots dos mapas que têm o lugar (fila de rebuild).
- CA5: o estabelecimento não edita nem esconde relatos de creators (US-10.6).
- Funções: `placeProfile.update`, `placeProfile.setHours`, `placeProfile.setPhotos`.

**US-14.3 Criar promoção ou desconto** [Dec] [Obs]
Como estabelecimento verificado, quero criar promoções e descontos, para atrair quem vê os mapas.
- CA1: tipos: desconto (%), valor fixo, item cortesia, combo, evento.
- CA2: campos: título (até 60), descrição (até 280), regras, código opcional, foto opcional, unidades, começo e fim, dias e horas da semana (ex. "às quintas" [Obs]), limite opcional de usos.
- CA3: **[Obs]** a "bandeira da semana" aparece no lugar nos mapas dos creators que indicaram, sempre como oferta do restaurante, separada da indicação, sem mudar ordem nem posição.
- CA4: promoção nova passa por moderação simples (palavras proibidas, Claude classifica conteúdo enganoso). Aprovada, fica `scheduled` ou `active`.
- Funções: `promotions.create`, `promotions.update`, `promotions.submit`.

**US-14.4 Agenda da promoção** [Proj]
Como estabelecimento, quero que a promoção entre e saia sozinha, para não esquecer.
- CA1: `startsAt` e `endsAt` no fuso do lugar. O sistema agenda a ativação e o fim (`scheduler.runAt`).
- CA2: cron a cada 15 minutos corrige promoções que deveriam ter mudado de estado.
- CA3: promoção recorrente (dias da semana e horas) aparece só na janela, no fuso do lugar.
- CA4: pausar e retomar a qualquer momento.
- Funções: `promotions.activate`, `promotions.end`, `promotions.pause`, cron `promotions-reconcile`.

**US-14.5 Creator decide se mostra ofertas** [Proj] [A definir]
Como creator, quero escolher se ofertas de restaurantes aparecem no meu mapa, para manter meu mapa do meu jeito.
- CA1: chave "Mostrar ofertas dos lugares" no mapa. [A definir] padrão ligado ou desligado. Ver Q19.
- CA2: creator pode esconder a oferta de um lugar específico.
- Funções: `creators.setShowOffers`, `creatorPlaces.hideOffer`.

**US-14.6 Resultado das promoções** [Obs] [Proj]
Como estabelecimento, quero ver quantas pessoas viram e tocaram na oferta, para saber se vale.
- CA1: contagens de `offer_view` e `offer_click` por promoção e por dia, do D1.
- CA2: só números agregados, com amostra mínima de 10. **[Obs]** "Nunca uma lista de pessoas nem a jornada de alguém."
- Funções: Worker `GET /insights/business/:businessId/promotions`.

**US-14.7 Contagens do lugar** [Obs]
Como estabelecimento, quero ver aberturas do meu lugar e pedidos de rota, para medir o efeito das indicações.
- CA1: **[Obs]** "Contagens agregadas de aberturas do seu lugar e pedidos de rota ... só quando o criador autoriza." Está "em desenvolvimento" no site.
- CA2: soma só os mapas de creators com US-12.5 ligado.
- Funções: Worker `GET /insights/business/:businessId/places`.

### E15. Planos, cobrança e cotas

**US-15.1 Ver e assinar um plano de creator** [Obs] [Dec]
Como creator aprovado, quero assinar Criador ou Pro, para ter o mapa completo.
- CA1: planos da tabela 3.2. Mensal ou anual ("2 meses grátis" [Obs]).
- CA2: Stripe Checkout em modo assinatura, com `trial_period_days` calculado pela regra dos 30 dias (US-3.4).
- CA3: o webhook `checkout.session.completed` e `customer.subscription.*` atualizam `subscriptions`. O cliente nunca define o plano sozinho.
- Funções: `billing.checkout`, HTTP `POST /webhooks/stripe`.

**US-15.2 Trocar, cancelar e portal** [Proj] [Trad]
Como assinante, quero trocar de plano, mudar o cartão e cancelar, para controlar a cobrança.
- CA1: Stripe Billing Portal para cartão, faturas e cancelamento.
- CA2: cancelar mantém o plano até o fim do período. Depois volta ao Grátis.
- CA3: ao voltar ao Grátis com mais de 20 lugares, os 20 mais recentes continuam visíveis e o resto fica oculto, não apagado. [Proj]
- Funções: `billing.portal`, `billing.changePlan`.

**US-15.3 Cotas do plano** [Proj]
Como sistema, quero limitar o que cada plano usa, para o custo da Apify e do Claude caber no preço.
- CA1: cotas da tabela 3.1, contadas em `usageCounters` por mês.
- CA2: estourar a cota devolve o erro `quota_exceeded` com o que acabou e quando renova.
- Funções: `usage.check`, `usage.increment`.

**US-15.4 Pagamento por Pix** [A definir]
Como assinante brasileiro, quero pagar por Pix, para não usar cartão.
- CA1: [A definir] se Pix entra e como (Stripe aceita Pix no Brasil, mas com limites para assinatura). Ver Q20.

**US-15.5 Plano do estabelecimento** [Obs] [A definir]
Como estabelecimento, quero saber o que é grátis e o que é pago, para decidir.
- CA1: **[Obs]** reivindicar, ver indicações e corrigir dados é grátis.
- CA2: **[Obs]** painel completo com métricas está "em desenvolvimento" e sem preço.
- CA3: [A definir] se promoções serão pagas, por quanto, e se há cobrança por oferta ou por mês. Ver Q21.
- Funções: `billing.checkout` (com `ownerType = business`), quando decidido.

**US-15.6 Plano Agência** [Obs] [A definir]
Como agência, quero gerir vários creators, para cuidar dos meus clientes.
- CA1: **[Obs]** "R$ 19 por mapa por mês, mínimo de 10 mapas, sob consulta."
- CA2: nesta versão, só cadastro manual pela equipe. [Proj] Ver Q22.

### E16. Moderação, administração, avisos e privacidade

**US-16.1 Fila de creators e de KYB** [Obs]
Como equipe, quero filas de aprovação, para decidir rápido.
- CA1: filas: creators (US-3.3), KYB (US-13.5), disputas (US-13.6).
- CA2: cada decisão grava `auditLog` com quem decidiu e o motivo.
- Funções: `admin.creators.*`, `admin.kyb.*`.

**US-16.2 Fila de lugares** [Proj]
Como equipe, quero revisar lugares ambíguos, duplicados e de baixa confiança, para a base ficar limpa.
- CA1: itens: possíveis duplicados, geocodificação duvidosa, @ com votos de "não é lugar", pedidos de correção sem dono.
- CA2: ações: juntar, separar, mudar pin, marcar fechado, marcar "não é lugar".
- Funções: `admin.places.queue`, `admin.places.merge`, `admin.places.update`.

**US-16.3 Denúncias e moderação de conteúdo** [Proj]
Como estabelecimento, creator ou visitante, quero denunciar relato, promoção ou imagem, para tirar o que é abusivo.
- CA1: denúncia com motivo. Três denúncias diferentes escondem o item até a revisão. [Proj]
- CA2: relatos e promoções passam por filtro automático antes de publicar.
- Funções: `reports.create`, `admin.moderation.decide`.

**US-16.4 E-mails e avisos** [Dec]
Como pessoa, quero ser avisada do que importa, para não precisar abrir o painel.
- CA1: e-mails: link de acesso, aprovação de creator, importação terminada, novas sugestões (resumo diário, no máximo um por dia), reconectar Instagram, KYB aprovado ou recusado, lugar indicado por um creator novo (para estabelecimento verificado), promoção começou e terminou, cobrança.
- CA2: envio pelo Cloudflare Email Service. Resend como reserva se o envio falhar ou se o Cloudflare não estiver disponível na conta. [Dec] [Proj ordem]
- CA3: cada e-mail que não é de acesso ou cobrança tem descadastro.
- Funções: `email.send`, `notifications.send`, `notifications.list`, `notifications.markRead`.

**US-16.5 Privacidade e consentimentos** [Obs] [Dec]
Como pessoa, quero ver e mudar meus consentimentos, para cumprir a LGPD.
- CA1: consentimentos separados e revogáveis: medição de campanhas, mapa geral, dados agregados para lugares [Obs].
- CA2: PostHog configurado sem cookies e sem IP. O proxy do Worker não repassa o IP.
- CA3: **[Obs]** o texto jurídico dos termos ainda é rascunho. [A definir] revisão jurídica. Ver Q23.
- Funções: `consents.list`, `consents.set`.

**US-16.6 Personificar e suporte** [Trad] [Proj]
Como equipe, quero ver o painel como uma pessoa, para ajudar no suporte.
- CA1: só administradores. Cada sessão personificada grava `auditLog` e mostra aviso na tela.
- Funções: `admin.impersonate` (plugin admin do Better Auth).

## 3. Regras de negócio

### 3.1 Créditos e cotas

O modelo cobrava créditos por post gerado. **[Proj]** O JoyMap não gera conteúdo para o creator, então não há créditos visíveis para o usuário nesta versão. O que existe é **cota de processamento** por plano, para o custo da Apify, do Claude e da geocodificação caber no preço. [A definir] se vocês querem créditos visíveis (ex. pacote de importações extras). Ver Q24.

| Cota (por creator) | Grátis | Criador | Pro | Origem |
| --- | --- | --- | --- | --- |
| Lugares publicados no mapa | até 20 | sem limite | sem limite | [Obs] |
| Primeira leitura (experiência "uau") | 30 posts mais recentes | 30 posts mais recentes, na frente | 30 posts mais recentes, na frente | [Dec] de 10 a 30 posts |
| Importação inicial (histórico) | não, só a primeira leitura | histórico completo, até 3.000 posts, depois da primeira leitura | histórico completo, até 5.000 posts | [Proj] números |
| Atualização automática | não, manual | a cada 6 horas | a cada 6 horas | [Obs] manual no Grátis; [Proj] intervalo |
| "Buscar posts novos" na hora | 2 por mês | 3 por dia | 10 por dia | [Proj] |
| Colar link de post | 20 por mês | 100 por mês | 300 por mês | [Proj] |
| Rascunho de relato com IA | 10 por mês | 100 por mês | 300 por mês | [Proj] |
| Ideias de conteúdo (buscas sem resultado) | não | semanal | semanal | [Obs] painel do Criador |
| Histórico do painel | visitas totais, 30 dias | 90 dias | 365 dias | [Obs] "histórico maior" no Pro; [Proj] dias |

| Cota (por estabelecimento) | Valor | Origem |
| --- | --- | --- |
| Promoções ativas ao mesmo tempo, por unidade | 3 | [Proj] |
| Fotos no perfil | 12 | [Proj] |
| Buscas na reivindicação | 30 por minuto | [Proj] |

Regras:

- **[Dec]** Primeira leitura: lê os 30 posts mais recentes (mínimo útil de 10) e entrega as sugestões em poucos minutos, antes do histórico. Se o perfil tiver menos de 10 posts, lê todos e a tela explica que dá para incluir lugares à mão. **[Proj]** Meta de tempo: sugestões na tela em até 3 minutos.
- **[Proj]** As cotas ficam em `usageCounters` com a chave `(ownerId, key, period)`. O período é o mês do fuso `America/Sao_Paulo` ou o dia, conforme a cota. Não precisa zerar: a chave do período novo começa em 0.
- **[Proj]** A checagem e o incremento acontecem na mesma mutation que agenda o job. Se o job falhar por erro nosso ou da Apify, a mutation de falha devolve a unidade (`delta = -1`).
- **[Proj]** O custo real de cada execução da Apify (`usageTotalUsd`) é guardado em `importRuns.costUsd` para acompanhar margem por plano.

### 3.2 Planos e preços

| Plano | Para quem | Mensal | Anual | Taxa em roteiro vendido | Origem |
| --- | --- | --- | --- | --- | --- |
| Grátis | engajar o público, sem vender nada | R$ 0 | | | [Obs] |
| Criador | mapa completo, sempre em dia | R$ 39,90 | R$ 399 | 8% | [Obs] |
| Pro | vender roteiros e ter marca própria | R$ 79 | R$ 790 | 5% | [Obs] |
| Agência | quem administra vários creators | R$ 19 por mapa, mínimo de 10 | sob consulta | | [Obs] |
| Estabelecimento | reivindicar, ver indicações, corrigir dados | R$ 0 | | | [Obs] |
| Estabelecimento, painel completo e promoções | | [A definir] | [A definir] | | [Obs] "em desenvolvimento"; Q21 |

O que cada plano de creator libera **[Obs]** (tabela comparativa do site):

| Recurso | Grátis | Criador | Pro |
| --- | --- | --- | --- |
| Lugares | até 20, posts recentes | sem limite, todo o histórico | sem limite, todo o histórico |
| Atualização do mapa | manual | automática | automática |
| Estúdio de estilo | não, tema padrão | completo | completo |
| Painel de audiência | visitas totais | buscas, buscas sem resultado, lugares abertos, cliques em rota | tudo do Criador, histórico maior |
| Banner do restaurante na ficha do lugar | liberado | liberado | liberado |
| Sem a marca JoyMap | não | não | sim |
| Domínio personalizado | não | não | sim |
| Roteiros | não | sim, 8% por venda | sim, 5% por venda |
| Produtos nos roteiros | não | sim | sim |
| Roteiros patrocinados | não | não | sim |
| Exportar dados (JSON e CSV) | sim | sim | sim |

Regras:

- **[Obs]** 30 dias grátis para creators aprovados, contados depois da aprovação e do lançamento da cobrança. **[Proj]** `trialStartsAt = max(approvedAt, billingLaunchAt)`; `billingLaunchAt` fica em `settings`.
- **[Obs]** "Valores previstos, ainda em validação ... nenhuma cobrança está ativa." **[Proj]** Os preços ficam em `plans` com `stripePriceId`, para mudar sem deploy.
- **[Proj]** O plano vale para o perfil de creator, não para a pessoa. Uma pessoa pode ser creator Pro e dona de estabelecimento grátis.
- [A definir] "Banner do restaurante na ficha do lugar ... liberado" em todos os planos: confirmar que isso é a promoção do estabelecimento (US-14.3) aparecendo no mapa do creator. Ver Q19.

### 3.3 Fuso e horários

- **[Proj]** Todo instante é guardado em UTC, em milissegundos (padrão do Convex).
- **[Proj]** Cada lugar tem `timezone` (IANA) tirado da coordenada. Horário de funcionamento e janelas de promoção são guardados em hora local do lugar (`"18:00"`) mais o fuso. "Aberto agora" e "promoção ativa agora" são calculados no fuso do lugar, nunca no do visitante.
- **[Proj]** Cada creator e cada empresa têm `timezone` (padrão `America/Sao_Paulo`), usado para resumos por e-mail (9h local) e para o corte do dia no painel.
- **[Proj]** O D1 guarda eventos por hora em UTC (`hour_utc`). O painel converte para o fuso de quem vê, então "ontem" é o ontem da pessoa.
- **[Proj]** Crons do Convex e do Cloudflare são configurados em UTC. Horários locais aparecem no texto da tarefa (ex. "06:00 UTC = 03:00 em São Paulo").
- **[Obs]** O mapa mostra "Abertos agora" e "ABERTO AGORA" no pin. Sem horário conhecido, o lugar não aparece nesse filtro.

### 3.4 Publicação (o que vai ao ar e quando)

| Item | Aparece publicamente quando | Origem |
| --- | --- | --- |
| Mapa do creator | creator aprovado, perfil não suspenso, pelo menos 1 lugar aprovado, conta sem pedido de exclusão | [Proj] |
| Lugar no mapa do creator | `creatorPlaces.status = approved`, lugar com coordenada, lugar não `closed` nem `merged`, dentro do limite do plano | [Dec] [Obs limite] |
| Perfil público do lugar | pelo menos 1 creator aprovou o lugar | [Proj] |
| Relato de visita | publicado pelo creator, com "Mostrar no perfil do lugar" ligado, não escondido pela moderação | [Dec] |
| Creator na lista "quem indicou" do lugar | lugar aprovado no mapa do creator | [Dec] |
| Promoção | empresa verificada, promoção aprovada na moderação, dentro da janela no fuso do lugar, creator não escondeu ofertas | [Dec] [Obs] [Proj] |
| Selo "verificado" | KYB aprovado | [Obs] |
| Selo "publi" | indicação marcada como convite ou parceria paga | [Obs] |

- **[Proj]** O mapa público é servido por snapshot. Uma mudança leva até 20 segundos para entrar no snapshot e até 5 minutos para sair do cache de borda antigo (o purge normalmente torna isso imediato).
- **[Proj]** Promoções não entram no snapshot do mapa. Elas ficam num snapshot por lugar (`offers:<placeId>`), lido pelo mapa à parte. Assim, uma promoção que começa não obriga a refazer os mapas de todos os creators que indicaram o lugar.

### 3.5 Regras de confiança [Obs]

Copiadas do site como requisito:

- Reivindicar o lugar não dá poder sobre o que os creators publicam. Dá o direito de corrigir os dados do lugar.
- O estabelecimento vê contagens agregadas. Nunca uma lista de pessoas nem a jornada de alguém.
- Dados de visitas só chegam ao estabelecimento se o creator decidir compartilhar, numa escolha separada e revogável.
- Indicações pagas aparecem sempre com a marca de publi.
- Ofertas e eventos aparecem sempre identificados como do estabelecimento, separados da indicação, e não mudam ordem nem posição no mapa.
- O JoyMap não lê mensagens, lista de seguidores nem comentários.

### 3.6 Quem pode fazer o quê [Proj]

| Ação | Visitante | Creator (dono) | Membro de empresa | Dono de empresa | Equipe JoyMap |
| --- | --- | --- | --- | --- | --- |
| Ver mapa e perfil de lugar | sim | sim | sim | sim | sim |
| Aprovar lugar no mapa | | sim | | | não (só oculta por moderação) |
| Escrever relato | | sim | | | não |
| Editar perfil do lugar | | pede correção | gerente | sim | sim |
| Criar promoção | | | gerente | sim | modera |
| Convidar membro da empresa | | | | sim | sim |
| Ver contagens do lugar | | | leitura | sim | sim |
| Aprovar creator, KYB, juntar lugares | | | | | sim |

[Trad] No modelo isso era RLS. Aqui cada função começa com um helper (`requireCreator`, `requireBusinessRole(businessId, 'manager')`, `requireAdmin`) que lança `forbidden`.

### 3.7 Exclusão e retenção [Proj]

- Conta: 7 dias de arrependimento, depois exclusão (US-2.6).
- Posts importados: guardamos legenda, data, permalink, sinais e miniatura. Não guardamos mídia original em alta. Se o creator desconectar e pedir exclusão de dados, os posts são apagados em até 24 horas.
- Perfis de terceiros raspados (`igProfileCache`): guardados no máximo 30 dias. Só campos comerciais (nome, bio, categoria, site, telefone e endereço comerciais).
- Eventos do mapa (D1): por hora por 90 dias, depois por dia por até 400 dias. Sem IP, sem identificador.
- Documentos do KYB: guardados enquanto a empresa existir e por 5 anos depois, para auditoria. [A definir] prazo jurídico. Ver Q23.

## 4. Catálogos

### 4.1 Enumerações

| Nome | Valores | Origem |
| --- | --- | --- |
| `profile_kind` | creator, business, explorer | [Obs] explorer existe no site, fora desta versão |
| `creator_status` | draft, pending_review, approved, rejected, suspended | [Proj] |
| `connection_status` | active, needs_reconnect, revoked | [Trad] |
| `import_kind` | preview, first_look, initial, incremental, single_post, reprocess | [Proj] |
| `import_status` | queued, running, fetching, processing, done, failed | [Proj] |
| `post_source` | apify, ig_api | [Proj] |
| `signal_kind` | coauthor, tagged_user, caption_handle, caption_name, location_tag, manual | [Dec] |
| `resolution_status` | pending, resolving, resolved, ambiguous, no_location, not_a_place, failed | [Proj] |
| `creator_place_status` | suggested, approved, rejected, hidden, removed | [Dec] [Obs] |
| `reject_reason` | not_a_place, dont_recommend, wrong_place, other | [Proj] |
| `sponsorship` | organic, invited, paid | [Obs] publi |
| `recommendation_level` | love, recommend, specific_occasion | [Proj] (Q8) |
| `visit_status` | draft, published, hidden_by_moderation | [Proj] |
| `place_status` | unverified, verified, closed, merged | [Proj] |
| `geo_source` | business, apple, osm, ig_location, creator_manual, admin | [Proj] |
| `place_category` | restaurant, cafe, sweets, burger, pizza, bar, bakery, other | [Obs] nomes no site |
| `business_status` | draft, pending_instagram, pending_review, verified, rejected, suspended | [Proj] |
| `business_role` | owner, manager, viewer | [Proj] |
| `kyb_step_status` | todo, passed, failed, warning, skipped | [Proj] |
| `promotion_type` | percent_off, amount_off, freebie, combo, event | [Proj] |
| `promotion_status` | draft, in_review, scheduled, active, paused, ended, rejected | [Proj] |
| `plan_key` | free, creator, pro, agency, business_free, business_paid | [Obs] [A definir business_paid] |
| `billing_period` | monthly, annual | [Obs] |
| `subscription_status` | trialing, active, past_due, canceled, incomplete | Stripe |
| `consent_kind` | ads_measurement, network_map, aggregates_for_places, indexable_map | [Obs] [Dec] |
| `map_event` | map_view, place_open, route_click, search, filter, offer_view, offer_click, share | [Obs] [Proj] |

### 4.2 Pesos dos sinais [Proj]

| Sinal | Peso base | Observação |
| --- | --- | --- |
| `coauthor` (colab) | 0,50 | colab quase sempre é com o próprio lugar ou uma marca |
| `tagged_user` | 0,35 | pessoas marcadas incluem amigos, por isso menor |
| `caption_handle` | 0,30 | |
| `location_tag` | 0,25 | forte para geografia, fraco para identidade |
| `caption_name` | 0,20 × confiança do Claude | |
| `manual` | 1,00 | o creator escolheu |

Os pesos ficam em `settings.signalWeights` para ajustar sem deploy.

## 5. Pipelines

### 5.1 Importação (Apify) [Dec] [Trad]

```
gatilho: aprovação do creator | cron creator-sync | botão "Buscar posts novos" | colar link
  │
  ├─ mutation ingest.startImport
  │    checa cota (3.1), cria importRuns(status=queued), agenda action pelo ingestPool
  │
  ├─ action ingest.runApify
  │    POST api.apify.com/v2/acts/<ator>/runs com input do plano e webhook
  │    grava apifyRunId, status=running
  │
  ├─ HTTP action POST /webhooks/apify?run=<importRunId>&sig=<hmac>
  │    eventos ACTOR.RUN.SUCCEEDED | FAILED | TIMED_OUT | ABORTED
  │    sucesso → agenda ingest.fetchDataset; falha → Action Retrier (3 tentativas) → failed
  │
  ├─ action ingest.fetchDataset
  │    GET /v2/datasets/<id>/items em páginas de 100
  │    cada página → mutation ingest.upsertPosts (idempotente por network+externalId)
  │    baixa a miniatura e guarda no storage (só a capa, 640 px)
  │
  └─ para cada post novo → extractPool: extract.processPost
```

[Trad] No modelo isso era fila `pgmq` + Edge Function. Aqui é scheduler + Workpool do Convex. A Workpool limita a 5 execuções da Apify em paralelo por conta e repete com espera crescente.

### 5.2 Extração [Dec] [Proj]

```
extract.processPost(postId)
  1. sinais determinísticos: coautores, pessoas marcadas, @ na legenda, localização
  2. filtro barato: a legenda tem indício de lugar?  → se sim, extract.llmCaption (Claude)
  3. junta sinais iguais (mesmo @ ou mesmo nome normalizado)
  4. grava mentions (um por sinal) com status pending
  5. agenda resolve.mention para cada sinal pelo geoPool
  6. post.extractionStatus = done, extractionVersion = atual
```

### 5.3 Resolução [Dec] [Proj]

```
resolve.mention(mentionId)
  se tem @:
    places.igHandle == @ ?            → candidato direto (1 unidade) ou unidades (rede)
    senão handleVerdicts == not_a_place → not_a_place
    senão ingest.scrapeProfile(@) (cache 30 dias) → resolve.classifyHandle
       não é lugar → not_a_place
       é lugar → endereço da bio/campos comerciais → geo.geocode
  se só nome:
    geo.searchPlaces(nome, categoria, região) → candidatos (base própria + Overture no D1)
    nota baixa → geo.searchFoursquare(nome, região)
  se só localização:
    candidato pela coordenada e nome do local marcado

nota do candidato = 0,5 × similaridade do nome + 0,3 × proximidade + 0,2 × categoria compatível
confiança final = min(1, soma dos pesos dos sinais do mesmo lugar no post + 0,2 se o candidato fica a até 300 m da localização marcada + 0,15 se o perfil é comercial de comida)

confiança ≥ 0,85 e um candidato  → resolved
0,60 a 0,85 ou 2+ candidatos     → ambiguous (o creator escolhe)
sem coordenada                    → no_location (o creator marca no mapa)
< 0,60                            → fica em suggested com aviso "pouca certeza"

resolved/ambiguous → upsert creatorPlaces(creatorId, placeId) status=suggested
                      (se já existe approved, só anexa o post e o sinal)
```

### 5.4 Snapshot do mapa [Proj]

```
mutation que muda o mapa → maps.requestRebuild(creatorId)
   se já há rebuild agendado nos próximos 20 s, não agenda outro
action maps.rebuild(creatorId)
   lê creator, estilo, creatorPlaces aprovados + places + último relato publicado
   monta JSON v1 (seção 8.4) e grava KV map:<slug>
   grava KV meta:<slug> (título, descrição, imagem og)
   purge da URL /m/<slug>.json e /@<slug> no cache do Cloudflare
```

### 5.5 KYB [Dec] [Proj]

```
kyb.start(placeId) → businesses(draft) + kybCases(steps todos todo)
passo instagram: OAuth → username == place.igHandle ? passed : failed
passo empresa:   kyb.checkCnpj → passed | warning | failed
passo endereço:  distância CNPJ × pin → passed | warning
passo revisão:   equipe decide (ou auto, se settings.kybAutoApprove e nenhum warning)
aprovado → business.verified, place.verified, businessPlaces, e-mail, rebuild de offers:<placeId>
```

### 5.6 Promoções [Proj]

```
promotions.submit → moderação (regras + Claude) → scheduled | rejected
scheduled → scheduler.runAt(startsAt) promotions.activate → active
active → scheduler.runAt(endsAt) promotions.end → ended
cron promotions-reconcile (15 min) corrige quem perdeu o agendamento
cada mudança → offers.rebuild(placeId) → KV offers:<placeId>
recorrência (dias e horas): o snapshot guarda a regra; o mapa decide "agora" no fuso do lugar
```

## 6. Serviços e funções

[Dec] Toda função do produto é do Convex. Tipos: **Q** query (leitura reativa), **M** mutation (escrita transacional), **A** action (chama serviços externos), **H** HTTP action (webhooks e OAuth), **I** interna (só o servidor chama). Rotas públicas de leitura e eventos são do Worker do Cloudflare (**W**).

[Trad] No modelo cada grupo era uma rota `/api` do Next.js ou uma Edge Function do Supabase.

### 6.1 Conta e autenticação

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `auth.*` (Better Auth) | H | | | rotas do Better Auth montadas em `convex/http.ts`: link mágico, Google, sessão, saída |
| `auth.sendMagicLink` | H | email, callbackURL | ok | rate limit 3/10 min por e-mail (Convex Rate Limiter) e por IP (Worker) |
| `me.get` | Q | | user, perfis (creator, empresas), perfil ativo, consentimentos | |
| `me.update` | M | name, avatarFileId, locale, timezone | ok | |
| `me.setActiveProfile` | M | kind, id | ok | precisa ser dono ou membro |
| `me.requestDeletion`, `me.cancelDeletion` | M | | ok | 3.7 |
| `auth.listSessions`, `auth.revokeSessions` | H | | | Better Auth |
| `consents.list`, `consents.set` | Q, M | kind, granted | ok | |
| `exports.request`, `exports.get` | M, Q | | link | action gera o arquivo |
| `files.generateUploadUrl` | M | purpose | url | checa tipo e cota antes |

### 6.2 Lista de espera

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `waitlist.join` | M | handle, email, utm, turnstileToken | ok, alreadyQueued | Turnstile checado no Worker antes |
| `waitlist.preview` | Q | handle | status, placesFound, sampleNames[] | só contagens |
| `waitlist.joinBusiness` | M | placeId?, name, city, igHandle?, contact | ok | |
| `analytics.track` | I | event, props | | PostHog pelo servidor, sem IP |

### 6.3 Creator

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `creators.createDraft` | M | | creatorId | um por pessoa |
| `creators.submitApplication` | M | handle, displayName, city, niches[] | ok | @ único; agenda `creators.autoReview` |
| `creators.autoReview` | A | creatorId | score | scraping do perfil + 30 posts |
| `creators.getMine` | Q | | creator, plano, cotas, conexão, último import | |
| `creators.setSlug` | M | slug | ok | único; redireciona o antigo |
| `creators.updateStyle` | M | style | ok | só Criador e Pro |
| `creators.setCustomDomain` | M | host | instruções de CNAME | só Pro |
| `domains.verify` | A | creatorId | status | API Cloudflare for SaaS |
| `creators.setAutoApprove`, `setNetworkMap`, `setIndexable`, `setShareAggregates`, `setShowOffers` | M | bool | ok | |

### 6.4 Instagram

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `instagram.authUrl` | M | purpose (`creator` ou `kyb`), refId | authUrl | `state` assinado, vale 10 min |
| `GET /oauth/instagram/callback` | H | code, state | redireciona para a SPA | troca código, token longo, `/me`, grava conexão |
| `instagram.refreshToken` | I/A | connectionId | | |
| `instagram.fetchMedia` | A | connectionId, since | posts | API oficial |
| `instagram.disconnect` | M | | ok | apaga token |
| `POST /webhooks/meta/deauthorize` | H | signed_request | | valida assinatura da Meta |
| `POST /webhooks/meta/data-deletion` | H | signed_request | url de status e código | exigido pela Meta |

### 6.5 Importação e extração

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `ingest.startImport` | M | kind | importRunId | cota; uma importação por vez por creator |
| `ingest.startIncremental` | M | | importRunId | cota |
| `ingest.importPostUrl` | M | url | importRunId | o post precisa ser do creator |
| `ingest.runApify` | I/A | importRunId | | |
| `POST /webhooks/apify` | H | payload da Apify | 200 | HMAC no query + segredo no cabeçalho |
| `ingest.fetchDataset` | I/A | importRunId | | páginas de 100 |
| `ingest.upsertPosts` | I/M | posts[] | | idempotente |
| `ingest.scrapeProfile` | I/A | handle | perfil | cache 30 dias |
| `ingest.listRuns` | Q | | runs[] | |
| `ingest.currentRun` | Q | | run com progresso | reativo |
| `extract.processPost` | I/A | postId | | 5.2 |
| `extract.llmCaption` | I/A | postId | candidatos | Claude, saída estruturada |
| `extract.autoApprove` | I/M | creatorPlaceId | | US-9.6 |
| `admin.extract.reprocess` | M | creatorId?, version | | admin |

### 6.6 Resolução e geografia

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `resolve.mention` | I/A | mentionId | | 5.3 |
| `resolve.byHandle`, `resolve.byName` | I/A | | candidatos | |
| `resolve.classifyHandle` | I/A | perfil | isPlace, category, confidence | regras + Claude |
| `geo.geocode` | I/A | endereço | lat, lng, endereço normalizado, confiança | LocationIQ; cache permanente em `geocodeCache` |
| `geo.reverseGeocode` | A | lat, lng | endereço | |
| `geo.searchPlaces` | I/A | q, categoria, região | candidatos | `places` do Convex + `places_ref` do D1 (Overture), pelo Worker |
| `geo.searchFoursquare` | I/A | q, região | candidatos | Foursquare Places API, só como reserva; resultado gravado com a fonte |
| `geo.hoursOsm` | I/A | lat, lng, nome | `opening_hours` | Overpass |
| `geo.timezoneFor` | I | lat, lng | IANA | biblioteca local de fusos [Proj] |
| `geo.autocomplete` | A | q, região | sugestões | LocationIQ Autocomplete; para o creator e o estabelecimento |

### 6.7 Lugares e mapa do creator

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `creatorPlaces.listSuggestions` | Q | tab, cursor | itens[] | reativo |
| `creatorPlaces.counts` | Q | | por aba | reativo |
| `creatorPlaces.listApproved` | Q | filtros | itens[] | |
| `creatorPlaces.get` | Q | id | lugar, posts, sinais, relatos | |
| `creatorPlaces.approve`, `approveMany` | M | id ou ids | ok | limite do plano; coordenada obrigatória |
| `creatorPlaces.reject` | M | id, reason | ok | `not_a_place` vota em `handleVerdicts` |
| `creatorPlaces.hide`, `unhide`, `remove` | M | id | ok | |
| `creatorPlaces.chooseCandidate` | M | id, placeId | ok | resolve ambíguo |
| `creatorPlaces.setManualLocation` | M | id, lat, lng | ok | US-7.7 |
| `creatorPlaces.update` | M | id, overrides (nome, categoria, emoji do pin) | ok | só no mapa do creator |
| `creatorPlaces.mergeEntries` | M | keepId, mergeId | ok | |
| `creatorPlaces.setPaid` | M | id, sponsorship | ok | |
| `creatorPlaces.addManual` | M | placeId ou candidato da busca | creatorPlaceId | origem `creator_manual` |
| `creatorPlaces.hideOffer` | M | id, bool | ok | |
| `places.searchForCreator` | A | q | base própria + Foursquare | |
| `maps.requestRebuild` | I/M | creatorId | | debounce 20 s |
| `maps.rebuild` | I/A | creatorId | | 5.4 |
| `maps.preview` | Q | | o mesmo JSON do snapshot, ao vivo | para o Estúdio de estilo |

### 6.8 Relatos e roteiros

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `visits.create`, `visits.update` | M | creatorPlaceId, campos | visitId | |
| `visits.draftFromPost` | A | creatorPlaceId, postId | rascunho | Claude; cota |
| `visits.publish`, `visits.unpublish` | M | visitId | ok | lugar aprovado; moderação automática |
| `visits.setVisibility` | M | visitId, showOnPlaceProfile | ok | |
| `visits.setPhotos` | M | visitId, fileIds[] | ok | até 5 |
| `visits.list` | Q | creatorPlaceId | visitas[] | |
| `insights.contentIdeas` | Q | creatorId | ideias da última semana | gravadas pelo cron `content-ideas` |
| `itineraries.*` | Q/M | | | US-11.8, venda [A definir] |

### 6.9 Base de lugares

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `places.create` | I/M | dados resolvidos | placeId | slug único |
| `places.enrich` | I/A | placeId | | não sobrescreve dados do dono |
| `places.enrichHours` | I/A | placeId | | OSM, Foursquare |
| `places.findDuplicates` | I/Q | placeId | candidatos | 5.3, US-7.5 |
| `places.searchPublic` | Q | q, city | lugares[] | busca textual; só com indicação |
| `places.publicProfile` | Q | slug | perfil | usado pelo rebuild de `place:<slug>` |
| `places.suggestEdit` | M | placeId, campo, valor, motivo | ok | |
| `places.reportClosed` | M | placeId | ok | 3 avisos |
| `places.rebuildSnapshot` | I/A | placeId | | KV `place:<slug>` |

### 6.10 Empresa, KYB, perfil e promoções

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `businesses.createDraft` | M | | businessId | |
| `kyb.start` | M | placeId | kybCaseId | um caso aberto por lugar |
| `kyb.updateCompany` | M | dados | ok | |
| `kyb.confirmInstagram` | I/M | caseId, igUserId, username | passo | chamada pelo callback |
| `kyb.checkCnpj` | A | caseId | passo | BrasilAPI ou similar |
| `kyb.get` | Q | caseId | caso com passos | reativo |
| `kyb.addUnit` | M | businessId, placeId | caseId | reaproveita a empresa |
| `businesses.getMine` | Q | | empresas, unidades, papel | |
| `businesses.invite`, `acceptInvite`, `removeMember` | M | | | só dono |
| `businessPanel.recommendations` | Q | placeId | creators, indicações, publi | só aprovadas |
| `placeProfile.update`, `setHours`, `setPhotos` | M | placeId, campos | ok | papel gerente; 300 m vai para revisão |
| `placeProfile.history` | Q | placeId | edições e pedidos de correção | `placeEdits`, `placeEditSuggestions` |
| `promotions.list` | Q | placeId? | promoções | reativo |
| `promotions.create`, `update`, `submit` | M | campos | promotionId | 3 ativas por unidade |
| `promotions.pause`, `resume`, `end` | M | id | ok | |
| `promotions.activate`, `promotions.end` | I/M | id | | agendadas |
| `promotions.moderate` | I/A | id | aprovado ou motivo | regras + Claude |
| `offers.rebuild` | I/A | placeId | | KV `offers:<placeId>` |

### 6.11 Cobrança e cotas

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `billing.getPlan` | Q | ownerType, ownerId | plano, status, trial, período, cotas | |
| `billing.checkout` | A | planKey, period | url do Checkout | cria cliente se faltar |
| `billing.portal` | A | | url do Portal | |
| `billing.changePlan` | A | planKey, period | ok | proration do Stripe |
| `POST /webhooks/stripe` | H | evento | 200 | assinatura verificada; idempotente por `event.id` |
| `usage.check`, `usage.increment` | I | ownerId, key | | 3.1 |

### 6.12 Avisos e e-mail

| Função | Tipo | Entrada | Saída | Regra |
| --- | --- | --- | --- | --- |
| `notifications.list`, `markRead` | Q, M | | | reativo |
| `notifications.send` | I/M | userId, kind, payload | | grava e agenda e-mail se for o caso |
| `email.send` | I/A | template, to, vars | | Cloudflare Email, reserva Resend |
| `email.unsubscribe` | H | token | | |

### 6.13 Administração

| Função | Tipo | Regra |
| --- | --- | --- |
| `admin.creators.list`, `decide` | Q, M | US-3.3 |
| `admin.kyb.list`, `decide`, `resolveDispute` | Q, M | US-13.5, 13.6 |
| `admin.places.queue`, `merge`, `update`, `setStatus` | Q, M | US-16.2 |
| `admin.moderation.list`, `decide` | Q, M | US-16.3 |
| `admin.assets.review` | M | SVG e ícones do Estúdio |
| `admin.settings.get`, `set` | Q, M | pesos, limites, `billingLaunchAt`, `kybAutoApprove` |
| `admin.impersonate` | H | plugin admin do Better Auth; grava auditoria |
| `reports.create` | M | denúncia, qualquer pessoa logada; visitante com Turnstile |

### 6.14 Worker do Cloudflare (rotas públicas)

| Rota | Método | Faz | Cache e limite |
| --- | --- | --- | --- |
| `/*` | GET | serve a SPA (static assets, fallback de SPA) e injeta meta e og em `/`, `/@:slug`, `/lugar/:slug` | cache de borda |
| `/m/:slug.json` | GET | snapshot do mapa do KV (`map:<slug>`); domínio próprio resolve o slug por `domain:<host>` | 5 min + SWR |
| `/p/:slug.json` | GET | perfil público do lugar (`place:<slug>`) | 5 min + SWR |
| `/o/:placeId.json` | GET | ofertas ativas do lugar (`offers:<placeId>`) | 60 s |
| `/e` | POST | eventos do mapa → Queue `map-events` | 60 por minuto por IP; corpo até 4 KB |
| `/geo` | GET | país, região, cidade e coordenada aproximada do `request.cf` | sem cache |
| `/insights/...` | GET | lê D1 para painéis; exige JWT do Better Auth (plugin JWT, JWKS) e checa o dono | 30 por minuto por pessoa |
| `/ph/*` | POST | proxy do PostHog sem repassar IP | |
| `/sitemap.xml` | GET | lista mapas e lugares indexáveis do KV | 1 hora |
| `/turnstile/verify` | POST | valida token do Turnstile e devolve um passe curto para `waitlist.join` | |

### 6.15 Formato de erro [Trad]

As funções do Convex lançam `ConvexError({ code, message })`. O Worker devolve `{ "error": { "code": string, "message": string } }`. O `code` é estável. Lista inicial [Proj]:

`unauthenticated`, `forbidden`, `not_found`, `invalid_input`, `rate_limited`, `quota_exceeded`, `plan_place_limit`, `plan_feature_locked`, `handle_taken`, `handle_mismatch`, `instagram_not_professional`, `instagram_needs_reconnect`, `import_in_progress`, `post_not_owned`, `place_needs_location`, `place_already_claimed`, `kyb_case_open`, `promotion_window_invalid`, `promotion_limit`, `moderation_rejected`, `stripe_error`.

## 7. Filas, tarefas agendadas e integrações externas

### 7.0 Filas e tarefas agendadas [Trad]

O modelo usava `pgmq` e `pg_cron` no Supabase. Aqui:

**Workpools do Convex (jobs do produto)**

| Pool | Paralelo | Quem coloca | O que roda |
| --- | --- | --- | --- |
| `ingestPool` | 5 | `ingest.startImport`, crons | `ingest.runApify`, `ingest.fetchDataset`, `ingest.scrapeProfile` |
| `extractPool` | 10 | `ingest.upsertPosts` | `extract.processPost`, `extract.llmCaption` |
| `geoPool` | 5 | `extract.processPost` | `resolve.mention`, `geo.*` (respeita os limites por segundo da LocationIQ e da Foursquare) |
| `snapshotPool` | 3 | `maps.requestRebuild`, `offers.rebuild` | `maps.rebuild`, `places.rebuildSnapshot`, `offers.rebuild` |
| `emailPool` | 5 | `notifications.send` | `email.send` |

Toda tarefa tem nova tentativa com espera crescente (3 vezes) e, se falhar de vez, grava o erro onde a tela mostra (ex. `importRuns.error`).

**Crons do Convex (`convex/crons.ts`)**

| Tarefa | Frequência (UTC) | Faz |
| --- | --- | --- |
| `creator-sync` | a cada 6 h | importação incremental dos creators pagos com conexão ativa, em lotes |
| `instagram-token-refresh` | diário 06:00 (03:00 SP) | renova tokens com menos de 10 dias |
| `stale-runs` | a cada 30 min | marca como `failed` importações paradas há mais de 2 h |
| `promotions-reconcile` | a cada 15 min | ativa e encerra promoções fora do estado certo |
| `suggestions-digest` | a cada hora | manda o resumo diário de sugestões às 9h no fuso de cada creator |
| `places-refresh` | semanal, segunda 07:00 | enriquece lugares com dados de mais de 60 dias |
| `content-ideas` | semanal, segunda 09:00 (06:00 SP) | agrupa buscas sem resultado e gera ideias para Criador e Pro |
| `account-deletion` | diário 05:00 | apaga contas com pedido de mais de 7 dias |
| `cache-cleanup` | diário 04:00 | apaga `igProfileCache` com mais de 30 dias (o `geocodeCache` é permanente, ver 7.4) |
| `snapshot-audit` | diário 08:00 | confere se cada mapa ativo tem snapshot no KV e refaz o que falta |

**Cloudflare Queues e Cron Triggers (borda)**

| Peça | Tipo | Faz |
| --- | --- | --- |
| `map-events` | Queue | o Worker coloca eventos; o consumidor junta em lotes de até 100 e soma em D1 (`INSERT ... ON CONFLICT DO UPDATE SET count = count + ?`) |
| `map-events-dlq` | Queue | lotes que falharam 3 vezes |
| `d1-rollup` | Cron Trigger, diário 03:30 | junta linhas por hora com mais de 90 dias em linhas por dia |
| `d1-retention` | Cron Trigger, diário 03:45 | apaga linhas por dia com mais de 400 dias |
| `overture-refresh` | Cron Trigger, mensal | baixa o recorte do Brasil da nova versão do Overture Places e atualiza `places_ref` (ver 7.4) [Proj] |

### 7.1 Apify [Dec]

- API `https://api.apify.com/v2`, token só no servidor (variável do Convex).
- Atores [Proj]: `apify/instagram-scraper` (posts do creator e post por link) e `apify/instagram-profile-scraper` (perfil do creator na análise e perfis citados). Confirmar os campos de saída na versão contratada.
- Campos usados dos posts: `id`, `shortCode`, `url`, `timestamp`, `caption`, `hashtags`, `mentions`, `taggedUsers`, `coauthorProducers`, `locationName`, `locationId`, `type`, `displayUrl`, `ownerUsername`, `isSponsored` ou rótulo de parceria (se existir).
- Campos usados dos perfis: `username`, `fullName`, `biography`, `externalUrl`, `businessCategoryName`, `isBusinessAccount`, `followersCount`, `postsCount`, `verified`, `profilePicUrl` e campos de endereço e contato comercial quando o ator trouxer.
- **[Obs]** promessa do site: não ler comentários nem seguidores. **[Proj]** Os inputs não pedem comentários (`resultsType = posts`, sem `addParentData` de comentários) e o perfil não pede lista de seguidores.
- Execução assíncrona com webhook (`ACTOR.RUN.SUCCEEDED`, `FAILED`, `TIMED_OUT`, `ABORTED`) para a HTTP action do Convex.
- [A definir] Plano da Apify, custo por 1.000 posts e limites. Ver Q26.
- [A definir] Risco jurídico do scraping frente aos termos da Meta. Ver Q23.

### 7.2 API do Instagram (login do Instagram) [Dec]

- Usada para duas coisas: provar a posse do @ (creator e estabelecimento) e, quando aprovada, ler mídia do creator.
- OAuth: `https://www.instagram.com/oauth/authorize`; troca do código em `https://api.instagram.com/oauth/access_token`; token longo em `https://graph.instagram.com/access_token?grant_type=ig_exchange_token`; renovação com `grant_type=ig_refresh_token`.
- Escopo: `instagram_business_basic`. Nenhum escopo de mensagens, comentários ou publicação. [Trad] O modelo também pedia `instagram_business_manage_insights`; aqui não há métrica do Instagram, então fica fora.
- Leitura: `GET /me?fields=user_id,username,account_type,profile_picture_url` e `GET /me/media?fields=id,caption,media_type,media_url,permalink,timestamp,thumbnail_url`.
- Limites conhecidos: só contas profissionais; o app precisa de revisão da Meta e acesso avançado para contas de terceiros. **[Obs]** o site diz que as integrações "dependem de aprovação das plataformas e não estão ativas".
- Callbacks obrigatórios da Meta: remoção de autorização e exclusão de dados (US-4.4).
- [Proj] alternativa para achar dados de um @ citado sem scraping: Business Discovery da API do Instagram com login do Facebook. Exige página do Facebook ligada. Fica como opção. Ver Q27.

### 7.3 Claude [Dec] [Proj papel]

- Texto: extração de lugares em legendas, classificação de perfis citados, rascunho de relato, agrupamento de buscas e ideias de conteúdo, moderação de promoções e relatos.
- Chave `ANTHROPIC_API_KEY` só no servidor. Modelo configurável em `settings`, com um modelo rápido para extração em volume e um mais capaz para ideias e moderação.
- Saída estruturada (JSON com esquema) em toda chamada de extração e classificação.
- Só texto vai para o modelo. Nenhuma imagem de pessoa, e-mail ou dado de conta.

### 7.4 Login com Google [Dec]

- Better Auth com OAuth client do Google Cloud. Sem login com Apple (resposta de 25/11).

### 7.5 Endereço e lugares sem Google: proposta [Proj]

**[Dec]** O Lucas pediu alternativas ao Google, porque o Google cobra caro e só deixa guardar resultados por 30 dias e mostrar em mapa do Google. O JoyMap precisa **guardar para sempre** a coordenada e os dados de cada lugar, e mostrar num mapa que não é do Google (MapLibre com OpenFreeMap). Isso elimina quem proíbe guardar ou exige o mapa da própria empresa.

Comparação (pesquisa de 25/11/2026; preços de lista, em dólar salvo indicação; conferir antes de contratar):

| Provedor | Faz | Custo | Guardar resultado | Mapa obrigatório | Brasil | Veredito |
| --- | --- | --- | --- | --- | --- | --- |
| Google | tudo | cerca de US$ 5 por 1.000 depois da cota grátis | até 30 dias | sim, Google | ótimo | fora: caro e sem guarda |
| HERE | endereço e busca | endereço grátis até 30 mil/mês, depois cerca de € 0,66 por 1.000; busca € 2,20 por 1.000 | até 30 dias; guarda permanente só sob consulta | não | bom | fora: sem guarda e os termos proíbem uso com sistemas de IA (o JoyMap usa Claude) |
| Mapbox | endereço e busca | cerca de US$ 0,75 por 1.000 sem guardar; cerca de US$ 5 por 1.000 com `permanent=true` | só no modo permanente | em geral, mapa Mapbox | bom | fora: o modo que serve é tão caro quanto o Google |
| Apple Maps Server API | endereço, busca, autocomplete | grátis com a conta de desenvolvedor (US$ 99 por ano), cota diária não publicada; erro 429 ao estourar | não confirmado | não confirmado | bom | só auxiliar, até ler os termos (Q28) |
| Nominatim público (OSM) | endereço | grátis | sim (ODbL) | não | médio: número de rua falha | fora para produção: limite de 1 por segundo e proibido uso pesado |
| Photon ou Nominatim próprios (OSM) | endereço e autocomplete | servidor próprio, cerca de US$ 20 a 40 por mês | sim (ODbL) | não | médio | opção futura se o volume crescer muito; exige servidor fora da stack |
| **LocationIQ** | endereço, reverso, autocomplete (dados OSM e outros) | grátis 5 mil por dia (até 48 h de cache); Developer US$ 100 por mês com 25 mil por dia | **"pode guardar para sempre"** enquanto cliente | não | médio a bom; preços também em R$ | **proposta para endereço → lat/long** |
| Geoapify | endereço, lugares (OSM) | grátis 3 mil créditos por dia com uso comercial e atribuição; pagos de US$ 59 (10 mil por dia) | termos não lidos | não | médio | reserva da LocationIQ, se os termos de guarda forem ok |
| **Overture Maps Places** | base de lugares para baixar (inclui dados de Meta e Foursquare), cerca de 88 milhões no mundo, versão mensal | grátis | **sim**, licenças permissivas (CDLA Permissive 2.0, Apache 2.0, CC0) | não | global, sem número publicado por país | **proposta para nome → estabelecimento**, como base própria |
| **Foursquare Places API** | busca por nome, detalhes, Place Match | grátis nas primeiras chamadas (500 ou 10 mil, a página se contradiz), depois US$ 15 por 1.000, caindo para US$ 12 e US$ 9 em volume | termos não lidos | termos não lidos | bom em cidades | **proposta como reserva** só para o que a base própria não resolver |

Proposta [Proj]:

1. **Primeiro, o que é grátis e já vem nos dados.** A localização marcada no post e o endereço do perfil do @ (Apify) resolvem boa parte dos lugares sem chamar ninguém.
2. **Nome → estabelecimento: base própria a partir do Overture Places.** Um job mensal (Cron Trigger `overture-refresh`) baixa o recorte do Brasil, filtra categorias de comida, bebida, hospedagem e lazer e confiança de pelo menos 0,7, e grava em `places_ref` no D1 com busca textual (FTS5). O Overture avisa que tem duplicados e dados incompletos, por isso ele só sugere candidatos: a nota (5.3) e a revisão do creator decidem.
3. **Endereço → lat/long: LocationIQ.** Grátis no desenvolvimento. No lançamento, plano Developer (US$ 100 por mês, 25 mil por dia), que permite guardar os resultados para sempre enquanto formos clientes. O resultado vai para `geocodeCache` e para o lugar, então cada endereço é pago uma vez só.
4. **Reserva para nome → estabelecimento: Foursquare Places API**, só quando a base própria não passar do limite de nota. Volume esperado baixo.
5. **Horário de funcionamento:** OSM (`opening_hours`) e, quando houver, Foursquare. O estabelecimento verificado sempre tem a palavra final.
6. **Mapa na tela continua sem Google:** MapLibre com OpenFreeMap ou CARTO. "Como chegar" é só um link para o app de mapas do aparelho, sem custo.

Conta rápida [Proj]: com 2.000 creators e cerca de 60 lugares novos por creator, são 120 mil lugares. Se metade precisar de geocodificação (o resto vem do post ou do perfil), são 60 mil chamadas no total, distribuídas no tempo. Isso cabe no plano Developer da LocationIQ (25 mil por dia) e em menos de US$ 1.000 de Foursquare, mesmo se 50 mil casos caírem na reserva.

A confirmar antes de contratar (Q28, Q32):

- Termos de guarda e de exibição da Foursquare e da Geoapify.
- Termos da Apple Maps Server API sobre guardar resultados e mostrar fora do mapa da Apple.
- Qualidade real no Brasil: testar as três opções num lote de 200 lugares de São Paulo, Santos e Campinas já indicados (acerto do pin a menos de 50 m) antes de fechar.
- Licença: os dados do OSM (via LocationIQ e Overpass) são ODbL. Misturar com o Overture pode exigir atribuição e compartilhamento da base derivada nos termos da ODbL. Ver com o jurídico (Q23).

### 7.6 Tiles: CARTO e OpenFreeMap [Dec] [Obs]

- **[Obs]** o site usa OpenFreeMap com OpenMapTiles.
- CARTO (Positron, Dark Matter, Voyager) como opção de estilos no Estúdio.
- [A definir] licença comercial da CARTO para o volume esperado. Ver Q12.

### 7.7 Stripe [Dec]

- Produtos e preços dos planos de creator (mensal e anual) e, quando decidido, do estabelecimento.
- Checkout em modo assinatura com período de teste; Billing Portal para cartão, faturas e cancelamento.
- Webhooks: `checkout.session.completed`, `customer.subscription.created`, `.updated`, `.deleted`, `invoice.paid`, `invoice.payment_failed`. Idempotência por `event.id` em `stripeEvents`.
- `metadata` no cliente e na assinatura: `ownerType`, `ownerId`.
- [A definir] Stripe Connect para venda de roteiros, com `application_fee_percent` de 8 ou 5. Ver Q14.
- [A definir] Pix. Ver Q20.

### 7.8 E-mail [Dec]

- Cloudflare Email Service para envio transacional. Resend como reserva. [A definir] qual vira principal, conforme disponibilidade na conta. Ver Q29.
- Domínio de envio com SPF, DKIM e DMARC.
- Modelos: `magic_link`, `waitlist_confirm`, `creator_approved`, `creator_rejected`, `import_done`, `suggestions_digest`, `instagram_reconnect`, `kyb_received`, `kyb_approved`, `kyb_rejected`, `kyb_more_info`, `business_new_recommendation`, `promotion_started`, `promotion_ended`, `billing_failed`, `export_ready`, `account_deletion`.

### 7.9 PostHog [Dec]

- Na landing, na lista de espera e nos painéis. Sem cookies e sem IP: modo sem cookies do SDK (`cookieless_mode` ou persistência só em memória) e descarte de IP ligado no projeto. O proxy `/ph/*` do Worker não repassa o IP.
- Sem gravação de sessão nas telas com dados de terceiros (KYB, documentos). [Proj]
- Eventos de funil da US-1.6.

### 7.10 Google Ads e HiMetrica [Dec]

- Só carregam depois do consentimento `ads_measurement`.
- Conversões: `waitlist_joined`, `creator_approved`, `subscription_started`, `business_verified`. [Proj]
- [A definir] o que a HiMetrica mede e como integra (script ou servidor). Ver Q30.

### 7.11 Consulta de CNPJ [Proj]

- BrasilAPI (`/api/cnpj/v1/:cnpj`) ou serviço pago com SLA. [A definir] provedor. Ver Q16.

### 7.12 Cloudflare [Dec]

- **Workers + static assets** com `not_found_handling = "single-page-application"` para a SPA. Resolve as rotas que hoje respondem 404 [Obs].
- **KV** (`JOYMAP_KV`): snapshots e chaves da seção 8.4. O Convex grava pela API REST do Cloudflare com um token só de escrita em KV e purge.
- **D1** (`joymap_events`): eventos agregados e a base de referência `places_ref` (seção 8.3). Só o Worker lê e escreve. O Convex consulta `places_ref` por uma rota interna do Worker (`POST /internal/places-ref/search`, com segredo).
- **Queues**: `map-events` e `map-events-dlq`.
- **Rate limiting**: bindings de limite por rota (6.14) e regras do WAF para `/e`, `/turnstile/verify` e rotas de auth.
- **Turnstile** nos formulários públicos.
- **Cloudflare for SaaS** para domínios próprios do Pro (US-11.5).
- **`request.cf`**: país, região, cidade, latitude e longitude aproximadas, usados no "Ao meu redor" sem permissão e nos agregados por cidade.
- **Cache**: snapshots com `Cache-Control: public, max-age=300, stale-while-revalidate=86400` e purge por URL.

## 8. Banco de dados

### 8.1 Convex (`convex/schema.ts`)

As tabelas do Better Auth (`user`, `session`, `account`, `verification`, `jwks`) ficam no componente do Better Auth. As tabelas abaixo são do app. Todos os campos são [Proj], salvo marca.

```ts
// Pessoas e perfis
appUsers: { authUserId, email, name, avatarFileId?, locale: "pt", timezone,
            activeProfile?: { kind: "creator"|"business", id },
            isAdmin: boolean, deletionRequestedAt?, createdAt }
  index("by_authUserId", ["authUserId"]), index("by_email", ["email"])

consents: { userId, kind, granted: boolean, at, source: "banner"|"settings" }
  index("by_user_kind", ["userId", "kind"])

waitlist: { kind: "creator"|"business", handle?, email, placeId?, placeName?, city?,
            contact?, utm?: { source, medium, campaign, term, content }, gclid?, referrer?,
            status: "queued"|"invited"|"converted", previewRunId?, createdAt }
  index("by_handle", ["handle"]), index("by_email", ["email"])

// Creator
creators: { userId, handle, slug, displayName, bio?, avatarFileId?, city, niches: string[],
            status, score?, followers?, reviewedBy?, reviewedAt?, rejectReason?,
            approvedAt?, planKey, timezone,
            style: { template, pinShape, mapStyle, primaryColor, symbols, layout, bioLinks[] },
            customDomain?, customDomainStatus?,
            autoApprove: boolean, networkMap: boolean, indexable: boolean,
            shareAggregates: boolean, showOffers: boolean, lastSyncAt?, createdAt }
  index("by_user", ["userId"]), index("by_handle", ["handle"]), index("by_slug", ["slug"]),
  index("by_status", ["status"]), index("by_plan_lastSync", ["planKey", "lastSyncAt"])

slugRedirects: { from, to, expiresAt }   index("by_from", ["from"])

socialConnections: { ownerType: "creator"|"business", ownerId, network: "instagram",
                     igUserId, username, accountType, tokenEncrypted, tokenExpiresAt,
                     scopes: string[], status, connectedAt, lastError? }
  index("by_owner", ["ownerType", "ownerId"]), index("by_igUserId", ["igUserId"]),
  index("by_status_expires", ["status", "tokenExpiresAt"])

oauthStates: { state, purpose: "creator"|"kyb", refId, userId, expiresAt }   index("by_state", ["state"])

// Importação
importRuns: { creatorId, kind, provider: "apify"|"ig_api", status, apifyRunId?, datasetId?,
              postsFound, postsProcessed, mentionsFound, placesNew, costUsd?,
              attempts, startedAt, finishedAt?, error? }
  index("by_creator", ["creatorId", "startedAt"]), index("by_status", ["status"])

posts: { creatorId, network: "instagram", externalId, shortcode, permalink, takenAt,
         caption?, hashtags: string[], captionHandles: string[], taggedUsers: string[],
         coauthors: string[], location?: { id?, name, lat?, lng? }, mediaType,
         thumbnailFileId?, sponsorshipHint?: "paid"|"none", source,
         extractionStatus: "pending"|"done"|"failed", extractionVersion, importRunId }
  index("by_creator_takenAt", ["creatorId", "takenAt"]),
  index("by_network_externalId", ["network", "externalId"]),
  index("by_extraction", ["extractionStatus"])

mentions: { creatorId, postId, signal, rawText, handle?, nameGuess?, addressGuess?,
            cityGuess?, categoryGuess?, llmConfidence?, resolution, placeId?,
            candidates?: { placeId?, appleId?, osmId?, name, lat, lng, score }[],
            confidence, createdAt }
  index("by_post", ["postId"]), index("by_creator_resolution", ["creatorId", "resolution"]),
  index("by_handle", ["handle"])

handleVerdicts: { handle, verdict: "place"|"not_a_place", votes, decidedBy?: "admin"|"votes" }
  index("by_handle", ["handle"])

igProfileCache: { handle, data, isPlaceGuess?, fetchedAt }   index("by_handle", ["handle"])

// Lugares
places: { name, slug, igHandle?, igUserId?, category, secondaryCategories: string[],
          address: { street?, number?, neighborhood?, city, state?, postalCode?, country },
          formattedAddress, lat, lng, geohash, geoSource, geoConfidence, timezone,
          phone?, whatsapp?, website?, menuUrl?, reservationUrl?, priceLevel?,
          openingHours?: { weekly: { day, open, close }[], exceptions: { date, closed, open?, close? }[] },
          hoursSource?, coverFileId?, status, mergedInto?, verifiedBusinessId?,
          externalIds: { appleId?, osmId?, igLocationId? }, createdFrom: "mention"|"creator_manual"|"business",
          approvedByCount, lastEnrichedAt?, createdAt }
  index("by_slug", ["slug"]), index("by_igHandle", ["igHandle"]), index("by_igUserId", ["igUserId"]),
  index("by_geohash", ["geohash"]), index("by_appleId", ["externalIds.appleId"]),
  index("by_status", ["status"]),
  searchIndex("search_name", { searchField: "name", filterFields: ["status", "address.city"] })

placeFieldSources: { placeId, field, value, source, fetchedAt }   index("by_place", ["placeId"])
placeEdits: { placeId, by: { kind, id }, field, from, to, status: "applied"|"pending_review"|"rejected", at }
  index("by_place", ["placeId", "at"]), index("by_status", ["status"])
placeEditSuggestions: { placeId, byUserId, field, value, reason, status, at }   index("by_place_status", ["placeId", "status"])
placeClosureReports: { placeId, byUserId, at }   index("by_place", ["placeId"])
geocodeCache: { key, result, provider, lastUsedAt }   index("by_key", ["key"])

// Mapa do creator
creatorPlaces: { creatorId, placeId, status, rejectReason?, postIds: Id<"posts">[],
                 signals: signal_kind[], confidence, resolution,
                 overrides?: { name?, category?, pinEmoji?, lat?, lng? },
                 sponsorship, offerHidden: boolean, approvedAt?, approvedBy: "creator"|"auto",
                 updatedAt }
  index("by_creator_status", ["creatorId", "status"]),
  index("by_place_status", ["placeId", "status"]),
  index("by_creator_place", ["creatorId", "placeId"])

visits: { creatorPlaceId, creatorId, placeId, visitedAt?, text, whatToOrder: string[],
          pricePerPerson?: "ate_50"|"50_100"|"100_200"|"acima_200", goodFor: string[],
          tags: string[], recommendation?, photoFileIds: Id<"_storage">[],
          showOnPlaceProfile: boolean, status, publishedAt?, createdAt }
  index("by_creatorPlace", ["creatorPlaceId"]), index("by_place_status", ["placeId", "status"])

itineraries: { creatorId, title, city, description, stops: { creatorPlaceId, note? }[],
               status: "draft"|"published", priceCents?, createdAt }
  index("by_creator", ["creatorId"])

// Empresa
businesses: { legalName?, tradeName, document?: { type: "cnpj"|"cpf", value }, documentData?,
              status, planKey, stripeCustomerId?, timezone, createdBy, verifiedAt?, createdAt }
  index("by_status", ["status"]), index("by_document", ["document.value"])

businessMembers: { businessId, userId?, invitedEmail?, role, status: "invited"|"active"|"removed", at }
  index("by_business", ["businessId"]), index("by_user", ["userId"])

businessPlaces: { businessId, placeId, status: "verified"|"pending", verifiedAt? }
  index("by_business", ["businessId"]), index("by_place", ["placeId"])

kybCases: { businessId, placeId, kind: "first"|"unit"|"dispute",
            contact: { name, role, phone, email },
            steps: { instagram: { status, igUserId?, username?, at? },
                     company: { status, data?, at? },
                     address: { status, distanceM?, at? },
                     review: { status, decidedBy?, reason?, at? } },
            riskFlags: string[], status: "open"|"approved"|"rejected"|"needs_info", createdAt }
  index("by_status", ["status"]), index("by_place", ["placeId"]), index("by_business", ["businessId"])

kybDocuments: { kybCaseId, fileId, kind, uploadedAt }   index("by_case", ["kybCaseId"])

placeProfiles: { placeId, businessId, description?, photoFileIds: Id<"_storage">[],
                 amenities: string[], updatedAt }
  index("by_place", ["placeId"])

promotions: { businessId, placeIds: Id<"places">[], type, title, description, terms?,
              percentOff?, amountOffCents?, code?, imageFileId?,
              startsAt, endsAt, timezone, recurrence?: { days: number[], start, end },
              maxRedemptions?, status, moderation?: { result, reason?, at },
              scheduledActivateId?, scheduledEndId?, createdBy, createdAt }
  index("by_business", ["businessId"]), index("by_status_startsAt", ["status", "startsAt"]),
  index("by_status_endsAt", ["status", "endsAt"])

// Cobrança e cotas
plans: { key, ownerType, period, priceCents, currency: "BRL", stripePriceId, active, features }
  index("by_key_period", ["key", "period"])
subscriptions: { ownerType, ownerId, stripeCustomerId, stripeSubscriptionId, planKey, period,
                 status, trialEndsAt?, currentPeriodEnd, cancelAtPeriodEnd }
  index("by_owner", ["ownerType", "ownerId"]), index("by_stripeSub", ["stripeSubscriptionId"])
stripeEvents: { eventId, type, processedAt }   index("by_eventId", ["eventId"])
usageCounters: { ownerId, key, period, value }   index("by_owner_key_period", ["ownerId", "key", "period"])

// Apoio
notifications: { userId, kind, payload, readAt?, createdAt }   index("by_user", ["userId", "createdAt"])
emailLog: { to, template, provider, providerId?, status, error?, at }
reports: { targetType: "visit"|"promotion"|"asset"|"place", targetId, byUserId?, reason, status, at }
  index("by_target", ["targetType", "targetId"]), index("by_status", ["status"])
auditLog: { actorUserId, action, targetType, targetId, data?, at }   index("by_target", ["targetType", "targetId"])
exports: { userId, fileId?, status, expiresAt }
settings: { key, value }   index("by_key", ["key"])
```

### 8.2 Arquivos (Convex file storage)

| Uso | Formato | Público | Origem |
| --- | --- | --- | --- |
| Avatar de pessoa e creator | WEBP 512 px | sim, pela URL do storage atrás do cache | [Proj] |
| Miniatura de post | WEBP 640 px | sim | [Proj] |
| Fotos de relato | WEBP 1600 px e 640 px | sim | [Proj] |
| Fotos e capa do lugar | WEBP 1600 px e 640 px | sim | [Proj] |
| Ícones e SVG do Estúdio | SVG limpo | sim, depois da revisão | [Obs] |
| Documentos do KYB | PDF, JPEG, PNG | não, só equipe por URL temporária | [Proj] |
| Exportações | ZIP com JSON e CSV | não, link de 24 h | [Obs] |

### 8.3 Cloudflare D1 (`joymap_events`)

```sql
-- Eventos por hora (90 dias). Sem IP, sem identificador de pessoa.
CREATE TABLE map_events_hourly (
  map_id      TEXT NOT NULL,        -- creatorId do Convex
  place_id    TEXT NOT NULL DEFAULT '',  -- '' quando o evento é do mapa
  event       TEXT NOT NULL,        -- map_view | place_open | route_click | filter | offer_view | offer_click | share
  dim         TEXT NOT NULL DEFAULT '',  -- ex. 'category:pizza', 'neighborhood:moema', 'promo:<id>'
  country     TEXT NOT NULL DEFAULT '',
  city        TEXT NOT NULL DEFAULT '',  -- cidade aproximada do request.cf
  hour_utc    TEXT NOT NULL,        -- '2026-11-25T19'
  count       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (map_id, place_id, event, dim, country, city, hour_utc)
);

CREATE TABLE search_terms_hourly (
  map_id      TEXT NOT NULL,
  term_norm   TEXT NOT NULL,        -- termo normalizado
  had_results INTEGER NOT NULL,     -- 0 ou 1
  hour_utc    TEXT NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (map_id, term_norm, had_results, hour_utc)
);

-- Depois de 90 dias, o rollup junta por dia (até 400 dias).
CREATE TABLE map_events_daily  (... mesmas colunas, day TEXT no lugar de hour_utc ...);
CREATE TABLE search_terms_daily (... mesmas colunas, day TEXT no lugar de hour_utc ...);

-- Referência de lugares do Overture Maps (recorte do Brasil, atualizado todo mês) [Proj] proposta de 25/11
CREATE TABLE places_ref (
  overture_id TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  category    TEXT,
  address     TEXT,
  city        TEXT,
  state       TEXT,
  lat         REAL NOT NULL,
  lng         REAL NOT NULL,
  geohash6    TEXT NOT NULL,
  confidence  REAL,
  sources     TEXT,              -- fontes e licenças, para atribuição
  release     TEXT NOT NULL      -- ex. '2026-11-18.0'
);
CREATE INDEX idx_places_ref_geo ON places_ref (geohash6);
CREATE VIRTUAL TABLE places_ref_fts USING fts5 (name, city, content='places_ref', content_rowid='rowid');

CREATE INDEX idx_events_place ON map_events_hourly (place_id, event, hour_utc);
CREATE INDEX idx_events_map   ON map_events_hourly (map_id, event, hour_utc);
```

Regras [Proj]:

- O painel do estabelecimento só lê linhas de `map_id` cujo creator tem `shareAggregates = true`. O Worker recebe essa lista do Convex (KV `share:<placeId>`, atualizado quando a chave muda).
- Números abaixo da amostra mínima (10 para estabelecimento, 3 para termo de busca) aparecem como "menos de 10".

### 8.4 Cloudflare KV (`JOYMAP_KV`)

| Chave | Valor | Escreve | Lê |
| --- | --- | --- | --- |
| `map:<slug>` | snapshot JSON do mapa (abaixo) | `maps.rebuild` | `/m/:slug.json` |
| `meta:<slug>` | título, descrição, imagem og, `indexable` | `maps.rebuild` | `/*` (meta) |
| `place:<slug>` | perfil público do lugar | `places.rebuildSnapshot` | `/p/:slug.json` |
| `offers:<placeId>` | promoções ativas e recorrências | `offers.rebuild` | `/o/:placeId.json` |
| `share:<placeId>` | lista de `map_id` que compartilham agregados | `creators.setShareAggregates` | `/insights/business/...` |
| `domain:<host>` | slug | `domains.verify` | `/*` |
| `redirect:<slug>` | slug novo, com TTL de 90 dias | `creators.setSlug` | `/*` |
| `flags` | flags de recurso | admin | Worker e SPA |

Snapshot do mapa, versão 1 [Proj]:

```json
{
  "v": 1,
  "creator": { "slug": "biaecaio", "name": "Bia & Caio", "avatar": "url", "bio": "...", "verified": false, "branding": true },
  "style": { "template": "solar", "pinShape": "drop", "mapStyle": "light", "primaryColor": "#E85D3A", "symbols": {}, "bioLinks": [] },
  "updatedAt": 1764098196000,
  "places": [{
    "id": "creatorPlaceId", "placeId": "...", "slug": "cantina-exemplo-bela-vista",
    "name": "Cantina Exemplo", "category": "restaurant", "neighborhood": "Bela Vista", "city": "São Paulo",
    "lat": -23.56, "lng": -46.65, "tz": "America/Sao_Paulo",
    "hours": { "weekly": [], "exceptions": [] },
    "sponsorship": "organic", "verified": true,
    "visit": { "text": "...", "whatToOrder": [], "recommendation": "love", "visitedAt": "2026-10", "photos": [] },
    "postUrl": "https://www.instagram.com/p/...",
    "hasOffer": true
  }],
  "itineraries": []
}
```

## 9. Tempo real [Trad]

O modelo usava canais do Supabase Realtime. No Convex, toda query assinada pelo cliente atualiza sozinha quando os dados mudam. Não há canal para abrir ou fechar.

| Query reativa | Uso | Stories |
| --- | --- | --- |
| `ingest.currentRun` | progresso da importação (posts lidos, analisados, lugares) | US-5.1, 5.3 |
| `creatorPlaces.counts`, `listSuggestions` | caixa de sugestões enchendo durante a importação | US-9.1 |
| `creators.getMine` | status do pedido, aprovação, conexão | US-3.3, 4.2 |
| `kyb.get` | passos do KYB mudando | US-13.3 a 13.5 |
| `promotions.list` | promoção mudando de agendada para ativa | US-14.4 |
| `notifications.list` | sino de avisos | US-16.4 |
| `maps.preview` | prévia ao vivo no Estúdio de estilo | US-11.4 |

O mapa público não é reativo: ele lê o snapshot. **[Proj]** Assim o Convex não recebe uma conexão por visitante.

## 10. Segurança

- **[Trad]** Sem RLS. Toda função pública checa a identidade (`ctx.auth.getUserIdentity()` via Better Auth) e o papel (3.6). Funções internas (`internal.*`) não são chamáveis pelo cliente.
- **[Proj]** Tokens do Instagram cifrados com AES-256-GCM numa action; chave em variável de ambiente do Convex. Nunca saem do servidor.
- **[Proj]** Webhooks: Stripe com verificação de assinatura; Apify com HMAC no query e segredo no cabeçalho; Meta com `signed_request`.
- **[Dec]** Rate limiting no Worker (rotas públicas) e Rate Limiter do Convex (mutations caras):

| Alvo | Limite [Proj] |
| --- | --- |
| Link mágico | 3 por e-mail a cada 10 min; 20 por IP por hora |
| Lista de espera | 5 por IP por hora + Turnstile |
| Eventos do mapa `/e` | 60 por minuto por IP |
| Busca de lugar na reivindicação | 30 por minuto por pessoa |
| Insights `/insights/*` | 30 por minuto por pessoa |
| Colar link de post | cota do plano + 10 por minuto |
| Denúncias | 10 por dia por pessoa |

- **[Dec]** Proteção da borda: WAF, Bot Fight Mode e Turnstile nos formulários.
- **[Obs]** LGPD: consentimentos separados e revogáveis; textos jurídicos ainda pendentes.
- **[Proj]** SVG enviado por creator passa por limpeza (remove `script`, `on*`, `foreignObject`, links externos).

## 11. Prompts por job [Proj]

| Job | Entrada | Saída | Arquivo |
| --- | --- | --- | --- |
| `extract.llmCaption` | legenda, local marcado, cidade do creator | `{ places: [{ name, handle?, addressText?, neighborhood?, city?, category?, isPaid?, evidence, confidence }] }` | `convex/prompts/extractPlaces.ts` |
| `resolve.classifyHandle` | nome, bio, categoria, site do perfil citado | `{ isPlace, category?, addressText?, confidence }` | `convex/prompts/classifyHandle.ts` |
| `visits.draftFromPost` | legenda, nome do lugar | `{ text (até 300), whatToOrder[], tags[] }` | `convex/prompts/visitDraft.ts` |
| `content-ideas` | termos sem resultado com contagem, categorias do mapa | `{ ideas: [{ title, why, terms[] }] }` | `convex/prompts/contentIdeas.ts` |
| `promotions.moderate`, `visits.publish` | texto | `{ ok, reason? }` | `convex/prompts/moderate.ts` |

Todo prompt tem versão (`promptVersion`) gravada no resultado, para reprocessar quando mudar.

## 12. Fora do escopo desta versão

- **Blotato:** sem uso. O JoyMap não publica nas redes (ver seção 0).
- **Remotion:** sem uso nesta versão. Ideia registrada: vídeo ou story do mapa ou de um roteiro para o creator compartilhar.
- **TikTok:** o site cita Instagram e TikTok [Obs]. O pedido fala só do Instagram. [A definir] se o TikTok entra depois. Ver Q31.
- **Explorador:** **[Obs]** existe no site (`/voo`, `/entrar?como=explorador`): salvar lugares dos mapas e acompanhar a própria evolução. Fica fora. O mapa público funciona sem conta.
- **Mapa geral:** **[Obs]** "ainda é um protótipo". Só o consentimento entra agora (US-11.7).
- **Venda de roteiros, produtos nos roteiros e roteiros patrocinados:** [Obs] no site; [A definir] Q14.
- **Verificação pelo Perfil de Empresa do Google, e-mail do domínio e documento:** [Obs] citados no site. Saem [Dec]: a verificação é só pelo Instagram.
- **Avaliações do Google:** [Obs] "ainda não está disponível".
- **Métricas do Instagram do creator:** o modelo importava métricas; o pedido do JoyMap não pede. Fica fora.

## 13. Perguntas abertas

| # | Pergunta |
| --- | --- |
| Q1 | A prévia "encontramos N lugares" antes da aprovação entra na primeira versão? Ela tem custo de Apify por pedido. |
| Q2 | Respondida: login por e-mail e Google. Sem Apple. |
| Q3 | Idiomas da interface: só português, ou também inglês e espanhol? |
| Q4 | Número mínimo de seguidores para um creator entrar. |
| Q5 | Respondida: mensagem simples pedindo para mudar para conta profissional (US-4.1 CA6). |
| Q6 | Frequência da atualização automática (proposta: a cada 6 horas). |
| Q7 | Proposta: OSM e Foursquare para o horário de lugar sem dono (7.5). Ok? |
| Q8 | O relato tem nota? Proposta: sem nota de 1 a 5, com "Recomendo muito / Recomendo / Para ocasião específica". |
| Q9 | Podemos mostrar a capa do post do creator no perfil do lugar? Precisa entrar nos termos. |
| Q10 | O estabelecimento pode responder a um relato? |
| Q11 | Proposta: só o link para o app de mapas do aparelho (grátis). Ok? |
| Q12 | Mapa na tela: MapLibre com OpenFreeMap ou CARTO (como hoje), ou MapKit JS? E a licença comercial da CARTO. |
| Q13 | Domínio próprio do Pro via Cloudflare for SaaS: ok com o custo por hostname? |
| Q14 | Venda de roteiros entra nesta versão? Se sim, Stripe Connect com taxa de 8% e 5%? |
| Q15 | Quanto tempo de histórico o Pro tem no painel (proposta: 365 dias)? |
| Q16 | KYB: só CNPJ, ou também CPF (MEI, autônomo, food truck)? Qual provedor de consulta de CNPJ? |
| Q17 | Respondida: verificação só pelo Instagram (US-13.3). Sem Instagram, contato com a equipe [Proj]. |
| Q18 | Redes com várias unidades: um @ para todas, ou um @ por unidade? Quem aprova unidades novas? |
| Q19 | Ofertas aparecem no mapa do creator por padrão? O creator pode desligar? "Banner do restaurante na ficha do lugar, liberado" é essa oferta? |
| Q20 | Pix entra? Pelo Stripe ou outro provedor? |
| Q21 | O que o estabelecimento paga, e quando: promoções, painel completo, por mês ou por oferta? |
| Q22 | Plano Agência entra nesta versão ou só sob consulta manual? |
| Q23 | Revisão jurídica: scraping frente aos termos da Meta, LGPD, retenção dos documentos do KYB, direito de uso das fotos. |
| Q24 | Querem créditos visíveis (ex. pacote de importações extras) ou só as cotas por plano? |
| Q25 | Respondida: primeira leitura de 10 a 30 posts para todos; Grátis fica nela (3.1). |
| Q26 | Plano e orçamento da Apify. Custo aceitável por creator importado. |
| Q27 | Vale ter também o login do Facebook para usar a Business Discovery e depender menos do scraping de perfis citados? |
| Q28 | Apple Maps Server API: os termos permitem guardar resultados e mostrar fora do mapa da Apple? Se sim, ela vira uma reserva grátis. |
| Q29 | E-mail principal: Cloudflare Email Service ou Resend? |
| Q30 | O que a HiMetrica mede e como ela integra? |
| Q31 | TikTok entra numa próxima versão? |
| Q32 | Aprovar a proposta de 7.5 (Overture no D1 + LocationIQ + Foursquare de reserva) e o teste com 200 lugares antes de contratar? |
