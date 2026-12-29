import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Hono } from 'hono';
import type { Clock } from './clock.js';
import { loadConfig, type ServerConfig } from './config.js';
import { createCoreApp } from './coreApp.js';
import type { DbClient } from './db/types.js';
import type { HttpFetch } from './providers/http.js';

export interface CreateAppOptions {
  db: DbClient;
  clock?: Clock;
  httpFetch?: HttpFetch;
  config?: Partial<ServerConfig>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
};

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

export function createApp(options: CreateAppOptions): Hono {
  const config = loadConfig(options.config);
  const app = createCoreApp({
    db: options.db,
    clock: options.clock,
    httpFetch: options.httpFetch,
    config: {
      jwtSecret: config.jwtSecret,
      corsOrigins: config.corsOrigins,
      defaultCountry: config.defaultCountry,
      tmdbApiKey: config.tmdbApiKey,
      geminiApiKey: config.geminiApiKey,
      geminiModel: config.geminiModel,
      openaiApiKey: config.openaiApiKey,
      openaiModel: config.openaiModel,
      aiTimeoutMs: config.aiTimeoutMs,
      providerTimeoutMs: config.providerTimeoutMs,
      addEnrichTimeoutMs: config.addEnrichTimeoutMs,
      enableSse: true,
    },
  });

  // Optional static serving of apps/web/dist when present (Node/Docker runtime)
  const webDistDir = path.resolve(config.webDistDir);
  const indexHtmlPath = path.join(webDistDir, 'index.html');

  if (config.serveStatic && fs.existsSync(indexHtmlPath)) {
    app.get('*', async (c) => {
      const reqPath = c.req.path;
      const relPath = reqPath.replace(/^\/+/, '');
      const candidate =
        relPath === '' ? indexHtmlPath : path.resolve(webDistDir, relPath);

      const isInsideWebDist =
        candidate === webDistDir ||
        candidate.startsWith(webDistDir + path.sep);

      if (isInsideWebDist) {
        try {
          const stat = await fsp.stat(candidate);
          if (stat.isFile()) {
            const bytes = await fsp.readFile(candidate);
            return new Response(bytes, {
              status: 200,
              headers: {
                'Content-Type': getMimeType(candidate),
              },
            });
          }
        } catch {
          // Fall through to SPA index fallback if non-asset path
        }
      }

      if (!path.extname(reqPath)) {
        const html = await fsp.readFile(indexHtmlPath);
        return new Response(html, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
          },
        });
      }

      return c.text('Not Found', 404);
    });
  }

  return app;
}
