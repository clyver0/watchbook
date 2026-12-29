# Watchbook — Guia de Uso Pessoal, Atualização, Deploy Web e Publicação na Play Store

Este guia explica como:
1. Usar o Watchbook localmente (computador + celular na mesma rede Wi-Fi);
2. Publicar a versão **Web + API** na nuvem (Docker / Render / Turso) com atualizações automáticas via PWA;
3. Gerar o pacote Android **`.aab` assinado** e publicar/atualizar na **Google Play Store**.

---

## 1. Uso Pessoal & Casal (Local / Rede Wi-Fi)

### Pré-requisitos locais
- **Node.js `22.x`** (`v22.12.0+`) e **npm `10+`**.
- Não é necessário nenhum serviço pago ou chave de API obrigatória (Cinemeta, TVMaze, JustWatch e WatchHub funcionam gratuitamente sem chave; `TMDB_API_KEY` é opcional).

### Subindo o servidor e a interface web
```bash
# 1. Instalar dependências do monorepo
npm install

# 2. Compilar o pacote compartilhado (obrigatório antes do servidor/web)
npm run build -w @watchbook/shared

# 3. Configurar variáveis de ambiente (copie .env.example para .env se desejar customizar)
# JWT_SECRET=troque-por-um-segredo-forte
# DATABASE_URL=file:./data/watchbook.db
# PORT=3001
# DEFAULT_COUNTRY=BR

# 4. Rodar backend e frontend em desenvolvimento (ou build de produção)
npm run dev -w @watchbook/server
npm run dev -w @watchbook/web
```

### Conectando o celular do casal na mesma rede Wi-Fi (LAN)
1. Descubra o IP local do seu computador na rede Wi-Fi (ex.: `http://192.168.1.50:3001`).
2. Garanta que o backend esteja escutando na rede local (`0.0.0.0`) e que `CORS_ORIGINS` inclua a origem do frontend (ou sirva o frontend pelo mesmo host/porta).
3. No aplicativo Watchbook (ou navegador do celular), abra **Configurações -> Server URL** e informe a URL do servidor (ex.: `http://192.168.1.50:3001`). A configuração é salva em `@capacitor/preferences` sem precisar recompilar o app.
4. **Primeiro acesso do casal:**
   - Pessoa A cria uma conta e cria o espaço do casal (**Create Couple Space**, escolhendo o país padrão como `BR`), depois gera um **código de convite**.
   - Pessoa B cria uma conta própria e usa **Join via Invite Code** com o código recebido. A partir daí, ambas compartilham a mesma agenda sincronizada em tempo real via SSE.

> **Nota sobre HTTP LAN vs HTTPS em Produção (Android):**
> O `capacitor.config.ts` usa `androidScheme: 'https'` por padrão para produção segura. Em builds de **debug local** apontando para um servidor `http://192.168.x.x:3000` na rede Wi-Fi sem TLS, o Android 9+ bloqueia tráfego cleartext por padrão: para testar em LAN via APK de debug, habilite temporariamente `android:usesCleartextTraffic="true"` apenas no manifest de `debug` (ou use um túnel HTTPS como Cloudflare Tunnel / Tailscale / ngrok). **Nunca** publique na Play Store com `usesCleartextTraffic="true"` — em produção use sempre uma URL **HTTPS**.

---

## 2. Deploy na Web e Backend na Nuvem

O repositório já inclui um `Dockerfile` multi-stage (Node 22) e um blueprint `render.yaml` prontos para produção.

