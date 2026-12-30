# Watchbook — Guia Rápido de Deploy para Produção (Cloudflare Workers + D1)

URL de produção atual: `https://watchbook.clyver-watchbook.workers.dev`

---

## 1. Fluxo de Deploy + Changelog Automático (1 comando)

O comando `npm run deploy` já gera a nova versão e atualiza o changelog automaticamente antes de buildar e publicar em produção:

```bash
git add .
git commit -m "feat: sua alteracao"
npm run deploy
```

O que `npm run deploy` faz automaticamente nessa ordem:
1. `node scripts/release.mjs --auto-commit-if-clean`:
   - Detecta qualquer commit novo desde o último release (mesmo mudanças pequenas).
   - Incrementa a versão (`minor` se houver `feat:`, `patch` para fixes/melhorias) e adiciona os itens em **Português (BR)** e **Inglês** em `apps/web/src/data/changelog.json` (usando `GEMINI_API_KEY` ou `OPENAI_API_KEY` do `.env` se disponível para redigir/traduzir em linguagem amigável).
   - Sincroniza `package.json` e `apps/web/package.json` e cria o commit `chore(release): vX.Y.Z` + tag `vX.Y.Z` automaticamente quando o working tree está limpo.
   - Se o changelog já estiver atualizado (sem commits novos), apenas segue para o deploy sem duplicar versão.
2. `npm run build:shared && npm run build:web` (gera o bundle já com a nova versão e o novo changelog).
3. `npx wrangler d1 migrations apply watchbook-db --remote -y`
4. `npx wrangler deploy`

> Se quiser apenas gerar/revisar o changelog sem fazer deploy, você ainda pode usar `npm run release`, `npm run release:patch`, `npm run release:minor` ou `npm run release:major`.

---

## 2. Deploy Automático via GitHub (`git push`)

O repositório já possui o workflow `.github/workflows/deploy.yml`, que sobe tudo automaticamente sempre que você faz push na branch `main` (ou clica em **Run workflow** na aba **Actions** do GitHub).

### Fluxo do dia a dia
```bash
git add .
git commit -m "feat: sua alteracao"
git push origin main
```

O GitHub Actions executa automaticamente, nessa ordem:
1. `npm ci`
2. `npm run build:shared`
3. `npm run build:web` (gera `dist/`, `sw.js`, `version.json` e `_headers`)
4. `npx wrangler d1 migrations apply watchbook-db --remote -y` (aplica novas migrações SQL no D1)
5. `npx wrangler deploy` (publica o Worker + assets estáticos na Cloudflare)

### Configuração única no GitHub (só precisa fazer 1 vez)
Para o deploy automático funcionar, o secret `CLOUDFLARE_API_TOKEN` precisa estar salvo no repositório:
1. Crie um API Token na Cloudflare com permissão de editar **Workers Scripts** e **D1** (template *Edit Cloudflare Workers* + permissão *D1:Edit*).
2. Salve no GitHub em **Settings → Secrets and variables → Actions → New repository secret** com o nome `CLOUDFLARE_API_TOKEN` (ou pelo terminal com `gh secret set CLOUDFLARE_API_TOKEN`).
   - Se o secret não estiver configurado, o workflow apenas registra um aviso e pula o deploy sem falhar.

---

## 2. Deploy Manual pelo Terminal (1 comando)

Se quiser publicar direto da sua máquina sem passar pelo GitHub Actions:

```bash
# Apenas na primeira vez (ou se a sessão expirar):
npx wrangler login

# Build completo + migrações D1 + deploy na Cloudflare:
npm run deploy
```

O script `npm run deploy` (definido no `package.json` raiz) executa exatamente:
```bash
npm run build:shared && npm run build:web && npx wrangler d1 migrations apply watchbook-db --remote -y && npx wrangler deploy
```

---

## 3. Secrets de Produção na Cloudflare (configuração única)

Variáveis sensíveis ficam salvas no Worker (fora do Git). Só precisa rodar quando configurar do zero ou trocar alguma chave:

```bash
# Obrigatório:
npx wrangler secret put JWT_SECRET

# Opcionais (enriquecimento / IA / CORS extra):
npx wrangler secret put TMDB_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put CORS_ORIGINS

# Conferir quais secrets já estão cadastrados:
npx wrangler secret list
```

As variáveis não sensíveis (`DEFAULT_COUNTRY`, `ENABLE_SSE`, binding `DB` do D1) ficam em `wrangler.jsonc`.

---

## 4. Checklist Rápido Antes de Subir

- [ ] Se alterou o banco de dados: criou um novo arquivo `.sql` numerado em `apps/server/migrations/`? (O deploy aplica automaticamente no D1 remoto.)
- [ ] Rodou `npm run typecheck` e os testes das áreas alteradas?
- [ ] Fez `git push origin main` (deploy automático) **ou** `npm run deploy` (deploy manual)?

---

## 5. Como os Dispositivos Recebem a Atualização

- **PWA (iOS / Android), Desktop e App Android (Capacitor):**
  - Cada build gera um `/version.json` único e o Worker serve `/index.html`, `/sw.js` e `/version.json` sem cache (`_headers`).
  - Ao abrir o app ou voltar para ele, o cliente detecta a nova versão automaticamente, limpa caches antigos e recarrega sozinho (ou mostra o banner **Atualizar Agora** se você estiver digitando/editando algo).
  - Também é possível checar ou forçar manualmente em **Configurações → Versão do App & Atualizações**.
- **APK / Play Store (`.aab`):**
  - Como `apps/web/capacitor.config.ts` aponta para a URL de produção (`https://watchbook.clyver-watchbook.workers.dev`), **mudanças normais de frontend e backend já entram no celular sem precisar recompilar o APK/AAB**.
  - Só é necessário gerar um novo APK/AAB (via `.github/workflows/android-release.yml`, veja `docs/PUBLISHING.md`) se alterar plugins nativos do Capacitor, permissões do Android, ícones nativos ou `capacitor.config.ts`.
