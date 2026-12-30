import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createSystemClock, type Clock } from './clock.js';
import type { DbClient } from './db/types.js';
import type { HttpFetch } from './providers/http.js';
import { createAuthRoutes } from './routes/auth.js';
import { createMediaRoutes } from './routes/media.js';
import { createSyncRoutes } from './routes/sync.js';
import { createTeamsRoutes } from './routes/teams.js';
import { createWatchlistRoutes } from './routes/watchlist.js';
import { SyncHub } from './sync/hub.js';

export interface CoreAppConfig {
  jwtSecret: string;
  corsOrigins: string[];
  defaultCountry: string;
  tmdbApiKey?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  aiTimeoutMs?: number;
  providerTimeoutMs: number;
  addEnrichTimeoutMs: number;
  enableSse?: boolean;
}

export interface CreateCoreAppOptions {
  db: DbClient;
  clock?: Clock;
  httpFetch?: HttpFetch;
  config: CoreAppConfig;
}

export function createCoreApp(options: CreateCoreAppOptions): Hono {
  const { config } = options;
  const clock = options.clock ?? createSystemClock();
  const httpFetch = options.httpFetch ?? globalThis.fetch.bind(globalThis);
  const hub = new SyncHub(clock);

  const app = new Hono();

  const allowedOrigins = Array.from(
    new Set([
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
      ...config.corsOrigins,
    ]),
  );

  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return '*';
        if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          return origin;
        }
        return undefined;
      },
      allowHeaders: ['Authorization', 'Content-Type', 'X-Team-Id'],
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  // Health endpoints
  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/api/health', (c) => c.json({ ok: true }));

  // API routes
  app.route(
    '/api/auth',
    createAuthRoutes({
      db: options.db,
      clock,
      jwtSecret: config.jwtSecret,
      defaultCountry: config.defaultCountry,
    }),
  );

  app.route(
    '/api/teams',
    createTeamsRoutes({
      db: options.db,
      clock,
      jwtSecret: config.jwtSecret,
      defaultCountry: config.defaultCountry,
      hub,
    }),
  );

  app.route(
    '/api/watchlist',
    createWatchlistRoutes({
      db: options.db,
      clock,
      jwtSecret: config.jwtSecret,
      defaultCountry: config.defaultCountry,
      httpFetch,
      providerTimeoutMs: config.providerTimeoutMs,
      addEnrichTimeoutMs: config.addEnrichTimeoutMs,
      tmdbApiKey: config.tmdbApiKey,
      hub,
    }),
  );

  app.route(
    '/api/media',
    createMediaRoutes({
      db: options.db,
      jwtSecret: config.jwtSecret,
      httpFetch,
      timeoutMs: config.providerTimeoutMs,
      tmdbApiKey: config.tmdbApiKey,
      geminiApiKey: config.geminiApiKey,
      geminiModel: config.geminiModel,
      openaiApiKey: config.openaiApiKey,
      openaiModel: config.openaiModel,
      aiTimeoutMs: config.aiTimeoutMs,
    }),
  );

  app.route(
    '/api/sync',
    createSyncRoutes({
      db: options.db,
      jwtSecret: config.jwtSecret,
      hub,
      enableSse: config.enableSse ?? true,
    }),
  );

  // Unknown /api/* routes return 404 JSON
  app.all('/api/*', (c) =>
    c.json({ error: 'Not found', code: 'NOT_FOUND' }, 404),
  );

  app.onError((err, c) => {
    console.error('Unhandled server error:', err);
    return c.json(
      { error: 'Internal server error', code: 'INTERNAL_ERROR' },
      500,
    );
  });

  return app;
}
