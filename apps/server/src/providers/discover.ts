import {
  computeAwardScore,
  matchesAwardFilter,
  type MediaAwardFilter,
  type MediaDiscoverResponse,
  type MediaDiscoverSort,
  type MediaImage,
  type MediaPersonRole,
  type MediaSearchResult,
  type MediaSearchType,
  type MediaType,
  type PersonSuggestion,
} from '@watchbook/shared';
import { fetchJsonWithTimeout, type HttpFetch } from './http.js';
import {
  buildYoutubeSearchTrailerUrl,
  mapCinemetaMetaToResult,
  parseYear,
  searchMediaWithPeople,
  type CinemetaMetaRaw,
} from './search.js';
import {
  clearWikidataPersonCache,
  fetchWikidataPersonFilmography,
} from './wikidata.js';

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

interface TmdbPersonSearchResponse {
  results?: Array<{
    id?: number;
    name?: string;
    popularity?: number;
  }>;
}

interface TmdbCombinedCreditItem {
  id?: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  popularity?: number;
  vote_average?: number;
  genre_ids?: number[];
  department?: string;
  job?: string;
}

const TMDB_GENRE_ID_MAP: Record<number, string[]> = {
  28: ['Action'],
  12: ['Adventure'],
  16: ['Animation'],
  35: ['Comedy'],
  80: ['Crime'],
  99: ['Documentary'],
  18: ['Drama'],
  10751: ['Family'],
  14: ['Fantasy'],
  36: ['History'],
  27: ['Horror'],
  10402: ['Music'],
  9648: ['Mystery'],
  10749: ['Romance'],
  878: ['Sci-Fi'],
  53: ['Thriller'],
  10752: ['War'],
  37: ['Western'],
  10759: ['Action', 'Adventure'],
  10763: ['Documentary'],
  10764: ['Reality-TV'],
  10765: ['Sci-Fi', 'Fantasy'],
  10767: ['Talk-Show'],
  10768: ['War'],
};

function expandGenreAliases(genre: string): string[] {
  const lower = genre.trim().toLowerCase();
  if (!lower) return [];
  if (lower === 'science fiction' || lower === 'scifi' || lower === 'sci fi') {
    return ['sci-fi'];
  }
  if (lower === 'action & adventure') return ['action', 'adventure'];
  if (lower === 'sci-fi & fantasy') return ['sci-fi', 'fantasy'];
  if (lower === 'war & politics') return ['war'];
  return [lower];
}

const COUNTRY_SYNONYMS: Record<string, string[]> = {
  'united states': ['united states', 'usa', 'u.s.a.', 'u.s.'],
  usa: ['united states', 'usa', 'u.s.a.', 'u.s.'],
  'united kingdom': ['united kingdom', 'uk', 'u.k.', 'great britain'],
  uk: ['united kingdom', 'uk', 'u.k.', 'great britain'],
  'south korea': ['south korea', 'republic of korea', 'korea'],
  germany: ['germany', 'west germany', 'east germany'],
  russia: ['russia', 'soviet union', 'ussr'],
  brazil: ['brazil', 'brasil'],
  brasil: ['brazil', 'brasil'],
};

