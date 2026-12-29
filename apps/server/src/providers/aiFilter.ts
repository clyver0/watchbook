import {
  ALLOWED_DISCOVER_GENRES,
  AiParsedFiltersSchema,
  MediaAwardFilterSchema,
  MediaDiscoverSortSchema,
  MediaPersonRoleSchema,
  MediaSearchTypeSchema,
  buildAiFilterChips,
  parseDeterministicFilters,
  type AiParseFiltersRequest,
  type AiParseFiltersResponse,
  type AiParsedFilters,
} from '@watchbook/shared';
import type { HttpFetch } from './http.js';

export interface AiFilterOptions {
  httpFetch: HttpFetch;
  geminiApiKey?: string;
  geminiModel?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  aiTimeoutMs?: number;
}

interface AiCacheEntry {
  expiresAt: number;
  response: AiParseFiltersResponse;
}

const AI_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_AI_CACHE_ENTRIES = 200;
const aiFilterCache = new Map<string, AiCacheEntry>();

const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_AI_TIMEOUT_MS = 3500;

const ALLOWED_GENRE_MAP = new Map<string, string>(
  ALLOWED_DISCOVER_GENRES.map((g) => [g.toLowerCase(), g]),
);

const SYSTEM_PROMPT = [
  'You are a bilingual (PT-BR and EN) media search filter parser for Watchbook.',
  'Convert the user natural-language query into a strict JSON object matching these exact fields:',
  '{',
  '  "mediaType": "all" | "movie" | "series" | null,',
  `  "genres": string[] (subset of ${JSON.stringify(ALLOWED_DISCOVER_GENRES)}),`,
  `  "excludeGenres": string[] (subset of ${JSON.stringify(ALLOWED_DISCOVER_GENRES)}),`,
  '  "person": string | null (actor, director, or writer name only),',
  '  "personRole": "any" | "director" | "cast" | "writer" | null,',
  '  "award": "any_award" | "oscar_winner" | "oscar_nominated" | "golden_globe" | "emmy" | "bafta" | "highly_awarded" | null,',
  '  "yearFrom": integer (1880-2100) | null,',
  '  "yearTo": integer (1880-2100) | null,',
  '  "minRating": number (0-10) | null,',
  '  "minRuntime": integer minutes (1-600) | null,',
  '  "maxRuntime": integer minutes (1-600) | null,',
  '  "country": string (English country name, e.g. "Brazil", "South Korea", "Japan", "United States") | null,',
  '  "sort": "popular" | "rating" | "newest" | "oldest" | "title" | "awards" | "runtime_asc" | "runtime_desc" | null,',
  '  "residualQuery": string (remaining title keywords not captured by structured filters, or "")',
  '}',
  'Rules:',
  '- Return ONLY valid JSON, no markdown or explanation.',
  '- Map Portuguese/English genre names strictly to the allowed English genre list.',
  '- Never put a genre in both genres and excludeGenres.',
  '- Use null/empty array when a field is not mentioned.',
].join('\n');

export function clearAiFilterCache(): void {
  aiFilterCache.clear();
}

function getCached(key: string): AiParseFiltersResponse | undefined {
  const entry = aiFilterCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    aiFilterCache.delete(key);
    return undefined;
  }
  // Refresh LRU order
  aiFilterCache.delete(key);
  aiFilterCache.set(key, entry);
  return entry.response;
}

function setCached(key: string, response: AiParseFiltersResponse): void {
  if (aiFilterCache.has(key)) {
    aiFilterCache.delete(key);
  } else if (aiFilterCache.size >= MAX_AI_CACHE_ENTRIES) {
    const oldestKey = aiFilterCache.keys().next().value;
    if (oldestKey) aiFilterCache.delete(oldestKey);
  }
  aiFilterCache.set(key, {
    expiresAt: Date.now() + AI_CACHE_TTL_MS,
    response,
  });
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1).trim();
  }
  return trimmed;
}

