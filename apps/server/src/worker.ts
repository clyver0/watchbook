import { createCoreApp } from './coreApp.js';
import { createD1Client, type D1DatabaseLike } from './db/d1.js';

export interface WorkerEnv {
  DB: D1DatabaseLike;
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
  JWT_SECRET: string;
  DEFAULT_COUNTRY?: string;
  CORS_ORIGINS?: string;
  TMDB_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  AI_TIMEOUT_MS?: string;
  ENABLE_SSE?: string;
}

function parseOrigins(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const isApiOrHealth =
      url.pathname.startsWith('/api/') ||
      url.pathname === '/api' ||
      url.pathname === '/health';

    if (!isApiOrHealth && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    const countryRaw = env.DEFAULT_COUNTRY?.trim().toUpperCase();
    const defaultCountry =
      countryRaw && /^[A-Z]{2}$/.test(countryRaw) ? countryRaw : 'BR';

    const corsOrigins = Array.from(
      new Set([url.origin, ...parseOrigins(env.CORS_ORIGINS)]),
    );

    const aiTimeoutRaw = Number(env.AI_TIMEOUT_MS);
    const aiTimeoutMs =
      Number.isFinite(aiTimeoutRaw) && aiTimeoutRaw > 0
        ? Math.round(aiTimeoutRaw)
        : 3500;

    const app = createCoreApp({
      db: createD1Client(env.DB),
      config: {
        jwtSecret:
          env.JWT_SECRET?.trim() ||
          'watchbook-dev-secret-change-me-in-production',
        corsOrigins,
        defaultCountry,
        tmdbApiKey: env.TMDB_API_KEY?.trim() || undefined,
        geminiApiKey: env.GEMINI_API_KEY?.trim() || undefined,
        geminiModel: env.GEMINI_MODEL?.trim() || undefined,
        openaiApiKey: env.OPENAI_API_KEY?.trim() || undefined,
        openaiModel: env.OPENAI_MODEL?.trim() || undefined,
        aiTimeoutMs,
        providerTimeoutMs: 5000,
        addEnrichTimeoutMs: 4000,
        enableSse: env.ENABLE_SSE === 'true',
      },
    });

    return app.fetch(request);
  },
};
