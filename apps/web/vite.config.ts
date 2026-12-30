import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function readLatestAppVersion(): string {
  try {
    const raw = readFileSync(
      resolve(__dirname, 'src/data/changelog.json'),
      'utf8',
    );
    const parsed = JSON.parse(raw) as Array<{ version?: string }>;
    const version = parsed[0]?.version?.trim();
    if (version) return version;
  } catch {
    // Fallback below
  }
  return '0.1.0';
}

function createBuildVersion(): {
  version: string;
  buildId: string;
  builtAt: string;
} {
  const version = readLatestAppVersion();
  const builtAt = new Date().toISOString();
  const shortRandom = Math.random().toString(36).slice(2, 8);
  const compactTs = builtAt.replace(/[-:T.Z]/g, '').slice(0, 14);
  return {
    version,
    buildId: `${compactTs}-${shortRandom}`,
    builtAt,
  };
}

function versionManifestPlugin(version: {
  version: string;
  buildId: string;
  builtAt: string;
}): Plugin {
  const payload = JSON.stringify(version, null, 2);

  return {
    name: 'watchbook-version-manifest',
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.end(payload);
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: payload,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isCapacitor =
    mode === 'capacitor' || process.env.BUILD_TARGET === 'capacitor';
  const buildVersion = createBuildVersion();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(buildVersion.version),
      __APP_BUILD_ID__: JSON.stringify(buildVersion.buildId),
      __APP_BUILT_AT__: JSON.stringify(buildVersion.builtAt),
    },
    plugins: [
      react(),
      tailwindcss(),
      versionManifestPlugin(buildVersion),
      ...(!isCapacitor
        ? [
            VitePWA({
              registerType: 'prompt',
              injectRegister: false,
              includeAssets: [
                'icon.svg',
                'icon-192.png',
                'icon-512.png',
                'apple-touch-icon.png',
              ],
              manifest: {
                name: 'Watchbook',
                short_name: 'Watchbook',
                description:
                  'Personal and shared watchlists, watch schedule, episode tracker, and regional streaming guide.',
                theme_color: '#06090f',
                background_color: '#06090f',
                display: 'standalone',
                start_url: '/',
                icons: [
                  {
                    src: '/icon-192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any maskable',
                  },
                  {
                    src: '/icon-512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any maskable',
                  },
                  {
                    src: '/icon.svg',
                    sizes: 'any',
                    type: 'image/svg+xml',
                    purpose: 'any',
                  },
                ],
              },
              workbox: {
                skipWaiting: false,
                clientsClaim: true,
                cleanupOutdatedCaches: true,
                globPatterns: ['**/*.{js,css,svg,png,ico,woff2}'],
                globIgnores: ['**/version.json', '**/_headers', '**/index.html'],
                // Cloudflare Workers Static Assets redirects /index.html -> / (307).
                // Disabling navigateFallback and using NetworkFirst for navigations
                // avoids Workbox returning a redirected Response on cache miss,
                // keeps HTML fresh on every load, and preserves offline launch.
                navigateFallback: null,
                runtimeCaching: [
                  {
                    urlPattern: ({ url }) =>
                      url.pathname.startsWith('/api/') ||
                      url.pathname === '/version.json',
                    handler: 'NetworkOnly',
                  },
                  {
                    urlPattern: ({ request, url }) =>
                      request.mode === 'navigate' &&
                      !url.pathname.startsWith('/api/') &&
                      url.pathname !== '/version.json',
                    handler: 'NetworkFirst',
                    options: {
                      cacheName: 'watchbook-pages',
                      networkTimeoutSeconds: 4,
                      cacheableResponse: {
                        statuses: [200],
                      },
                    },
                  },
                ],
              },
            }),
          ]
        : []),
    ],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: true,
    },
  };
});