function matchesCountryFilter(
  itemCountryRaw: string | undefined,
  wantedCountryRaw: string,
): boolean {
  const itemNorm = normalizeText(itemCountryRaw ?? '');
  if (!itemNorm) return false;
  const wantedNorm = normalizeText(wantedCountryRaw);
  if (!wantedNorm) return true;
  if (itemNorm.includes(wantedNorm)) return true;

  const aliases = COUNTRY_SYNONYMS[wantedNorm];
  if (!aliases) return false;
  const itemTokens = itemNorm
    .split(/[,;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return aliases.some((alias) =>
    itemTokens.some((tok) => tok === alias || tok.includes(alias)),
  );
}

interface TmdbCombinedCreditsResponse {
  cast?: TmdbCombinedCreditItem[];
  crew?: TmdbCombinedCreditItem[];
}

interface CacheEntry {
  expiresAt: number;
  items: MediaSearchResult[];
}

interface MetaCacheEntry {
  expiresAt: number;
  item: MediaSearchResult | null;
}

interface TmdbPersonCreditsCacheEntry {
  expiresAt: number;
  personName: string;
  credits: TmdbCombinedCreditsResponse;
}

const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const catalogCache = new Map<string, CacheEntry>();

const META_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_META_CACHE_ENTRIES = 500;
const metaCache = new Map<string, MetaCacheEntry>();

const TMDB_PERSON_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_TMDB_PERSON_CACHE_ENTRIES = 100;
const tmdbPersonCache = new Map<string, TmdbPersonCreditsCacheEntry>();

export function clearDiscoverCaches(): void {
  catalogCache.clear();
  metaCache.clear();
  tmdbPersonCache.clear();
  clearWikidataPersonCache();
}

export function clearDiscoverCache(): void {
  clearDiscoverCaches();
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizePersonTokens(value: string): string {
  return normalizeText(value).replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function matchesPerson(
  item: MediaSearchResult,
  person: string,
  role: MediaPersonRole = 'any',
): boolean {
  const tokens = normalizePersonTokens(person).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;

  let credits: string[];
  if (role === 'director') {
    credits = item.director ?? [];
  } else if (role === 'cast') {
    credits = item.cast ?? [];
  } else if (role === 'writer') {
    credits = item.writer ?? [];
  } else {
    credits = [
      ...(item.director ?? []),
      ...(item.cast ?? []),
      ...(item.writer ?? []),
    ];
  }

  return credits.some((credit) => {
    const folded = normalizePersonTokens(credit);
    return tokens.every((token) => folded.includes(token));
  });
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

async function fetchCinemetaSearchByTerm(params: {
  mediaType: MediaType;
  term: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaSearchResult[]> {
  const url = `https://v3-cinemeta.strem.io/catalog/${params.mediaType}/top/search=${encodeURIComponent(params.term)}.json`;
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

async function fetchTmdbPersonFilmography(params: {
  person: string;
  personRole: MediaPersonRole;
  mediaTypes: MediaType[];
  tmdbApiKey: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaSearchResult[]> {
  const normKey = normalizeText(params.person);
  if (!normKey) return [];

  const now = Date.now();
  let cached = tmdbPersonCache.get(normKey);
  if (cached && cached.expiresAt <= now) {
    tmdbPersonCache.delete(normKey);
    cached = undefined;
  }

  if (!cached) {
    const searchUrl = `https://api.themoviedb.org/3/search/person?api_key=${encodeURIComponent(params.tmdbApiKey)}&query=${encodeURIComponent(params.person)}&include_adult=false`;
    const searchData = await fetchJsonWithTimeout<TmdbPersonSearchResponse>(
      params.httpFetch,
      searchUrl,
      {},
      params.timeoutMs,
    );
    const candidates = Array.isArray(searchData?.results)
      ? searchData.results
      : [];
    const tokens = normKey.split(/\s+/).filter(Boolean);
    const matched =
      candidates.find(
        (p) =>
          typeof p.id === 'number' &&
          p.name &&
          tokens.every((t) => normalizeText(p.name!).includes(t)),
      ) ?? candidates.find((p) => typeof p.id === 'number' && p.name);

    if (!matched?.id || !matched.name) return [];

    const creditsUrl = `https://api.themoviedb.org/3/person/${matched.id}/combined_credits?api_key=${encodeURIComponent(params.tmdbApiKey)}`;
    const credits = await fetchJsonWithTimeout<TmdbCombinedCreditsResponse>(
      params.httpFetch,
      creditsUrl,
      {},
      params.timeoutMs,
    );

    if (tmdbPersonCache.size >= MAX_TMDB_PERSON_CACHE_ENTRIES) {
      const oldestKey = tmdbPersonCache.keys().next().value;
      if (oldestKey) tmdbPersonCache.delete(oldestKey);
    }
    cached = {
      expiresAt: now + TMDB_PERSON_CACHE_TTL_MS,
      personName: matched.name,
      credits,
    };
    tmdbPersonCache.set(normKey, cached);
  }

  const allowedTypes = new Set(params.mediaTypes);
  const { personName, credits } = cached;
  const castList = Array.isArray(credits.cast) ? credits.cast : [];
  const crewList = Array.isArray(credits.crew) ? credits.crew : [];

  const selected: Array<{
    credit: TmdbCombinedCreditItem;
    roleBucket: 'director' | 'cast' | 'writer';
  }> = [];

  if (params.personRole === 'cast' || params.personRole === 'any') {
    for (const item of castList) {
      selected.push({ credit: item, roleBucket: 'cast' });
    }
  }

  if (params.personRole === 'director' || params.personRole === 'any') {
    for (const item of crewList) {
      const job = (item.job ?? '').toLowerCase();
      if (job === 'director' || job === 'series director') {
        selected.push({ credit: item, roleBucket: 'director' });
      }
    }
  }

  if (params.personRole === 'writer' || params.personRole === 'any') {
    for (const item of crewList) {
      const dept = (item.department ?? '').toLowerCase();
      const job = (item.job ?? '').toLowerCase();
      if (
        dept === 'writing' ||
        job.includes('writer') ||
        job.includes('screenplay') ||
        job === 'creator'
      ) {
        selected.push({ credit: item, roleBucket: 'writer' });
      }
    }
  }

  selected.sort(
    (a, b) => (b.credit.popularity ?? 0) - (a.credit.popularity ?? 0),
  );

  const out: MediaSearchResult[] = [];
  for (const { credit, roleBucket } of selected) {
    const mediaType: MediaType | null =
      credit.media_type === 'movie'
        ? 'movie'
        : credit.media_type === 'tv'
          ? 'series'
          : null;
    if (!mediaType || !allowedTypes.has(mediaType)) continue;

    const title = (credit.title ?? credit.name)?.trim();
    if (!title || typeof credit.id !== 'number') continue;

    const year = parseYear(credit.release_date ?? credit.first_air_date);
    const posterUrl = credit.poster_path
      ? `https://image.tmdb.org/t/p/w500${credit.poster_path}`
      : undefined;
    const backgroundUrl = credit.backdrop_path
      ? `https://image.tmdb.org/t/p/w780${credit.backdrop_path}`
      : undefined;

    const tmdbGenres = Array.from(
      new Set(
        (credit.genre_ids ?? []).flatMap((gid) => TMDB_GENRE_ID_MAP[gid] ?? []),
      ),
    );
    const voteAvg =
      typeof credit.vote_average === 'number' &&
      Number.isFinite(credit.vote_average) &&
      credit.vote_average > 0
        ? Math.round(credit.vote_average * 10) / 10
        : undefined;

    out.push({
      mediaType,
      title,
      ...(year !== undefined ? { year } : {}),
      ...(posterUrl ? { posterUrl } : {}),
      ...(backgroundUrl ? { backgroundUrl } : {}),
      ...(credit.overview?.trim() ? { overview: credit.overview.trim() } : {}),
      ...(tmdbGenres.length > 0 ? { genres: tmdbGenres } : {}),
      ...(voteAvg !== undefined ? { imdbRating: voteAvg } : {}),
      trailerUrl: buildYoutubeSearchTrailerUrl(title, year),
      ...(roleBucket === 'director' ? { director: [personName] } : {}),
      ...(roleBucket === 'cast' ? { cast: [personName] } : {}),
      ...(roleBucket === 'writer' ? { writer: [personName] } : {}),
      externalIds: { tmdbId: credit.id },
      source: 'tmdb',
    });

    if (out.length >= 200) break;
  }

  return out;
}

function mergeSearchItems(
  primary: MediaSearchResult,
  secondary: MediaSearchResult,
): MediaSearchResult {
  const mergeList = (a?: string[], b?: string[]): string[] | undefined => {
    const combined = Array.from(new Set([...(a ?? []), ...(b ?? [])]));
    return combined.length > 0 ? combined : undefined;
  };

  const director = mergeList(primary.director, secondary.director);
  const cast = mergeList(primary.cast, secondary.cast);
  const writer = mergeList(primary.writer, secondary.writer);
  const genres = primary.genres?.length ? primary.genres : secondary.genres;

  return {
    ...primary,
    year: primary.year ?? secondary.year,
    posterUrl: primary.posterUrl ?? secondary.posterUrl,
    backgroundUrl: primary.backgroundUrl ?? secondary.backgroundUrl,
    overview: primary.overview ?? secondary.overview,
    ...(genres?.length ? { genres } : {}),
    imdbRating: primary.imdbRating ?? secondary.imdbRating,
    runtimeMinutes: primary.runtimeMinutes ?? secondary.runtimeMinutes,
    trailerYoutubeId: primary.trailerYoutubeId ?? secondary.trailerYoutubeId,
    trailerUrl: primary.trailerYoutubeId
      ? primary.trailerUrl
      : secondary.trailerYoutubeId
        ? secondary.trailerUrl
        : (primary.trailerUrl ?? secondary.trailerUrl),
    ...(director ? { director } : {}),
    ...(cast ? { cast } : {}),
    ...(writer ? { writer } : {}),
    country: primary.country ?? secondary.country,
    awards: primary.awards ?? secondary.awards,
    awardsSummary: primary.awardsSummary ?? secondary.awardsSummary,
    externalIds: {
      ...secondary.externalIds,
      ...primary.externalIds,
    },
  };
}

function dedupeCatalogItems(items: MediaSearchResult[]): MediaSearchResult[] {
  const byImdb = new Map<string, number>();
  const byTmdb = new Map<string, number>();
  const byTitleYear = new Map<string, number>();
  const out: MediaSearchResult[] = [];

  for (const item of items) {
    const imdbKey = item.externalIds.imdbId
      ? `${item.mediaType}:${item.externalIds.imdbId}`
      : undefined;
    const tmdbKey =
      item.externalIds.tmdbId !== undefined
        ? `${item.mediaType}:tmdb:${item.externalIds.tmdbId}`
        : undefined;
    const titleKey = `${item.mediaType}:${normalizeText(item.title)}:${item.year ?? ''}`;

    const existingIdx =
      (imdbKey ? byImdb.get(imdbKey) : undefined) ??
      (tmdbKey ? byTmdb.get(tmdbKey) : undefined) ??
      byTitleYear.get(titleKey);

    if (existingIdx !== undefined) {
      const merged = mergeSearchItems(out[existingIdx]!, item);
      out[existingIdx] = merged;
      if (merged.externalIds.imdbId) {
        byImdb.set(`${merged.mediaType}:${merged.externalIds.imdbId}`, existingIdx);
      }
      if (merged.externalIds.tmdbId !== undefined) {
        byTmdb.set(
          `${merged.mediaType}:tmdb:${merged.externalIds.tmdbId}`,
          existingIdx,
        );
      }
      byTitleYear.set(titleKey, existingIdx);
      continue;
    }

    const idx = out.length;
    out.push(item);
    if (imdbKey) byImdb.set(imdbKey, idx);
    if (tmdbKey) byTmdb.set(tmdbKey, idx);
    byTitleYear.set(titleKey, idx);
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

function isStubCandidate(
  item: MediaSearchResult,
  needs: {
    genres: boolean;
    rating: boolean;
    runtime: boolean;
    country: boolean;
    award: boolean;
    person: boolean;
    personRole: MediaPersonRole;
  },
): boolean {
  if (!item.externalIds.imdbId) return false;
  if (needs.genres && (!item.genres || item.genres.length === 0)) return true;
  if (needs.rating && item.imdbRating === undefined) return true;
  if (needs.runtime && item.runtimeMinutes === undefined) return true;
  if (needs.country && !item.country) return true;
  if (needs.award && !item.awards && !item.awardsSummary) return true;
  if (needs.person) {
    if (needs.personRole === 'director' && !item.director?.length) return true;
    if (needs.personRole === 'cast' && !item.cast?.length) return true;
    if (needs.personRole === 'writer' && !item.writer?.length) return true;
    if (
      needs.personRole === 'any' &&
      !item.director?.length &&
      !item.cast?.length &&
      !item.writer?.length
    ) {
      return true;
    }
  }
  return false;
}

async function hydrateStubCandidates(
  items: MediaSearchResult[],
  needs: {
    genres: boolean;
    rating: boolean;
    runtime: boolean;
    country: boolean;
    award: boolean;
    person: boolean;
    personRole: MediaPersonRole;
  },
  httpFetch: HttpFetch,
  timeoutMs: number,
  maxUncachedHydrate = 28,
  batchSize = 10,
): Promise<MediaSearchResult[]> {
  const copy = [...items];
  const now = Date.now();
  const uncachedIndices: number[] = [];

  // 1. Apply all metaCache hits immediately (0 network subrequests)
  for (let i = 0; i < copy.length; i += 1) {
    const target = copy[i]!;
    if (!isStubCandidate(target, needs)) continue;

    const cleanId = target.externalIds.imdbId?.trim();
    if (!cleanId) continue;

    const baseCacheKey = `${target.mediaType}:${cleanId}:base`;
    const hydrateCacheKey = `${target.mediaType}:${cleanId}:hydrate`;
    const cached =
      (metaCache.get(baseCacheKey)?.expiresAt ?? 0) > now
        ? metaCache.get(baseCacheKey)
        : (metaCache.get(hydrateCacheKey)?.expiresAt ?? 0) > now
          ? metaCache.get(hydrateCacheKey)
          : undefined;
    if (cached) {
      if (cached.item) {
        const keepExistingPoster = target.posterUrl?.includes('media-amazon.com');
        const merged = mergeSearchItems(cached.item, target);
        copy[i] = {
          ...merged,
          ...(keepExistingPoster ? { posterUrl: target.posterUrl } : {}),
        };
      }
      continue;
    }

    if (uncachedIndices.length < maxUncachedHydrate) {
      uncachedIndices.push(i);
    }
  }

  if (uncachedIndices.length === 0) return copy;

  // 2. Fetch uncached stubs in bounded parallel batches (Worker-safe subrequest budget)
  for (let start = 0; start < uncachedIndices.length; start += batchSize) {
    const batch = uncachedIndices.slice(start, start + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (idx) => {
        const target = copy[idx]!;
        const details = await getMediaDetails({
          mediaType: target.mediaType,
          imdbId: target.externalIds.imdbId!,
          skipExtraImages: true,
          httpFetch,
          timeoutMs,
        });
        return { idx, details };
      }),
    );

    for (const res of settled) {
      if (res.status !== 'fulfilled' || !res.value.details) continue;
      const { idx, details } = res.value;
      const existing = copy[idx]!;
      // Keep IMDb verified poster if existing has one from m.media-amazon.com
      const keepExistingPoster = existing.posterUrl?.includes('media-amazon.com');
      const merged = mergeSearchItems(details, existing);
      copy[idx] = {
        ...merged,
        ...(keepExistingPoster ? { posterUrl: existing.posterUrl } : {}),
      };
    }
  }

  return copy;
}

function matchesFilters(
  item: MediaSearchResult,
  filters: {
    query?: string;
    genres: string[];
    excludeGenres: string[];
    people: string[];
    personRole: MediaPersonRole;
    award?: MediaAwardFilter;
    yearFrom?: number;
    yearTo?: number;
    minRating?: number;
    minRuntime?: number;
    maxRuntime?: number;
    country?: string;
  },
): boolean {
  if (filters.genres.length > 0) {
    const itemGenres = new Set(
      (item.genres ?? []).flatMap((g) => expandGenreAliases(g)),
    );
    for (const wanted of filters.genres) {
      const wantedTokens = expandGenreAliases(wanted);
      if (!wantedTokens.some((tok) => itemGenres.has(tok))) {
        return false;
      }
    }
  }

  if (filters.excludeGenres.length > 0) {
    const itemGenres = new Set(
      (item.genres ?? []).flatMap((g) => expandGenreAliases(g)),
    );
    for (const excluded of filters.excludeGenres) {
      const excludedTokens = expandGenreAliases(excluded);
      if (excludedTokens.some((tok) => itemGenres.has(tok))) {
        return false;
      }
    }
  }

  if (filters.people.length > 0) {
    for (const wantedPerson of filters.people) {
      if (!matchesPerson(item, wantedPerson, filters.personRole)) {
        return false;
      }
    }
  }

  if (filters.award) {
    if (!matchesAwardFilter(item.awards, item.awardsSummary, filters.award)) {
      return false;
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

  if (filters.minRuntime !== undefined && filters.minRuntime > 0) {
    if (
      item.runtimeMinutes === undefined ||
      item.runtimeMinutes < filters.minRuntime
    ) {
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
    if (!matchesCountryFilter(item.country, filters.country)) {
      return false;
    }
  }

  if (filters.query) {
    const q = normalizeText(filters.query);
    if (q) {
      const haystack = normalizeText(
        [
          item.title,
          item.overview ?? '',
          ...(item.director ?? []),
          ...(item.cast ?? []),
          ...(item.writer ?? []),
          ...(item.genres ?? []),
          item.country ?? '',
        ].join(' '),
      );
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
    if (sort === 'awards') {
      const sA = computeAwardScore(a.awardsSummary, a.awards);
      const sB = computeAwardScore(b.awardsSummary, b.awards);
      if (sA !== sB) return sB - sA;
      return (b.imdbRating ?? -1) - (a.imdbRating ?? -1);
    }
    if (sort === 'runtime_asc') {
      const rA = a.runtimeMinutes ?? Number.POSITIVE_INFINITY;
      const rB = b.runtimeMinutes ?? Number.POSITIVE_INFINITY;
      if (rA !== rB) return rA - rB;
      return (b.imdbRating ?? -1) - (a.imdbRating ?? -1);
    }
    if (sort === 'runtime_desc') {
      const rA = a.runtimeMinutes ?? -1;
      const rB = b.runtimeMinutes ?? -1;
      if (rA !== rB) return rB - rA;
      return (b.imdbRating ?? -1) - (a.imdbRating ?? -1);
    }
    return a.title.localeCompare(b.title);
  });
  return copy;
}

export interface DiscoverMediaOptions {
  query?: string;
  type: MediaSearchType;
  genres?: string[];
  excludeGenres?: string[];
  person?: string;
  people?: string[];
  personRole?: MediaPersonRole;
  award?: MediaAwardFilter;
  yearFrom?: number;
  yearTo?: number;
  minRating?: number;
  minRuntime?: number;
  maxRuntime?: number;
  country?: string;
  sort: MediaDiscoverSort;
  page: number;
  pageSize?: number;
  tmdbApiKey?: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}

export type DiscoverMediaParams = DiscoverMediaOptions;

export async function discoverMedia(
  params: DiscoverMediaOptions,
): Promise<MediaDiscoverResponse> {
  const query = params.query?.trim() ?? '';
  const peopleFilters: string[] = [];
  const seenPeopleFilterKeys = new Set<string>();
  for (const rawName of [
    ...(params.people ?? []),
    ...(params.person ? [params.person] : []),
  ]) {
    const trimmed = rawName.trim();
    const key = normalizeText(trimmed);
    if (!key || seenPeopleFilterKeys.has(key)) continue;
    seenPeopleFilterKeys.add(key);
    peopleFilters.push(trimmed);
    if (peopleFilters.length >= 5) break;
  }
  const hasPeopleFilter = peopleFilters.length > 0;
  const personRole: MediaPersonRole = params.personRole ?? 'any';
  const award = params.award;
  const genres = (params.genres ?? []).map((g) => g.trim()).filter(Boolean);
  const excludeGenres = (params.excludeGenres ?? [])
    .map((g) => g.trim())
    .filter(Boolean);
  const page = Math.max(1, params.page);
  const pageSize = Math.min(60, Math.max(12, params.pageSize ?? 36));
  const country = params.country?.trim() || undefined;

  let yearFrom = params.yearFrom;
  let yearTo = params.yearTo;
  if (yearFrom !== undefined && yearTo !== undefined && yearFrom > yearTo) {
    [yearFrom, yearTo] = [yearTo, yearFrom];
  }
  let minRuntime = params.minRuntime;
  let maxRuntime = params.maxRuntime;
  if (
    minRuntime !== undefined &&
    maxRuntime !== undefined &&
    minRuntime > maxRuntime
  ) {
    [minRuntime, maxRuntime] = [maxRuntime, minRuntime];
  }

  const hasExactSingleYear =
    yearFrom !== undefined &&
    yearTo !== undefined &&
    yearFrom === yearTo &&
    yearFrom >= 1920 &&
    yearFrom <= 2030;

  const hasMetadataFilter =
    genres.length > 0 ||
    excludeGenres.length > 0 ||
    (params.minRating !== undefined && params.minRating > 0) ||
    (params.minRuntime !== undefined && params.minRuntime > 0) ||
    (params.maxRuntime !== undefined && params.maxRuntime > 0) ||
    Boolean(country) ||
    Boolean(award) ||
    hasPeopleFilter;

  const hasNarrowingFilters =
    genres.length > 1 ||
    excludeGenres.length > 0 ||
    params.yearFrom !== undefined ||
    params.yearTo !== undefined ||
    (params.minRating !== undefined && params.minRating > 0) ||
    (params.minRuntime !== undefined && params.minRuntime > 0) ||
    (params.maxRuntime !== undefined && params.maxRuntime > 0) ||
    Boolean(country) ||
    Boolean(award);

  const hydrationNeeds = {
    genres: genres.length > 0 || excludeGenres.length > 0,
    rating:
      (params.minRating !== undefined && params.minRating > 0) ||
      params.sort === 'rating',
    runtime:
      (params.minRuntime !== undefined && params.minRuntime > 0) ||
      (params.maxRuntime !== undefined && params.maxRuntime > 0) ||
      params.sort === 'runtime_asc' ||
      params.sort === 'runtime_desc',
    country: Boolean(country),
    award: Boolean(award) || params.sort === 'awards',
    person: hasPeopleFilter,
    personRole,
  };

  let rawCandidates: MediaSearchResult[] = [];
  let people: PersonSuggestion[] = [];
  let sourceLikelyHasMore = false;

  if (hasPeopleFilter) {
    // People filmography pipeline (supports 1 or multiple people with AND logic)
    const wantsSeriesOnlyGenre = genres.some((g) => SERIES_ONLY_GENRES.has(g));
    const mediaTypes: MediaType[] =
      params.type === 'all'
        ? wantsSeriesOnlyGenre
          ? ['series']
          : ['movie', 'series']
        : [params.type];

    const searchTasks = peopleFilters.flatMap((personName) =>
      mediaTypes.map((mt) =>
        fetchCinemetaSearchByTerm({
          mediaType: mt,
          term: personName,
          httpFetch: params.httpFetch,
          timeoutMs: params.timeoutMs,
        }).then((items) => ({ personName, items })),
      ),
    );

    const catalogScanTasks = mediaTypes.flatMap((mt) => [
      fetchCinemetaCatalogPage({
        mediaType: mt,
        catalogId: 'top',
        skip: 0,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      }),
      fetchCinemetaCatalogPage({
        mediaType: mt,
        catalogId: 'imdbRating',
        skip: 0,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      }),
    ]);

    const tmdbTasks = params.tmdbApiKey
      ? peopleFilters.map((personName) =>
          fetchTmdbPersonFilmography({
            person: personName,
            personRole,
            mediaTypes,
            tmdbApiKey: params.tmdbApiKey!,
            httpFetch: params.httpFetch,
            timeoutMs: params.timeoutMs,
          }).then((items) => ({ personName, items })),
        )
      : [];

    const wikidataTasks = peopleFilters.map((personName) =>
      fetchWikidataPersonFilmography({
        person: personName,
        mediaTypes,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      }).then((entries) => ({ personName, entries })),
    );

    // When the user ALSO typed a text query (e.g. q="elizabethtown" + people=["Kirsten Dunst"]),
    // fetch candidates for `query` in parallel so titles outside Cinemeta's top-20 person cap
    // are always included and prioritized for hydration!
    const querySearchTask =
      query.length > 0
        ? searchMediaWithPeople({
            query,
            type: params.type,
            httpFetch: params.httpFetch,
            timeoutMs: params.timeoutMs,
          })
        : Promise.resolve<{
            results: MediaSearchResult[];
            people: PersonSuggestion[];
          }>({ results: [], people: [] });

    const [
      searchSettled,
      catalogSettled,
      tmdbSettled,
      wikidataSettled,
      querySettled,
    ] = await Promise.all([
      Promise.allSettled(searchTasks),
      Promise.allSettled(catalogScanTasks),
      Promise.allSettled(tmdbTasks),
      Promise.allSettled(wikidataTasks),
      Promise.allSettled([querySearchTask]),
    ]);

    const queryItems: MediaSearchResult[] = [];
    if (querySettled[0]?.status === 'fulfilled') {
      people = querySettled[0].value.people;
      queryItems.push(...querySettled[0].value.results);
    }

    const candidateKeys = (item: MediaSearchResult): string[] => {
      const keys: string[] = [];
      if (item.externalIds.imdbId) {
        keys.push(`${item.mediaType}:${item.externalIds.imdbId}`);
      }
      keys.push(
        `${item.mediaType}:${normalizeText(item.title)}:${item.year ?? ''}`,
      );
      return keys;
    };
    const primaryKey = (item: MediaSearchResult): string => candidateKeys(item)[0]!;

    // Track how many distinct selected people surfaced each candidate so
    // intersection titles (e.g. Nolan + Pattinson -> Tenet) hydrate first!
    // Key by BOTH imdbId and normalized title+year so TMDB items merged into
    // Cinemeta/Wikidata items preserve their hit count and popularity score.
    const personHitSets = new Map<string, Set<string>>();
    const popularityScores = new Map<string, number>();
    let hasExternalPopularitySignal = false;

    const addPopularity = (item: MediaSearchResult, bonus: number) => {
      for (const key of candidateKeys(item)) {
        popularityScores.set(key, (popularityScores.get(key) ?? 0) + bonus);
      }
    };

    const recordHits = (personName: string, items: MediaSearchResult[]) => {
      for (const item of items) {
        for (const key of candidateKeys(item)) {
          let set = personHitSets.get(key);
          if (!set) {
            set = new Set<string>();
            personHitSets.set(key, set);
          }
          set.add(personName);
        }
      }
    };

    const getHitCount = (item: MediaSearchResult): number => {
      const merged = new Set<string>();
      for (const key of candidateKeys(item)) {
        const set = personHitSets.get(key);
        if (set) {
          for (const p of set) merged.add(p);
        }
      }
      return merged.size;
    };

    const getPopularityScore = (item: MediaSearchResult): number => {
      let best = 0;
      for (const key of candidateKeys(item)) {
        const s = popularityScores.get(key) ?? 0;
        if (s > best) best = s;
      }
      return best;
    };

    const moviePool: MediaSearchResult[] = [];
    const seriesPool: MediaSearchResult[] = [];
    const pushToTypePool = (items: MediaSearchResult[]) => {
      for (const item of items) {
        if (item.mediaType === 'series') seriesPool.push(item);
        else moviePool.push(item);
      }
    };

    // Prioritize query matches first so q + person (e.g. "elizabethtown" + "Kirsten Dunst")
    // always hydrates the title matches before the general person filmography pool.
    pushToTypePool(queryItems);

    for (const res of searchSettled) {
      if (res.status === 'fulfilled') {
        recordHits(res.value.personName, res.value.items);
        res.value.items.forEach((item, idx) => {
          addPopularity(item, 60 + Math.max(0, 25 - idx));
        });
        pushToTypePool(res.value.items);
      }
    }
    for (const res of catalogSettled) {
      if (res.status === 'fulfilled') {
        for (const item of res.value) {
          if (peopleFilters.every((p) => matchesPerson(item, p, personRole))) {
            for (const p of peopleFilters) recordHits(p, [item]);
            addPopularity(item, 120);
            pushToTypePool([item]);
          }
        }
      }
    }
    for (const res of wikidataSettled) {
      if (res.status === 'fulfilled' && res.value.entries.length > 0) {
        hasExternalPopularitySignal = true;
        const wdItems = res.value.entries.map((e) => e.item);
        recordHits(res.value.personName, wdItems);
        for (const entry of res.value.entries) {
          addPopularity(entry.item, Math.max(10, 300 - entry.popularityRank * 2));
        }
        pushToTypePool(wdItems);
      }
    }
    for (const res of tmdbSettled) {
      if (res.status === 'fulfilled' && res.value.items.length > 0) {
        hasExternalPopularitySignal = true;
        recordHits(res.value.personName, res.value.items);
        res.value.items.forEach((item, idx) => {
          addPopularity(item, Math.max(10, 220 - idx));
        });
        pushToTypePool(res.value.items);
      }
    }

    rawCandidates =
      mediaTypes.length === 2
        ? dedupeCatalogItems(
            interleaveByType(
              dedupeCatalogItems(moviePool),
              dedupeCatalogItems(seriesPool),
            ),
          )
        : dedupeCatalogItems([...moviePool, ...seriesPool]);

    if (peopleFilters.length > 1 || hasExternalPopularitySignal) {
      const queryKeySet = new Set(queryItems.flatMap(candidateKeys));
      const originalIndex = new Map<string, number>();
      rawCandidates.forEach((item, idx) => {
        originalIndex.set(primaryKey(item), idx);
      });

      rawCandidates.sort((a, b) => {
        const qA = candidateKeys(a).some((k) => queryKeySet.has(k)) ? 1 : 0;
        const qB = candidateKeys(b).some((k) => queryKeySet.has(k)) ? 1 : 0;
        if (qB !== qA) return qB - qA;
        if (peopleFilters.length > 1) {
          const hitDiff = getHitCount(b) - getHitCount(a);
          if (hitDiff !== 0) return hitDiff;
        }
        if (hasExternalPopularitySignal) {
          const popDiff = getPopularityScore(b) - getPopularityScore(a);
          if (popDiff !== 0) return popDiff;
        }
        return (
          (originalIndex.get(primaryKey(a)) ?? 0) -
          (originalIndex.get(primaryKey(b)) ?? 0)
        );
      });
    }

    // Keep total subrequests safely within Cloudflare Workers Free tier (50),
    // accounting for Cinemeta search/catalog + Wikidata + optional TMDB + query overhead.
    const estimatedPreHydrateSubrequests =
      peopleFilters.length * mediaTypes.length +
      mediaTypes.length * 2 +
      (hasExternalPopularitySignal ? peopleFilters.length * 8 : 0) +
      (params.tmdbApiKey ? peopleFilters.length * 2 : 0) +
      (query.length > 0 ? 4 : 0);
    const maxUncachedHydrate = hasExternalPopularitySignal
      ? Math.max(8, Math.min(28, 46 - estimatedPreHydrateSubrequests))
      : 40;
    rawCandidates = await hydrateStubCandidates(
      rawCandidates,
      hydrationNeeds,
      params.httpFetch,
      params.timeoutMs,
      maxUncachedHydrate,
    );
    sourceLikelyHasMore = false;
  } else if (query.length > 0) {
    // Search mode: unified searchMediaWithPeople (Cinemeta + IMDb + TVMaze)
    const searchPayload = await searchMediaWithPeople({
      query,
      type: params.type,
      httpFetch: params.httpFetch,
      timeoutMs: params.timeoutMs,
    });
    people = searchPayload.people;
    rawCandidates = searchPayload.results;

    if (hasMetadataFilter) {
      rawCandidates = await hydrateStubCandidates(
        rawCandidates,
        hydrationNeeds,
        params.httpFetch,
        params.timeoutMs,
        40,
      );
    }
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
    const preferImdbRatingCatalog =
      params.sort === 'rating' || params.sort === 'awards' || Boolean(award);
    let catalogId: 'top' | 'imdbRating' | 'year' = preferImdbRatingCatalog
      ? 'imdbRating'
      : 'top';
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
      // Pull companion 'top' catalog alongside 'imdbRating' for rating/award queries
      if (catalogId === 'imdbRating' && (page === 1 || Boolean(award))) {
        tasks.push(
          fetchCinemetaCatalogPage({
            mediaType: mt,
            catalogId: 'top',
            genreOrYear,
            skip: baseSkip,
            httpFetch: params.httpFetch,
            timeoutMs: params.timeoutMs,
          }).then((items) => ({ mediaType: mt, items })),
        );
      }
      // If year catalog is active with award filter, also pull imdbRating for higher award density
      if (catalogId === 'year' && Boolean(award) && page === 1) {
        tasks.push(
          fetchCinemetaCatalogPage({
            mediaType: mt,
            catalogId: 'imdbRating',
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
      query: hasPeopleFilter && query.length > 0 ? query : undefined,
      genres,
      excludeGenres,
      people: peopleFilters,
      personRole,
      award,
      yearFrom,
      yearTo,
      minRating: params.minRating,
      minRuntime,
      maxRuntime,
      country,
    }),
  );

  const sorted = sortDiscoverItems(filtered, params.sort);
  const isLocalPaginated = hasPeopleFilter || query.length > 0;
  const start = isLocalPaginated ? (page - 1) * pageSize : 0;
  const sliced = sorted.slice(start, start + pageSize);
  const hasMore = isLocalPaginated
    ? start + pageSize < sorted.length
    : sorted.length > pageSize || (sourceLikelyHasMore && page < 10);

  return {
    items: sliced,
    page,
    hasMore,
    availableGenres: [...DISCOVER_GENRES],
    totalCandidates: sorted.length,
    ...(people.length > 0 ? { people } : {}),
  };
}

interface TmdbImagesResponse {
  backdrops?: Array<{
    file_path?: string;
    iso_639_1?: string | null;
    vote_average?: number;
    vote_count?: number;
  }>;
  posters?: Array<{
    file_path?: string;
    iso_639_1?: string | null;
    vote_average?: number;
    vote_count?: number;
  }>;
}

interface TmdbFindResponse {
  movie_results?: Array<{ id?: number }>;
  tv_results?: Array<{ id?: number }>;
}

interface TvmazeLookupShowResponse {
  id?: number;
}

interface TvmazeShowImageItem {
  type?: string;
  main?: boolean;
  resolutions?: {
    original?: { url?: string };
    medium?: { url?: string };
  };
}

const MAX_DETAIL_IMAGES = 12;

function normalizeImageKey(url: string): string {
  return url.trim().replace(/^http:\/\//i, 'https://');
}

function appendUniqueImage(
  target: MediaImage[],
  seen: Set<string>,
  img: MediaImage,
  excludeUrls?: Set<string>,
): void {
  if (target.length >= MAX_DETAIL_IMAGES) return;
  const cleanUrl = img.url.trim();
  if (!cleanUrl) return;
  const key = normalizeImageKey(cleanUrl);
  if (seen.has(key) || excludeUrls?.has(key)) return;
  seen.add(key);
  target.push({
    ...img,
    url: cleanUrl,
    ...(img.thumbUrl?.trim() ? { thumbUrl: img.thumbUrl.trim() } : {}),
  });
}

async function fetchTmdbImagesForTitle(params: {
  mediaType: MediaType;
  imdbId: string;
  tmdbId?: number;
  tmdbApiKey: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaImage[]> {
  let resolvedTmdbId = params.tmdbId;
  const tmdbType = params.mediaType === 'series' ? 'tv' : 'movie';

  if (!resolvedTmdbId) {
    const findUrl = `https://api.themoviedb.org/3/find/${encodeURIComponent(
      params.imdbId,
    )}?api_key=${encodeURIComponent(params.tmdbApiKey)}&external_source=imdb_id`;
    const found = await fetchJsonWithTimeout<TmdbFindResponse>(
      params.httpFetch,
      findUrl,
      {},
      Math.min(params.timeoutMs, 3500),
    );
    const list =
      params.mediaType === 'series'
        ? found?.tv_results
        : found?.movie_results;
    const candidateId = list?.[0]?.id;
    if (typeof candidateId === 'number' && candidateId > 0) {
      resolvedTmdbId = candidateId;
    }
  }

  if (!resolvedTmdbId) return [];

  const imagesUrl = `https://api.themoviedb.org/3/${tmdbType}/${resolvedTmdbId}/images?api_key=${encodeURIComponent(
    params.tmdbApiKey,
  )}&include_image_language=null,en,pt`;
  const data = await fetchJsonWithTimeout<TmdbImagesResponse>(
    params.httpFetch,
    imagesUrl,
    {},
    Math.min(params.timeoutMs, 3500),
  );
  if (!data) return [];

  const collected: MediaImage[] = [];
  const seen = new Set<string>();

  const backdrops = (data.backdrops ?? [])
    .filter((b) => typeof b.file_path === 'string' && b.file_path.startsWith('/'))
    .sort((a, b) => {
      // Prefer textless backdrops (iso_639_1 === null), then higher vote count/avg
      const aTextless = a.iso_639_1 === null ? 1 : 0;
      const bTextless = b.iso_639_1 === null ? 1 : 0;
      if (aTextless !== bTextless) return bTextless - aTextless;
      return (b.vote_count ?? 0) - (a.vote_count ?? 0);
    })
    .slice(0, 10);

  for (const b of backdrops) {
    appendUniqueImage(collected, seen, {
      url: `https://image.tmdb.org/t/p/w1280${b.file_path}`,
      thumbUrl: `https://image.tmdb.org/t/p/w780${b.file_path}`,
      kind: 'backdrop',
    });
  }

  const posters = (data.posters ?? [])
    .filter((p) => typeof p.file_path === 'string' && p.file_path.startsWith('/'))
    .slice(0, 4);

  for (const p of posters) {
    appendUniqueImage(collected, seen, {
      url: `https://image.tmdb.org/t/p/w780${p.file_path}`,
      thumbUrl: `https://image.tmdb.org/t/p/w500${p.file_path}`,
      kind: 'poster',
    });
  }

  return collected;
}

async function fetchTvmazeSeriesImages(params: {
  imdbId: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaImage[]> {
  const lookupUrl = `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(
    params.imdbId,
  )}`;
  const show = await fetchJsonWithTimeout<TvmazeLookupShowResponse>(
    params.httpFetch,
    lookupUrl,
    {},
    Math.min(params.timeoutMs, 3000),
  );
  if (!show?.id) return [];

  const imagesUrl = `https://api.tvmaze.com/shows/${show.id}/images`;
  const rawImages = await fetchJsonWithTimeout<TvmazeShowImageItem[]>(
    params.httpFetch,
    imagesUrl,
    {},
    Math.min(params.timeoutMs, 3000),
  );
  if (!Array.isArray(rawImages)) return [];

  const collected: MediaImage[] = [];
  const seen = new Set<string>();

  // Prioritize backgrounds/banners first, then alternate posters
  const prioritized = [...rawImages].sort((a, b) => {
    const score = (type?: string) =>
      type === 'background' ? 3 : type === 'banner' ? 2 : type === 'poster' ? 1 : 0;
    return score(b.type) - score(a.type);
  });

  for (const entry of prioritized) {
    const orig = entry.resolutions?.original?.url?.trim();
    const med = entry.resolutions?.medium?.url?.trim();
    if (!orig && !med) continue;
    const kind: MediaImage['kind'] =
      entry.type === 'poster' ? 'poster' : 'backdrop';
    appendUniqueImage(collected, seen, {
      url: orig || med!,
      ...(med && med !== orig ? { thumbUrl: med } : {}),
      kind,
    });
  }

  return collected;
}

function extractCinemetaImages(
  meta: CinemetaMetaRaw,
  mediaType: MediaType,
): MediaImage[] {
  const collected: MediaImage[] = [];
  const seen = new Set<string>();

  if (meta.background?.trim()) {
    appendUniqueImage(collected, seen, {
      url: meta.background.trim(),
      kind: 'backdrop',
    });
  }

  if (mediaType === 'series' && Array.isArray(meta.videos)) {
    for (const ep of meta.videos) {
      if (collected.length >= 9) break;
      const thumb = ep.thumbnail?.trim();
      if (!thumb) continue;
      const epCode =
        typeof ep.season === 'number' && typeof ep.episode === 'number'
          ? `S${String(ep.season).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')}`
          : undefined;
      const epTitle = (ep.title ?? ep.name)?.trim();
      const caption = [epCode, epTitle].filter(Boolean).join(' · ') || undefined;
      appendUniqueImage(collected, seen, {
        url: thumb,
        kind: 'still',
        ...(caption ? { caption } : {}),
      });
    }
  }

  return collected;
}

export async function getMediaDetails(params: {
  mediaType: MediaType;
  imdbId: string;
  tmdbId?: number;
  tmdbApiKey?: string;
  skipExtraImages?: boolean;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaSearchResult | null> {
  const cleanId = params.imdbId.trim();
  if (!/^tt\d+$/.test(cleanId)) return null;

  const cacheSuffix = params.skipExtraImages
    ? 'hydrate'
    : params.tmdbApiKey
      ? 'tmdb'
      : 'base';
  const cacheKey = `${params.mediaType}:${cleanId}:${cacheSuffix}`;
  const now = Date.now();
  // When hydrating, reuse a richer `:base` entry if already cached
  if (params.skipExtraImages) {
    const baseCached = metaCache.get(`${params.mediaType}:${cleanId}:base`);
    if (baseCached && baseCached.expiresAt > now) {
      return baseCached.item;
    }
  }
  const cached = metaCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    // Refresh LRU order
    metaCache.delete(cacheKey);
    metaCache.set(cacheKey, cached);
    return cached.item;
  }
  if (cached) {
    metaCache.delete(cacheKey);
  }

  const url = `https://v3-cinemeta.strem.io/meta/${params.mediaType}/${encodeURIComponent(cleanId)}.json`;
  const data = await fetchJsonWithTimeout<CinemetaMetaDetailResponse>(
    params.httpFetch,
    url,
    {},
    params.timeoutMs,
  );
  const baseItem = data?.meta
    ? mapCinemetaMetaToResult(data.meta, params.mediaType, 'cinemeta')
    : null;

  let item: MediaSearchResult | null = baseItem;

  if (baseItem && data?.meta && !params.skipExtraImages) {
    const excludeUrls = new Set<string>();
    if (baseItem.posterUrl?.trim()) {
      excludeUrls.add(normalizeImageKey(baseItem.posterUrl));
    }

    const mergedImages: MediaImage[] = [];
    const seen = new Set<string>();

    // 1. TMDB gallery images (rich backdrops & alternate posters) when API key is available
    const tmdbKey = params.tmdbApiKey?.trim();
    if (tmdbKey) {
      const tmdbImages = await fetchTmdbImagesForTitle({
        mediaType: params.mediaType,
        imdbId: cleanId,
        tmdbId: params.tmdbId ?? baseItem.externalIds.tmdbId,
        tmdbApiKey: tmdbKey,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      for (const img of tmdbImages) {
        appendUniqueImage(mergedImages, seen, img, excludeUrls);
      }
    }

    // 2. Cinemeta background + series episode stills (always keyless)
    const cinemetaImages = extractCinemetaImages(data.meta, params.mediaType);
    for (const img of cinemetaImages) {
      appendUniqueImage(mergedImages, seen, img, excludeUrls);
    }

    // 3. TVMaze keyless fallback for series if we still have few photos
    if (params.mediaType === 'series' && mergedImages.length < 4) {
      const tvmazeImages = await fetchTvmazeSeriesImages({
        imdbId: cleanId,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      for (const img of tvmazeImages) {
        appendUniqueImage(mergedImages, seen, img, excludeUrls);
      }
    }

    const bestBackdrop =
      baseItem.backgroundUrl ??
      mergedImages.find((img) => img.kind === 'backdrop')?.url;

    item = {
      ...baseItem,
      ...(bestBackdrop ? { backgroundUrl: bestBackdrop } : {}),
      ...(mergedImages.length > 0 ? { images: mergedImages } : {}),
    };
  }

  if (metaCache.size >= MAX_META_CACHE_ENTRIES) {
    const oldestKey = metaCache.keys().next().value;
    if (oldestKey) metaCache.delete(oldestKey);
  }
  metaCache.set(cacheKey, {
    expiresAt: now + META_CACHE_TTL_MS,
    item,
  });

  return item;
}
