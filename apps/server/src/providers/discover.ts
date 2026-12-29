import type {
  MediaDiscoverResponse,
  MediaDiscoverSort,
  MediaSearchResult,
  MediaSearchType,
  MediaType,
} from '@watchbook/shared';
import { fetchJsonWithTimeout, type HttpFetch } from './http.js';
import {
  mapCinemetaMetaToResult,
  searchMedia,
  type CinemetaMetaRaw,
} from './search.js';

export const DISCOVER_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Biography',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Sport',
  'Thriller',
  'War',
  'Western',
  'Reality-TV',
  'Talk-Show',
  'Game-Show',
] as const;

const SERIES_ONLY_GENRES = new Set(['Reality-TV', 'Talk-Show', 'Game-Show']);

interface CinemetaCatalogResponse {
  metas?: CinemetaMetaRaw[];
}

interface CinemetaMetaDetailResponse {
  meta?: CinemetaMetaRaw;
}

interface CacheEntry {
  expiresAt: number;
  items: MediaSearchResult[];
}

const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const catalogCache = new Map<string, CacheEntry>();

export function clearDiscoverCache(): void {
  catalogCache.clear();
}

async function fetchCinemetaCatalogPage(params: {
  mediaType: MediaType;
  catalogId: 'top' | 'imdbRating' | 'year';
  genreOrYear?: string;
  skip: number;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaSearchResult[]> {
  const parts: string[] = [];
  if (params.genreOrYear) {
    parts.push(`genre=${encodeURIComponent(params.genreOrYear)}`);
  }
  if (params.skip > 0) {
    parts.push(`skip=${params.skip}`);
  }
  const extraPath = parts.length > 0 ? `/${parts.join('&')}` : '';
  const url = `https://v3-cinemeta.strem.io/catalog/${params.mediaType}/${params.catalogId}${extraPath}.json`;

  const now = Date.now();
  const cached = catalogCache.get(url);
  if (cached && cached.expiresAt > now) {
    return cached.items;
  }

  const data = await fetchJsonWithTimeout<CinemetaCatalogResponse>(
    params.httpFetch,
    url,
    {},
    params.timeoutMs,
  );
  const metas = Array.isArray(data?.metas) ? data.metas : [];
  const items: MediaSearchResult[] = [];
  for (const meta of metas) {
    const mapped = mapCinemetaMetaToResult(meta, params.mediaType, 'cinemeta');
    if (mapped) items.push(mapped);
  }

  if (catalogCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = catalogCache.keys().next().value;
    if (oldestKey) catalogCache.delete(oldestKey);
  }
  catalogCache.set(url, {
    expiresAt: now + CATALOG_CACHE_TTL_MS,
    items,
  });

  return items;
}

function dedupeCatalogItems(items: MediaSearchResult[]): MediaSearchResult[] {
  const seen = new Set<string>();
  const out: MediaSearchResult[] = [];
  for (const item of items) {
    const key = item.externalIds.imdbId
      ? `${item.mediaType}:${item.externalIds.imdbId}`
      : `${item.mediaType}:${item.title.toLowerCase()}:${item.year ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function interleaveByType(
  movies: MediaSearchResult[],
  series: MediaSearchResult[],
): MediaSearchResult[] {
  const out: MediaSearchResult[] = [];
  const max = Math.max(movies.length, series.length);
  for (let i = 0; i < max; i += 1) {
    if (movies[i]) out.push(movies[i]!);
    if (series[i]) out.push(series[i]!);
  }
  return out;
}

function matchesFilters(
  item: MediaSearchResult,
  filters: {
    query?: string;
    genres: string[];
    yearFrom?: number;
    yearTo?: number;
    minRating?: number;
    maxRuntime?: number;
    country?: string;
  },
): boolean {
  if (filters.genres.length > 0) {
    const itemGenres = new Set((item.genres ?? []).map((g) => g.toLowerCase()));
    for (const wanted of filters.genres) {
      if (!itemGenres.has(wanted.toLowerCase())) {
        return false;
      }
    }
  }

  if (filters.yearFrom !== undefined) {
    if (item.year === undefined || item.year < filters.yearFrom) {
      return false;
    }
  }

  if (filters.yearTo !== undefined) {
    if (item.year === undefined || item.year > filters.yearTo) {
      return false;
    }
  }

  if (filters.minRating !== undefined && filters.minRating > 0) {
    if (item.imdbRating === undefined || item.imdbRating < filters.minRating) {
      return false;
    }
  }

  if (filters.maxRuntime !== undefined && filters.maxRuntime > 0) {
    if (
      item.runtimeMinutes === undefined ||
      item.runtimeMinutes > filters.maxRuntime
    ) {
      return false;
    }
  }

  if (filters.country) {
    const needle = filters.country.trim().toLowerCase();
    const itemCountry = (item.country ?? '').toLowerCase();
    if (!itemCountry.includes(needle)) {
      return false;
    }
  }

  if (filters.query) {
    const q = filters.query.trim().toLowerCase();
    if (q) {
      const haystack = [
        item.title,
        item.overview ?? '',
        ...(item.director ?? []),
        ...(item.cast ?? []),
        ...(item.genres ?? []),
        item.country ?? '',
      ]
        .join(' ')
        .toLowerCase();
      const tokens = q.split(/\s+/).filter(Boolean);
      if (!tokens.every((t) => haystack.includes(t))) {
        return false;
      }
    }
  }

  return true;
}

function sortDiscoverItems(
  items: MediaSearchResult[],
  sort: MediaDiscoverSort,
): MediaSearchResult[] {
  if (sort === 'popular') {
    return items;
  }
  const copy = [...items];
  copy.sort((a, b) => {
    if (sort === 'rating') {
      const rA = a.imdbRating ?? -1;
      const rB = b.imdbRating ?? -1;
      if (rA !== rB) return rB - rA;
      return (b.year ?? 0) - (a.year ?? 0);
    }
    if (sort === 'newest') {
      const yA = a.year ?? 0;
      const yB = b.year ?? 0;
      if (yA !== yB) return yB - yA;
      return (b.imdbRating ?? -1) - (a.imdbRating ?? -1);
    }
    if (sort === 'oldest') {
      const yA = a.year ?? 9999;
      const yB = b.year ?? 9999;
      if (yA !== yB) return yA - yB;
      return (b.imdbRating ?? -1) - (a.imdbRating ?? -1);
    }
    return a.title.localeCompare(b.title);
  });
  return copy;
}

export interface DiscoverMediaParams {
  query?: string;
  type: MediaSearchType;
  genres?: string[];
  yearFrom?: number;
  yearTo?: number;
  minRating?: number;
  maxRuntime?: number;
  country?: string;
  sort: MediaDiscoverSort;
  page: number;
  pageSize?: number;
  httpFetch: HttpFetch;
  timeoutMs: number;
}

export async function discoverMedia(
  params: DiscoverMediaParams,
): Promise<MediaDiscoverResponse> {
  const query = params.query?.trim() ?? '';
  const genres = (params.genres ?? [])
    .map((g) => g.trim())
    .filter(Boolean);
  const page = Math.max(1, params.page);
  const pageSize = Math.min(60, Math.max(12, params.pageSize ?? 36));
  const country = params.country?.trim() || undefined;

  const hasExactSingleYear =
    params.yearFrom !== undefined &&
    params.yearTo !== undefined &&
    params.yearFrom === params.yearTo &&
    params.yearFrom >= 1920 &&
    params.yearFrom <= 2030;

  const hasNarrowingFilters =
    genres.length > 1 ||
    params.yearFrom !== undefined ||
    params.yearTo !== undefined ||
    (params.minRating !== undefined && params.minRating > 0) ||
    (params.maxRuntime !== undefined && params.maxRuntime > 0) ||
    Boolean(country);

  let rawCandidates: MediaSearchResult[] = [];
  let sourceLikelyHasMore = false;

  if (query.length > 0) {
    // Search mode: use unified searchMedia (Cinemeta + IMDb + TVMaze) and apply rich filters
    const searchResults = await searchMedia({
      query,
      type: params.type,
      httpFetch: params.httpFetch,
      timeoutMs: params.timeoutMs,
    });
    rawCandidates = searchResults;
    sourceLikelyHasMore = false;
  } else {
    // Full Library Browse mode
    const wantsSeriesOnlyGenre = genres.some((g) => SERIES_ONLY_GENRES.has(g));
    const mediaTypes: MediaType[] =
      params.type === 'all'
        ? wantsSeriesOnlyGenre
          ? ['series']
          : ['movie', 'series']
        : [params.type];

    // Determine primary catalog and genre/year selector
    let catalogId: 'top' | 'imdbRating' | 'year' =
      params.sort === 'rating' ? 'imdbRating' : 'top';
    let genreOrYear: string | undefined = genres[0];

    if (hasExactSingleYear && genres.length === 0) {
      catalogId = 'year';
      genreOrYear = String(params.yearFrom);
    }

    // Fetch deeper Cinemeta chunks when niche filters narrow the pool
    const chunksPerPage = hasNarrowingFilters ? 3 : 2;
    const baseSkip = (page - 1) * chunksPerPage * 50;
    const skips = Array.from(
      { length: chunksPerPage },
      (_, idx) => baseSkip + idx * 50,
    );

    const tasks: Array<
      Promise<{ mediaType: MediaType; items: MediaSearchResult[] }>
    > = [];

    for (const mt of mediaTypes) {
      // Skip movie catalog if primary genre is series-only
      if (mt === 'movie' && genreOrYear && SERIES_ONLY_GENRES.has(genreOrYear)) {
        continue;
      }
      for (const skip of skips) {
        tasks.push(
          fetchCinemetaCatalogPage({
            mediaType: mt,
            catalogId,
            genreOrYear,
            skip,
            httpFetch: params.httpFetch,
            timeoutMs: params.timeoutMs,
          }).then((items) => ({ mediaType: mt, items })),
        );
      }
      // When sorting by rating on page 1, also pull 'top' catalog so well-known high-rated classics are included
      if (catalogId === 'imdbRating' && page === 1) {
        tasks.push(
          fetchCinemetaCatalogPage({
            mediaType: mt,
            catalogId: 'top',
            genreOrYear,
            skip: 0,
            httpFetch: params.httpFetch,
            timeoutMs: params.timeoutMs,
          }).then((items) => ({ mediaType: mt, items })),
        );
      }
    }

    const settled = await Promise.allSettled(tasks);
    const moviesPool: MediaSearchResult[] = [];
    const seriesPool: MediaSearchResult[] = [];

    for (const res of settled) {
      if (res.status !== 'fulfilled') continue;
      if (res.value.items.length >= 20) {
        sourceLikelyHasMore = true;
      }
      if (res.value.mediaType === 'movie') {
        moviesPool.push(...res.value.items);
      } else {
        seriesPool.push(...res.value.items);
      }
    }

    rawCandidates =
      mediaTypes.length === 2
        ? interleaveByType(
            dedupeCatalogItems(moviesPool),
            dedupeCatalogItems(seriesPool),
          )
        : dedupeCatalogItems([...moviesPool, ...seriesPool]);
  }

  const filtered = rawCandidates.filter((item) =>
    matchesFilters(item, {
      query: query.length > 0 ? undefined : undefined,
      genres,
      yearFrom: params.yearFrom,
      yearTo: params.yearTo,
      minRating: params.minRating,
      maxRuntime: params.maxRuntime,
      country,
    }),
  );

  const sorted = sortDiscoverItems(filtered, params.sort);
  const sliced = sorted.slice(0, pageSize);

  return {
    items: sliced,
    page,
    hasMore:
      query.length === 0 &&
      (sorted.length > pageSize || (sourceLikelyHasMore && page < 10)),
    availableGenres: [...DISCOVER_GENRES],
    totalCandidates: sorted.length,
  };
}

export async function getMediaDetails(params: {
  mediaType: MediaType;
  imdbId: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaSearchResult | null> {
  const cleanId = params.imdbId.trim();
  if (!/^tt\d+$/.test(cleanId)) return null;

  const url = `https://v3-cinemeta.strem.io/meta/${params.mediaType}/${encodeURIComponent(cleanId)}.json`;
  const data = await fetchJsonWithTimeout<CinemetaMetaDetailResponse>(
    params.httpFetch,
    url,
    {},
    params.timeoutMs,
  );
  if (!data?.meta) return null;
  return mapCinemetaMetaToResult(data.meta, params.mediaType, 'cinemeta');
}