function sanitizeGenres(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const canonical = ALLOWED_GENRE_MAP.get(item.trim().toLowerCase());
    if (canonical && !out.includes(canonical)) {
      out.push(canonical);
      if (out.length >= 6) break;
    }
  }
  return out;
}

function sanitizeOptionalInt(
  raw: unknown,
  min: number,
  max: number,
): number | undefined {
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim()
        ? Number.parseInt(raw.trim(), 10)
        : Number.NaN;
  if (!Number.isFinite(num)) return undefined;
  const rounded = Math.round(num);
  if (rounded < min || rounded > max) return undefined;
  return rounded;
}

function sanitizeOptionalFloat(
  raw: unknown,
  min: number,
  max: number,
): number | undefined {
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim()
        ? Number.parseFloat(raw.trim().replace(',', '.'))
        : Number.NaN;
  if (!Number.isFinite(num) || num < min || num > max) return undefined;
  return Math.round(num * 10) / 10;
}

function sanitizeLlmPayload(raw: unknown): AiParsedFilters | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const excludeGenres = sanitizeGenres(obj.excludeGenres);
  const genres = sanitizeGenres(obj.genres).filter(
    (g) => !excludeGenres.includes(g),
  );

  const mediaTypeRes =
    typeof obj.mediaType === 'string'
      ? MediaSearchTypeSchema.safeParse(obj.mediaType.trim().toLowerCase())
      : null;
  const person =
    typeof obj.person === 'string' && obj.person.trim().length > 0
      ? obj.person.trim().slice(0, 80)
      : undefined;
  const personRoleRes =
    typeof obj.personRole === 'string'
      ? MediaPersonRoleSchema.safeParse(obj.personRole.trim().toLowerCase())
      : null;
  const awardRes =
    typeof obj.award === 'string'
      ? MediaAwardFilterSchema.safeParse(obj.award.trim().toLowerCase())
      : null;
  const sortRes =
    typeof obj.sort === 'string'
      ? MediaDiscoverSortSchema.safeParse(obj.sort.trim().toLowerCase())
      : null;
  const country =
    typeof obj.country === 'string' && obj.country.trim().length >= 2
      ? obj.country.trim().slice(0, 60)
      : undefined;
  const residualQuery =
    typeof obj.residualQuery === 'string'
      ? obj.residualQuery.trim().slice(0, 120)
      : '';

  let yearFrom = sanitizeOptionalInt(obj.yearFrom, 1880, 2100);
  let yearTo = sanitizeOptionalInt(obj.yearTo, 1880, 2100);
  if (yearFrom !== undefined && yearTo !== undefined && yearFrom > yearTo) {
    [yearFrom, yearTo] = [yearTo, yearFrom];
  }
  const minRating = sanitizeOptionalFloat(obj.minRating, 0, 10);
  let minRuntime = sanitizeOptionalInt(obj.minRuntime, 1, 600);
  let maxRuntime = sanitizeOptionalInt(obj.maxRuntime, 1, 600);
  if (minRuntime !== undefined && maxRuntime !== undefined && minRuntime > maxRuntime) {
    [minRuntime, maxRuntime] = [maxRuntime, minRuntime];
  }

  const candidate = {
    ...(mediaTypeRes?.success ? { mediaType: mediaTypeRes.data } : {}),
    genres,
    excludeGenres,
    ...(person ? { person } : {}),
    ...(person
      ? { personRole: personRoleRes?.success ? personRoleRes.data : 'any' }
      : {}),
    ...(awardRes?.success ? { award: awardRes.data } : {}),
    ...(yearFrom !== undefined ? { yearFrom } : {}),
    ...(yearTo !== undefined ? { yearTo } : {}),
    ...(minRating !== undefined ? { minRating } : {}),
    ...(minRuntime !== undefined ? { minRuntime } : {}),
    ...(maxRuntime !== undefined ? { maxRuntime } : {}),
    ...(country ? { country } : {}),
    ...(sortRes?.success ? { sort: sortRes.data } : {}),
    residualQuery,
  };

  const validated = AiParsedFiltersSchema.safeParse(candidate);
  return validated.success ? validated.data : null;
}

