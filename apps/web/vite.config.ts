import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function createBuildVersion(): { buildId: string; builtAt: string } {
  const builtAt = new Date().toISOString();
  const shortRandom = Math.random().toString(36).slice(2, 8);
  const compactTs = builtAt.replace(/[-:T.Z]/g, '').slice(0, 14);
  return {
    buildId: `${compactTs}-${shortRandom}`,
    builtAt,
  };
}

function versionManifestPlugin(version: {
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
              registerType: 'autoUpdate',
              injectRegister: false,
              includeAssets: [
                'icon.svg',
                'icon-192.png',
                'icon-512.png',
                'apple-touch-icon.png',
              ],
              manifest: {
                name: 'Watchbook — Couple Watchlist',
                short_name: 'Watchbook',
                description:
                  'Shared couple watchlist, episode tracker, and regional streaming guide.',
                theme_color: '#0d0f14',
                background_color: '#0d0f14',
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
                skipWaiting: true,
                clientsClaim: true,
                cleanupOutdatedCaches: true,
                globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
                globIgnores: ['**/version.json', '**/_headers'],
                navigateFallback: '/index.html',
                navigateFallbackDenylist: [/^\/api\//, /^\/version\.json$/],
                runtimeCaching: [
                  {
                    urlPattern: ({ url }) =>
                      url.pathname.startsWith('/api/') ||
                      url.pathname === '/version.json',
                    handler: 'NetworkOnly',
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
