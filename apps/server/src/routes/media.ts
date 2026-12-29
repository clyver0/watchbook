import type { DbClient } from '../db/types.js';
import {
  AiParseFiltersRequestSchema,
  MediaAwardFilterSchema,
  MediaDiscoverSortSchema,
  MediaPersonRoleSchema,
  MediaSearchTypeSchema,
  MediaTypeSchema,
  type MediaAwardFilter,
  type MediaPersonRole,
} from '@watchbook/shared';
import { Hono } from 'hono';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import { parseAiFilters } from '../providers/aiFilter.js';
import { discoverMedia, getMediaDetails } from '../providers/discover.js';
import type { HttpFetch } from '../providers/http.js';
import {
  searchMediaWithPeople,
  searchPeopleProfiles,
} from '../providers/search.js';

function parseOptionalInt(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) ? n : undefined;
}

function parseOptionalFloat(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const n = Number.parseFloat(raw.trim());
  return Number.isFinite(n) ? n : undefined;
}

function parseCommaList(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function createMediaRoutes(deps: {
  db: DbClient;
  jwtSecret: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
  tmdbApiKey?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  aiTimeoutMs?: number;
}): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(deps.db, deps.jwtSecret);

  router.use('*', requireAuth);

  router.get('/search', async (c) => {
    const query = (c.req.query('q') ?? '').trim();
    const rawType = c.req.query('type') ?? 'all';
    const parsedType = MediaSearchTypeSchema.safeParse(rawType);
    if (!parsedType.success) {
      return c.json(
        { error: 'Invalid media search type', code: 'VALIDATION_ERROR' },
        400,
      );
    }

    if (!query) {
      return c.json({
        query: '',
        type: parsedType.data,
        results: [],
        people: [],
      });
    }

    const { results, people } = await searchMediaWithPeople({
      query,
      type: parsedType.data,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.timeoutMs,
    });

    return c.json({
      query,
      type: parsedType.data,
      results,
      people,
    });
  });

  router.get('/people', async (c) => {
    const query = (c.req.query('q') ?? '').trim().slice(0, 100);
    if (query.length < 2) {
      return c.json({ query, people: [] });
    }
    const rawLimit = parseOptionalInt(c.req.query('limit')) ?? 8;
    const limit = Math.max(1, Math.min(12, rawLimit));

    const people = await searchPeopleProfiles({
      query,
      limit,
      tmdbApiKey: deps.tmdbApiKey,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.timeoutMs,
    });

    return c.json({ query, people });
  });

  router.get('/discover', async (c) => {
    const rawType = c.req.query('type') ?? 'all';
    const parsedType = MediaSearchTypeSchema.safeParse(rawType);
    if (!parsedType.success) {
      return c.json(
        { error: 'Invalid media type', code: 'VALIDATION_ERROR' },
        400,
      );
    }

    const rawSort = c.req.query('sort') ?? 'popular';
    const parsedSort = MediaDiscoverSortSchema.safeParse(rawSort);
    if (!parsedSort.success) {
      return c.json(
        { error: 'Invalid sort option', code: 'VALIDATION_ERROR' },
        400,
      );
    }

    const rawPersonRole = (c.req.query('personRole') ?? '').trim();
    let personRole: MediaPersonRole | undefined;
    if (rawPersonRole) {
      const parsedRole = MediaPersonRoleSchema.safeParse(rawPersonRole);
      if (!parsedRole.success) {
        return c.json(
          { error: 'Invalid person role', code: 'VALIDATION_ERROR' },
          400,
        );
      }
      personRole = parsedRole.data;
    }

    const rawAward = (c.req.query('award') ?? '').trim();
    let award: MediaAwardFilter | undefined;
    if (rawAward) {
      const parsedAward = MediaAwardFilterSchema.safeParse(rawAward);
      if (!parsedAward.success) {
        return c.json(
          { error: 'Invalid award filter', code: 'VALIDATION_ERROR' },
          400,
        );
      }
      award = parsedAward.data;
    }

    const query = (c.req.query('q') ?? '').trim().slice(0, 200) || undefined;
    const genres = parseCommaList(c.req.query('genres')).slice(0, 10);
    const excludeGenres = parseCommaList(c.req.query('excludeGenres')).slice(0, 10);
    const person = (c.req.query('person') ?? '').trim().slice(0, 100) || undefined;
    const people = parseCommaList(c.req.query('people'))
      .map((p) => p.slice(0, 100))
      .slice(0, 5);

    const yearFrom = parseOptionalInt(c.req.query('yearFrom'));
    const yearTo = parseOptionalInt(c.req.query('yearTo'));
    const minRating = parseOptionalFloat(c.req.query('minRating'));
    const minRuntime = parseOptionalInt(c.req.query('minRuntime'));
    const maxRuntime = parseOptionalInt(c.req.query('maxRuntime'));
    const country = (c.req.query('country') ?? '').trim().slice(0, 80) || undefined;
    const rawPage = parseOptionalInt(c.req.query('page')) ?? 1;
    const page = Math.max(1, Math.min(20, rawPage));
    const pageSize = parseOptionalInt(c.req.query('pageSize')) ?? 36;

    const response = await discoverMedia({
      query,
      type: parsedType.data,
      genres,
      excludeGenres,
      person,
      people: people.length > 0 ? people : undefined,
      personRole,
      award,
      yearFrom,
      yearTo,
      minRating,
      minRuntime,
      maxRuntime,
      country,
      sort: parsedSort.data,
      page,
      pageSize,
      tmdbApiKey: deps.tmdbApiKey,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.timeoutMs,
    });

    return c.json(response);
  });

  router.post('/ai-parse-filters', async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(
        { error: 'Invalid JSON body', code: 'VALIDATION_ERROR' },
        400,
      );
    }

    const parsed = AiParseFiltersRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid AI filter parse request',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const result = await parseAiFilters(parsed.data, {
      httpFetch: deps.httpFetch,
      geminiApiKey: deps.geminiApiKey,
      geminiModel: deps.geminiModel,
      openaiApiKey: deps.openaiApiKey,
      openaiModel: deps.openaiModel,
      aiTimeoutMs: deps.aiTimeoutMs,
    });

    return c.json(result);
  });

  router.get('/details/:type/:imdbId', async (c) => {
    const parsedType = MediaTypeSchema.safeParse(c.req.param('type'));
    if (!parsedType.success) {
      return c.json(
        { error: 'Invalid media type', code: 'VALIDATION_ERROR' },
        400,
      );
    }
    const imdbId = c.req.param('imdbId').trim();
    const tmdbId = parseOptionalInt(c.req.query('tmdbId'));
    const details = await getMediaDetails({
      mediaType: parsedType.data,
      imdbId,
      tmdbId,
      tmdbApiKey: deps.tmdbApiKey,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.timeoutMs,
    });
    if (!details) {
      return c.json({ error: 'Title details not found', code: 'NOT_FOUND' }, 404);
    }
    return c.json({ item: details });
  });

  return router;
}