async function fetchJsonWithAbort<T>(
  httpFetch: HttpFetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  try {
    const res = await httpFetch(url, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`LLM upstream failed (${res.status})`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

interface OpenAiResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

async function callGemini(
  request: AiParseFiltersRequest,
  apiKey: string,
  model: string,
  httpFetch: HttpFetch,
  timeoutMs: number,
): Promise<AiParsedFilters | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const currentYear = new Date().getFullYear();
  const userPrompt = `Current year: ${currentYear}\nLocale: ${request.locale}\nCurrent tab type: ${request.currentType ?? 'all'}\nQuery: ${request.query}`;

  const data = await fetchJsonWithAbort<GeminiResponse>(
    httpFetch,
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    },
    timeoutMs,
  );

  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  const parsedJson = JSON.parse(stripJsonCodeFences(text)) as unknown;
  return sanitizeLlmPayload(parsedJson);
}

async function callOpenAi(
  request: AiParseFiltersRequest,
  apiKey: string,
  model: string,
  httpFetch: HttpFetch,
  timeoutMs: number,
): Promise<AiParsedFilters | null> {
  const url = 'https://api.openai.com/v1/chat/completions';
  const currentYear = new Date().getFullYear();
  const userPrompt = `Current year: ${currentYear}\nLocale: ${request.locale}\nCurrent tab type: ${request.currentType ?? 'all'}\nQuery: ${request.query}`;

  const data = await fetchJsonWithAbort<OpenAiResponse>(
    httpFetch,
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      }),
    },
    timeoutMs,
  );

  const text = data?.choices?.[0]?.message?.content;
  if (!text) return null;
  const parsedJson = JSON.parse(stripJsonCodeFences(text)) as unknown;
  return sanitizeLlmPayload(parsedJson);
}

export async function parseAiFilters(
  request: AiParseFiltersRequest,
  options: AiFilterOptions,
): Promise<AiParseFiltersResponse> {
  const geminiKey = options.geminiApiKey?.trim() || undefined;
  const openaiKey = options.openaiApiKey?.trim() || undefined;
  const provider: 'gemini' | 'openai' | undefined = geminiKey
    ? 'gemini'
    : openaiKey
      ? 'openai'
      : undefined;

  const cacheKey = `${provider ?? 'deterministic'}:${request.locale}:${request.currentType ?? 'all'}:${request.query.trim().toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return cached;
  }

  // Tier 1: deterministic parser (instant fallback)
  const deterministicFilters = parseDeterministicFilters(request.query);
  const deterministicResponse: AiParseFiltersResponse = {
    source: 'deterministic',
    filters: deterministicFilters,
    chips: buildAiFilterChips(deterministicFilters, request.locale),
  };

  if (!provider) {
    setCached(cacheKey, deterministicResponse);
    return deterministicResponse;
  }

  const timeoutMs = options.aiTimeoutMs ?? DEFAULT_AI_TIMEOUT_MS;

  try {
    const llmFilters =
      provider === 'gemini'
        ? await callGemini(
            request,
            geminiKey!,
            options.geminiModel?.trim() || DEFAULT_GEMINI_MODEL,
            options.httpFetch,
            timeoutMs,
          )
        : await callOpenAi(
            request,
            openaiKey!,
            options.openaiModel?.trim() || DEFAULT_OPENAI_MODEL,
            options.httpFetch,
            timeoutMs,
          );

    if (llmFilters) {
      const llmResponse: AiParseFiltersResponse = {
        source: 'llm',
        provider,
        filters: llmFilters,
        chips: buildAiFilterChips(llmFilters, request.locale),
      };
      setCached(cacheKey, llmResponse);
      return llmResponse;
    }
  } catch {
    // Silent fallback to Tier 1 deterministic parser
  }

  return deterministicResponse;
}
