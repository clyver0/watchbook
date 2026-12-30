# Watchbook

Diário, fila e agenda de filmes e séries com suporte a **listas pessoais e compartilhadas** (pessoal, casal, amigos ou temáticas) — com fila ordenada persistente, progresso de episódios/minutos, sincronização em tempo real entre dispositivos e consulta diária de novos episódios e plataformas de streaming usando fontes públicas gratuitas (sem serviço pago obrigatório).

Estruturado como monorepo TypeScript (`npm workspaces`) unificando **Web (PWA)** e **Android (Capacitor 8 / Play Store `.aab`)**.

---

## Arquitetura do Monorepo

| Pacote / App | Descrição |
| :--- | :--- |
| `packages/shared` (`@watchbook/shared`) | Contratos de domínio (`Zod` + TypeScript), helpers puros de fila (`compactActivePositions`, `reorderActiveItems`) e classificação diária de episódios (`classifyEpisodeStatus`, `isDailyRefreshNeeded`). |
| `apps/server` (`@watchbook/server`) | API REST + SSE (`Hono` + `@hono/node-server`), SQLite/LibSQL (`@libsql/client`), autenticação `scrypt` + JWT (`jose`), convites/equipes compartilhadas, gateway de busca/episódios/provedores (Stremio Cinemeta, TVMaze, JustWatch GraphQL, WatchHub, IMDb Suggestion e TMDB v3 opcional) e cache diário. |
| `apps/web` (`@watchbook/web`) | Interface unificada `React + Vite + Tailwind CSS + @tanstack/react-query + @dnd-kit`, `vite-plugin-pwa` (apenas Web) e empacotamento nativo Android via `@capacitor/*@^8` (`apps/web/android/`, `appId: app.watchbook.couple`). |

---

## Quickstart (Node 22+)

> Pré-requisito: **Node.js `22.x`** (`v22.12.0+`) e **npm `10+`**.

```bash
# 1. Instalar dependências
npm install

# 2. Compilar @watchbook/shared (obrigatório antes do servidor, typecheck e testes)
npm run build -w @watchbook/shared

# 3. Rodar verificação de tipos e suíte de testes
npm run typecheck
npm test

# 4. Rodar em desenvolvimento (em terminais separados)
npm run dev -w @watchbook/server
npm run dev -w @watchbook/web
```

### Comandos de Build

```bash
# Compilar pacote compartilhado (pré-requisito)
npm run build -w @watchbook/shared

# Compilar backend e frontend Web (PWA)
npm run build -w @watchbook/server
npm run build -w @watchbook/web

# Compilar bundle Capacitor e sincronizar projeto Android
npm run build:capacitor -w @watchbook/web
npm run cap:sync -w @watchbook/web
```

---

## Variáveis de Ambiente

Veja `.env.example` para referência completa:
- `PORT` (padrão `.env.example`: `3001`; em Docker/Render: `3000`): porta HTTP da API.
- `DATABASE_URL` (padrão `file:./data/watchbook.db`): arquivo SQLite local ou URL Turso (`libsql://...`).
- `DATABASE_AUTH_TOKEN` (opcional): token do Turso quando usando `libsql://`.
- `JWT_SECRET`: chave secreta para assinatura de tokens JWT (`HS256`).
- `CORS_ORIGINS` (opcional): origens extras permitidas (ex.: `http://localhost:5173`) além das origens padrão do Capacitor.
- `DEFAULT_COUNTRY` (padrão `BR`): país padrão para consulta de plataformas de streaming.
- `TMDB_API_KEY` (opcional): chave TMDB v3 opcional; **não é obrigatória** para nenhum fluxo.
- `VITE_API_BASE_URL` (padrão `/api`): URL pública da API para builds separados ou nativos (`apps/web`).

---

## Documentação e Guias

- **Guia rápido de deploy para produção (Cloudflare Workers + D1 + GitHub Actions):** [`docs/DEPLOY_PROD.md`](docs/DEPLOY_PROD.md)
- **Pesquisa prévia, validação empírica e reaproveitamento OSS (R4):** [`docs/RESEARCH_AND_REUSE.md`](docs/RESEARCH_AND_REUSE.md)
- **Uso pessoal/LAN, deploy Web/Docker/Render e publicação na Play Store (`.aab`):** [`docs/PUBLISHING.md`](docs/PUBLISHING.md)
