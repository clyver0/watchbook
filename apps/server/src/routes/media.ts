import type { DbClient } from '../db/types.js';
import {
  MediaDiscoverSortSchema,
  MediaSearchTypeSchema,
  MediaTypeSchema,
} from '@watchbook/shared';
import { Hono } from 'hono';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import { discoverMedia, getMediaDetails } from '../providers/discover.js';
import type { HttpFetch } from '../providers/http.js';
import { searchMedia } from '../providers/search.js';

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

export function createMediaRoutes(deps: {
  db: DbClient;
  jwtSecret: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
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
      });
    }

    const results = await searchMedia({
      query,
      type: parsedType.data,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.timeoutMs,
    });

    return c.json({
      query,
      type: parsedType.data,
      results,
    });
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

    const query = (c.req.query('q') ?? '').trim() || undefined;
    const rawGenres = (c.req.query('genres') ?? '').trim();
    const genres = rawGenres
      ? rawGenres
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean)
      : [];

    const yearFrom = parseOptionalInt(c.req.query('yearFrom'));
    const yearTo = parseOptionalInt(c.req.query('yearTo'));
    const minRating = parseOptionalFloat(c.req.query('minRating'));
    const maxRuntime = parseOptionalInt(c.req.query('maxRuntime'));
    const country = (c.req.query('country') ?? '').trim() || undefined;
    const page = parseOptionalInt(c.req.query('page')) ?? 1;
    const pageSize = parseOptionalInt(c.req.query('pageSize')) ?? 36;

    const response = await discoverMedia({
      query,
      type: parsedType.data,
      genres,
      yearFrom,
      yearTo,
      minRating,
      maxRuntime,
      country,
      sort: parsedSort.data,
      page,
      pageSize,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.timeoutMs,
    });

    return c.json(response);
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
    const details = await getMediaDetails({
      mediaType: parsedType.data,
      imdbId,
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
