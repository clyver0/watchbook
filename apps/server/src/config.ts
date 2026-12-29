import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServerConfig {
  port: number;
  databaseUrl: string;
  databaseAuthToken?: string;
  jwtSecret: string;
  corsOrigins: string[];
  defaultCountry: string;
  tmdbApiKey?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  aiTimeoutMs: number;
  webDistDir: string;
  serveStatic: boolean;
  providerTimeoutMs: number;
  addEnrichTimeoutMs: number;
}

function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw) return ['http://localhost:5173'];
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

const defaultWebDistDir = fileURLToPath(
  new URL('../../web/dist', import.meta.url),
);

export function loadConfig(
  overrides: Partial<ServerConfig> = {},
): ServerConfig {
  const envPort = Number(process.env.PORT);
  const envAiTimeout = Number(process.env.AI_TIMEOUT_MS);
  const envCountry = process.env.DEFAULT_COUNTRY?.trim().toUpperCase();

  return {
    port:
      overrides.port ??
      (Number.isFinite(envPort) && envPort > 0 ? envPort : 3001),
    databaseUrl:
      overrides.databaseUrl ??
      process.env.DATABASE_URL ??
      'file:./data/watchbook.db',
    databaseAuthToken:
      overrides.databaseAuthToken ??
      (process.env.DATABASE_AUTH_TOKEN?.trim() || undefined),
    jwtSecret:
      overrides.jwtSecret ??
      process.env.JWT_SECRET ??
      'watchbook-dev-secret-change-me-in-production',
    corsOrigins:
      overrides.corsOrigins ?? parseCorsOrigins(process.env.CORS_ORIGINS),
    defaultCountry:
      overrides.defaultCountry ??
      (envCountry && /^[A-Z]{2}$/.test(envCountry) ? envCountry : 'BR'),
    tmdbApiKey:
      overrides.tmdbApiKey ?? (process.env.TMDB_API_KEY?.trim() || undefined),
    geminiApiKey:
      overrides.geminiApiKey ??
      (process.env.GEMINI_API_KEY?.trim() || undefined),
    geminiModel:
      overrides.geminiModel ??
      (process.env.GEMINI_MODEL?.trim() || undefined),
    openaiApiKey:
      overrides.openaiApiKey ??
      (process.env.OPENAI_API_KEY?.trim() || undefined),
    openaiModel:
      overrides.openaiModel ??
      (process.env.OPENAI_MODEL?.trim() || undefined),
    aiTimeoutMs:
      overrides.aiTimeoutMs ??
      (Number.isFinite(envAiTimeout) && envAiTimeout > 0
        ? Math.round(envAiTimeout)
        : 3500),
    webDistDir:
      overrides.webDistDir ??
      (process.env.WEB_DIST_DIR?.trim() || defaultWebDistDir),
    serveStatic:
      overrides.serveStatic ?? process.env.SERVE_STATIC !== 'false',
    providerTimeoutMs: overrides.providerTimeoutMs ?? 5000,
    addEnrichTimeoutMs: overrides.addEnrichTimeoutMs ?? 4000,
  };
}