### Variáveis de ambiente de produção
| Variável | Obrigatória | Descrição |
| :--- | :--- | :--- |
| `PORT` | Não (`3001` local / `3000` Docker) | Porta HTTP do servidor Hono (`apps/server`). |
| `JWT_SECRET` | **Sim** | Segredo longo e aleatório para assinar tokens JWT (`HS256`). |
| `DATABASE_URL` | Não (`file:./data/watchbook.db`) | Caminho SQLite em disco persistente (ex.: `file:/data/watchbook.db`) ou URL Turso (`libsql://seu-banco.turso.io`). |
| `DATABASE_AUTH_TOKEN` | Só se usar Turso | Token de autenticação do banco Turso (`libsql://`). |
| `CORS_ORIGINS` | Recomendada | Lista separada por vírgula com os domínios do seu site (origens do Capacitor `https://localhost`, `http://localhost`, `capacitor://localhost` já são permitidas pelo servidor). |
| `DEFAULT_COUNTRY` | Não (`BR`) | País padrão usado na consulta de provedores de streaming. |
| `TMDB_API_KEY` | **Opcional** | Chave TMDB v3 caso queira enriquecimento extra além das fontes gratuitas. |
| `VITE_API_BASE_URL` | Só se web e API estiverem em domínios separados | URL pública da API usada no build de `apps/web` (ex.: `https://api.seu-dominio.com`). Se servidos juntos no mesmo container, pode ficar vazia (`'/api'`). |

### Opção A — Deploy com Docker / Render (`render.yaml`)
1. Suba o repositório para o GitHub (incluindo o `package-lock.json` gerado pelo `npm install` para que os workflows de CI/Actions com `npm ci` funcionem).
2. No painel do **Render**, escolha **New -> Blueprint** e aponte para o repositório (ele lerá `render.yaml`).
   - O `render.yaml` configura o container `Dockerfile` com disco persistente montado em `/data` (`DATABASE_URL=file:/data/watchbook.db`) e gera `JWT_SECRET` automaticamente.
   - Se preferir o plano gratuito do Render (sem disco persistente pago), remova a seção `disk` e configure `DATABASE_URL=libsql://...` + `DATABASE_AUTH_TOKEN` usando o plano gratuito do **Turso**.
3. Configure `CORS_ORIGINS` com a URL final do seu serviço (ex.: `https://watchbook.onrender.com`).

### Opção B — Build manual com Docker
```bash
docker build -t watchbook:latest .
docker run -d \
  -p 3000:3000 \
  -v watchbook_data:/data \
  -e JWT_SECRET="troque-por-um-segredo-seguro" \
  -e DATABASE_URL="file:/data/watchbook.db" \
  -e CORS_ORIGINS="https://seu-dominio.com" \
  watchbook:latest
```

### Instalação e Atualização Automática na Web (PWA)
- No navegador do computador ou celular (Chrome/Edge/Safari), acesse a URL publicada e clique em **Instalar aplicativo** / **Adicionar à tela inicial**.
- O `vite-plugin-pwa` registra o Service Worker automaticamente apenas na versão web (`!Capacitor.isNativePlatform()`). Sempre que você fizer um novo deploy do site, o PWA atualiza os assets automaticamente em segundo plano na próxima abertura.

---

## 3. Empacotamento e Publicação na Google Play Store (`.aab`)

### Por que compilar o `.aab` via GitHub Actions (`.github/workflows/android-release.yml`)?
O projeto usa **Capacitor 8** (`appId: app.watchbook.couple`, `apps/web/android/`) mirando Android API 36. Para compilar o arquivo `.aab` exigido pela Play Store é necessário **JDK 21** + **Android SDK** (Gradle). Como máquinas Windows de desenvolvimento frequentemente possuem apenas JRE 8 sem Android SDK instalado, o workflow `.github/workflows/android-release.yml` automatiza todo o build em `ubuntu-latest` com Temurin JDK 21 e Android SDK.

### Passo 1 — Gerar a Upload Keystore (uma única vez)
Em qualquer máquina com `keytool` (JDK 17/21):
```bash
keytool -genkeypair -v \
  -keystore watchbook-upload.jks \
  -alias watchbook \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
```
Guarde o arquivo `watchbook-upload.jks` e as senhas em local seguro (gerenciador de senhas). **Se perder a keystore**, será necessário solicitar reset de chave no Google Play Console.

