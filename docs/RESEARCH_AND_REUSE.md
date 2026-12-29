# Watchbook — Research, Empirical Validation & OSS Reuse Traceability (R4)

This document records the pre-implementation internet and GitHub research, license & architecture audits, live empirical HTTP validation on Node `v22.12.0`, and open-source reuse decisions made for **Watchbook** (satisfies Requirement **R4** and the independent review traceability acceptance criterion).

---

## 1. Research Objective & Constraints

From `ORIGINAL_REQUEST.md` (R1–R4 & Follow-up):
- Build a shared couple's movie & series diary, progress tracker, and ordered watchlist queue with real-time episode schedules and regional "where to watch" streaming availability.
- Deliver both a **web app** and a **Play Store-ready mobile app** with accounts, login, and invite-based shared team sync.
- **Zero mandatory paid APIs**: prioritize free/public data ecosystems (specifically Stremio addons such as Cinemeta, TVMaze, JustWatch, etc.) over paid or API-key-gated services.
- **Reuse & adapt OSS** rather than reinventing protocols or UI primitives, while keeping licensing clean for future Web and Google Play Store distribution.
- **Host baseline verified locally**: `node v22.12.0`, `npm 10.9.0`, `git 2.47.1`, Java JRE `1.8.0_451` (no `javac`, no local Android SDK, no native C++ build toolchain required for CI/local Vitest runs).

---

## 2. Evaluated Full-Repository OSS Projects (Why Not Forked Directly)

| Repository | Stack | License | Assessment & Decision |
| :--- | :--- | :--- | :--- |
| [`IgnisDa/ryot`](https://github.com/IgnisDa/ryot) | Rust + Next.js + PostgreSQL | **GPL-3.0** | **Not forked.** Strong copyleft (GPL-3.0) complicates future commercial/Play Store packaging; broad multi-domain bloat (books, fitness, video games); requires TMDB API keys; heavy Rust/Postgres footprint for a couple's personal app. |
| [`FuzzyGrim/Yamtrack`](https://github.com/FuzzyGrim/Yamtrack) | Django + HTMX + SQLite/Postgres | **AGPL-3.0** | **Not forked.** Network copyleft (AGPL-3.0); server-rendered web-only architecture with no Capacitor/Play Store mobile client; lacks native drag-and-drop shared couple queue model. |
| [`sbondCo/Watcharr`](https://github.com/sbondCo/Watcharr) | Go + SvelteKit + SQLite | **GPL-3.0** | **Not forked.** GPL-3.0 copyleft; tightly coupled to TMDB API key configuration; web-only with no Play Store mobile packaging. |
| [`bonukai/MediaTracker`](https://github.com/bonukai/MediaTracker) | Node/TypeScript + SQLite | **MIT** | **Not forked, patterns adapted.** Permissive MIT license, but largely inactive since ~2024, TMDB-coupled, and carries multi-media bloat (books/audiobooks/games). **Reused/adapted:** SQLite media metadata cache and episode-tracking schema modeling patterns. |
| [`leepeuker/movary`](https://github.com/leepeuker/movary) | PHP + MySQL | **MIT** | **Not forked.** Movies-only (no TV series next-episode tracking) and PHP stack misaligned with unified TypeScript + Capacitor architecture. |
| [`DonutWare/Fladder`](https://github.com/DonutWare/Fladder) | Flutter (Dart) | **GPL-3.0** | **Not forked.** GPL-3.0 copyleft and coupled specifically to Jellyfin media servers rather than a standalone shared diary & streaming-availability queue. |
| [`michaldrabik/showly-2.0`](https://github.com/michaldrabik/showly-2.0) | Kotlin (Android) | **GPL-3.0** | **Not forked.** GPL-3.0 copyleft, Android-only (no desktop web app), and lacks invite-based couple real-time shared queue sync. |
| `Stremio/stremio-web` | React/JS | **GPL-2.0** | **Not forked.** GPL-2.0 copyleft media player UI; instead, we consume the **MIT-licensed Stremio addon JSON protocol** directly. |

---

## 3. Free Media, Episode & Watch-Provider Ecosystem (Empirical Node 22 Validation)

All upstream data providers were tested directly via live Node `v22.12.0` `fetch` probes prior to architecture lock to verify zero-key operation, response structure, CORS behavior, and latency.

| Provider / Source | Endpoint Pattern | Auth / Key | CORS | Empirical Node 22 `fetch` Result | Role in Watchbook |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Stremio Cinemeta** (`Stremio/stremio-official-addons`, MIT) | `https://v3-cinemeta.strem.io/catalog/{movie\|series}/top/search={q}.json`<br>`https://v3-cinemeta.strem.io/meta/{type}/{imdbId}.json` | **None** | `*` | **`200 OK` in `12–18ms`**; returns IMDb IDs, titles, years, posters, descriptions, and `videos[]` episode release timestamps. | **Primary search** (movies & series) and **fallback episode metadata** when TVMaze lacks an entry. |
| **TVMaze Public API** | `https://api.tvmaze.com/lookup/shows?imdb={imdbId}`<br>`https://api.tvmaze.com/shows/{id}?embed[]=nextepisode&embed[]=previousepisode`<br>`https://api.tvmaze.com/search/shows?q={q}` | **None** | `*` | **`200 OK` in `234–899ms`** (rate limit ~20 req/10s); returns live `status` (`Running`/`Ended`), `nextepisode` (`airdate`, `airtime`, `airstamp`, `season`, `number`, `name`), and `previousepisode`. | **Primary real-time next-episode tracker** for series; `tvmaze_id` cached per series to minimize lookup calls. |
| **JustWatch Public GraphQL** (pattern adapted from MIT `anthonyfranc/simple-justwatch-js` & ISC `rleroi/Stremio-Streaming-Catalogs-Addon`) | `https://apis.justwatch.com/graphql` (`GetSearchTitles` query) | **None** | `null` (**must proxy via backend**) | **`200 OK` in `239–299ms`** for `BR/pt`: `Inception` -> 17 offers, `Severance` -> 10 offers, `Daredevil: Born Again` -> Disney Plus, `Cidade de Deus` -> Netflix / HBO Max / Globoplay. | **Primary regional "where to watch" source** (proxied server-side); matched strictly on `externalIds.imdbId`, deduped by `(shortName, monetizationType)`, cached **12 hours**. |
| **Stremio WatchHub** | `https://watchhub.strem.io/stream/{type}/{id}.json` | **None** | `*` | **`200 OK` in `12–56ms`**; returns regional provider streams geolocated by requester IP. | **Fallback watch-provider source** when JustWatch returns no matched offers or is unreachable, paired with a separate `fallbackSearchUrl` link. |
| **IMDb Suggestion API** | `https://v3.sg.media-imdb.com/suggestion/x/{q}.json` | **None** | Server-side | **`200 OK` in ~`205ms`**; returns IMDb IDs, title types, years, and poster thumbnails. | **Server-side search fallback** when Cinemeta search is empty or unavailable. |
| **TMDB v3 API** (Optional) | `https://api.themoviedb.org/3/...` | Optional `TMDB_API_KEY` | `*` | Standard REST API; **never required** by any Watchbook workflow. | **Optional enrichment** when an administrator configures `TMDB_API_KEY` in environment variables. |

### Key Protocol & Integrity Decisions Derived from Validation
1. **Backend Proxy for JustWatch:** Because `https://apis.justwatch.com/graphql` returns `CORS: null`, browser and Capacitor WebView clients cannot call it reliably without CORS failures. Proxying all metadata/provider lookups through `apps/server` also enables shared couple caching in `media_cache` and rate-limit protection.
2. **Strict IMDb ID Matching & Deduplication:** JustWatch `GetSearchTitles` can return similarly named titles; Watchbook matches strictly on `node.content.externalIds.imdbId === targetImdbId` and deduplicates offers by `(package.shortName, monetizationType)`.
3. **Resilient Daily Check Rollover:** `media_cache` stores `last_checked_date` (`YYYY-MM-DD`) and `providers_fetched_at`. Opening the app on a new local date (`last_checked_date < clientToday`) triggers a bounded `Promise.allSettled` refresh (concurrency `4`, per-request timeout `5000ms`). Partial upstream failures preserve cached data flagged `stale: true` without failing the refresh batch.

---

## 4. Unified Web + Mobile & Sync Packages Reused (Permissive MIT / ISC)

| Layer | Reused OSS Packages | License | Rationale |
| :--- | :--- | :--- | :--- |
| **Frontend & PWA** | `react`, `react-dom`, `vite`, `tailwindcss`, `vite-plugin-pwa`, `@tanstack/react-query`, `@dnd-kit/core`, `@dnd-kit/sortable`, `lucide-react`, `date-fns` | **MIT / ISC** | Single responsive React codebase powers desktop/mobile web (PWA auto-updates) and native Android shell. `@dnd-kit` gives accessible pointer/touch/keyboard queue reordering; `vite-plugin-pwa` is cleanly disabled when `BUILD_TARGET=capacitor`. |
| **Mobile Packaging** | `@capacitor/core@^8`, `@capacitor/cli@^8`, `@capacitor/android@^8`, `@capacitor/app@^8`, `@capacitor/preferences@^8` | **MIT** | **Pinned to v8** specifically for Node `v22.12.0` compatibility (Capacitor 9 requires Node 24+), targeting Android API 36. `@capacitor/app` triggers daily refresh on resume (`appStateChange`), and `@capacitor/preferences` stores auth tokens, team ID, and runtime Server URL across Web and Android. |
| **Backend & Validation** | `hono`, `@hono/node-server`, `zod`, `jose`, `node:crypto` (`scrypt`) | **MIT** | Lightweight TypeScript HTTP + SSE server with zero-dependency `scrypt` password hashing (`timingSafeEqual`) and stateless `HS256` JWTs (`jose`). |
| **Database** | `@libsql/client` | **MIT** | Works with zero-config local SQLite (`file:./data/watchbook.db`), `:memory:` in Vitest acceptance tests, and cloud Turso (`libsql://...`) without native C++ `better-sqlite3` build toolchains on Windows or Node `--experimental-sqlite` flags. |

---

## 5. Acceptance Criterion Traceability Matrix

| Requirement / Criterion | Traceable Research Decision & Implementation |
| :--- | :--- |
| **R1 — Queue order, progress & manual reorder** | Dense `0..N-1` active positions in `watch_items` + `compactActivePositions`/`reorderActiveItems` in `@watchbook/shared` + `@dnd-kit/sortable` & accessible Move controls in `@watchbook/web`. |
| **R2 — Unified web + mobile + couple sync** | Single React UI wrapped with Capacitor 8 (`app.watchbook.couple`) + PWA + Hono invite/team API + short-lived ticket SSE (`GET /api/sync/stream`) + `409 VERSION_CONFLICT` recovery. |
| **R3 — Real-time daily episodes & watch providers** | TVMaze + Stremio Cinemeta (`videos[]`) + JustWatch GraphQL + Stremio WatchHub + optional TMDB v3, triggered on new day / app resume via `POST /api/watchlist/refresh-daily`. |
| **R4 — Prior research & OSS reuse** | Full evaluation of 7 OSS watchlist projects + empirical Node 22 validation of 5 free APIs + permissive MIT/ISC stack documented in this file. |