Converta a keystore para Base64 para colocar nos secrets do GitHub:
- **Linux / macOS:** `base64 -w 0 watchbook-upload.jks`
- **PowerShell (Windows):** `[Convert]::ToBase64String([IO.File]::ReadAllBytes("watchbook-upload.jks")) | Set-Clipboard`

### Passo 2 — Configurar Secrets no GitHub
Em **Settings -> Secrets and variables -> Actions** do repositório no GitHub, cadastre:
- `ANDROID_KEYSTORE_BASE64`: conteúdo Base64 da `.jks`
- `ANDROID_KEYSTORE_PASSWORD`: senha da keystore
- `ANDROID_KEY_ALIAS`: alias da chave (ex.: `watchbook`)
- `ANDROID_KEY_PASSWORD`: senha da chave
- `VITE_API_BASE_URL` (Secret ou Variable): URL HTTPS pública da sua API em produção (ex.: `https://watchbook.onrender.com`)

### Passo 3 — Gerar o `.aab` assinado
1. No GitHub, abra **Actions -> Android Release (.aab) -> Run workflow** (ou crie uma tag `git tag v1.0.0 && git push origin v1.0.0`).
2. O workflow executa:
   - `npm ci`
   - `npm run build -w @watchbook/shared`
   - `npm run build:capacitor -w @watchbook/web` (com `BUILD_TARGET=capacitor` e `VITE_API_BASE_URL`)
   - `npm run cap:sync -w @watchbook/web`
   - `./gradlew bundleRelease` dentro de `apps/web/android` (assinando com a keystore dos Secrets)
3. Baixe o artefato `watchbook-android-aab` (`app-release.aab`) gerado pelo workflow.

> **Compilação local (caso instale JDK 21 + Android SDK no seu PC):**
> ```bash
> npm run build -w @watchbook/shared
> npm run build:capacitor -w @watchbook/web
> npm run cap:sync -w @watchbook/web
> cd apps/web/android
> ./gradlew bundleRelease
> ```

### Passo 4 — Checklist no Google Play Console
1. **Identificador do app:** `app.watchbook.couple` (`Watchbook`).
2. **Ícones adaptativos & splash:** confira os assets gerados em `apps/web/android/app/src/main/res/` antes da submissão pública.
3. **Política de Privacidade (obrigatório):** hospede uma página simples (ex.: rota estática no seu site) informando os dados armazenados (e-mail, nome de exibição, lista de filmes/séries compartilhada).
4. **Segurança dos Dados (Data Safety):** declare coleta de conta (e-mail/nome) e dados de app sincronizados (watchlist do usuário), com criptografia em trânsito (HTTPS) e opção de exclusão de conta/dados.
5. **Escolha a trilha correta:**
   - **Internal Testing (Testes Internos — recomendado para o casal):** adicione o seu e-mail e o da sua namorada na lista de testadores e envie o `.aab`. **Não exige revisão de 14 dias** — vocês dois já instalam e atualizam diretamente pela Play Store em minutos.
   - **Production (Produção pública):** para contas pessoais do Google Play criadas após nov/2023, o Google exige primeiro um **Teste Fechado com pelo menos 12 testadores inscritos por 14 dias consecutivos** antes de liberar a solicitação de acesso à Produção.

### Passo 5 — Como lançar atualizações do aplicativo Android
- **Mudanças apenas no servidor/API ou nas fontes de episódios/provedores:** basta fazer deploy do backend (`apps/server`); o app instalado já reflete imediatamente.
- **Mudanças na interface/código do app:**
  1. Incremente `versionCode` (inteiro: `1 -> 2 -> 3`) e `versionName` (ex.: `"1.0.0" -> "1.0.1"`) em `apps/web/android/app/build.gradle`.
  2. Faça commit/push e rode novamente o workflow **Android Release (.aab)**.
  3. Faça upload do novo `app-release.aab` na trilha desejada do Play Console.
