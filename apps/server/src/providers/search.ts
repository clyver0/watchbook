import {
  parseAwardsSummary,
  type ExternalIds,
  type MediaSearchResult,
  type MediaSearchType,
  type MediaType,
  type PersonSuggestion,
} from '@watchbook/shared';
import { fetchJsonWithTimeout, type HttpFetch } from './http.js';

export interface CinemetaMetaRaw {
  id?: string;
  type?: string;
  name?: string;
  releaseInfo?: string;
  year?: number | string;
  poster?: string;
  background?: string;
  description?: string;
  imdb_id?: string;
  moviedb_id?: number | string;
  imdbRating?: number | string;
  runtime?: string | number;
  genres?: string[];
  genre?: string[];
  trailers?: Array<{ source?: string; type?: string }>;
  trailerStreams?: Array<{ title?: string; ytId?: string }>;
  director?: string[] | string;
  cast?: string[];
  writer?: string[] | string;
  country?: string;
  awards?: string;
  videos?: Array<{
    id?: string;
    title?: string;
    name?: string;
    season?: number;
    episode?: number;
    thumbnail?: string;
    overview?: string;
  }>;
}

interface CinemetaSearchResponse {
  metas?: CinemetaMetaRaw[];
}

interface ImdbSuggestionResponse {
  d?: Array<{
    id?: string;
    l?: string;
    s?: string;
    rank?: number;
    qid?: string;
    q?: string;
    y?: number;
    i?: { imageUrl?: string };
  }>;
}

interface TvmazeSearchItem {
  show?: {
    id?: number;
    name?: string;
    premiered?: string;
    summary?: string;
    image?: { medium?: string; original?: string };
    externals?: { imdb?: string | null };
  };
}

export function parseYear(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return raw >= 1880 && raw <= 2100 ? raw : undefined;
  }
  if (typeof raw === 'string') {
    const match = /(\d{4})/.exec(raw);
    if (match) {
      const y = Number(match[1]);
      if (y >= 1880 && y <= 2100) return y;
    }
  }
  return undefined;
}

export function parseImdbRating(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw > 0 && raw <= 10) return Math.round(raw * 10) / 10;
    return undefined;
  }
  if (typeof raw === 'string') {
    const num = Number.parseFloat(raw.trim());
    if (Number.isFinite(num) && num > 0 && num <= 10) {
      return Math.round(num * 10) / 10;
    }
  }
  return undefined;
}

export function parseRuntimeMinutes(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const hm = /(\d+)\s*h(?:\s*(\d+)\s*m)?/i.exec(trimmed);
    if (hm) {
      const hours = Number.parseInt(hm[1]!, 10);
      const mins = hm[2] ? Number.parseInt(hm[2], 10) : 0;
      const total = hours * 60 + mins;
      if (total > 0 && total <= 1200) return total;
    }
    const m = /(\d+)\s*(?:min|m\b)?/i.exec(trimmed);
    if (m) {
      const mins = Number.parseInt(m[1]!, 10);
      if (mins > 0 && mins <= 1200) return mins;
    }
  }
  return undefined;
}

export function buildYoutubeSearchTrailerUrl(
  title: string,
  year?: number,
): string {
  const q = `${title}${year ? ` ${year}` : ''} official trailer`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

export function extractTrailerInfo(
  meta: Pick<CinemetaMetaRaw, 'trailers' | 'trailerStreams'>,
  title: string,
  year?: number,
): { trailerYoutubeId?: string; trailerUrl: string } {
  const ytId =
    meta.trailerStreams?.find((t) => t.ytId?.trim())?.ytId?.trim() ??
    meta.trailers?.find((t) => t.source?.trim())?.source?.trim();
  if (ytId && /^[A-Za-z0-9_-]{6,20}$/.test(ytId)) {
    return {
      trailerYoutubeId: ytId,
      trailerUrl: `https://www.youtube.com/watch?v=${ytId}`,
    };
  }
  return {
    trailerUrl: buildYoutubeSearchTrailerUrl(title, year),
  };
}

function parseStringListField(raw: string[] | string | undefined): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((entry) => entry.trim()).filter(Boolean)),
    );
  }
  if (typeof raw === 'string' && raw.trim()) {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean),
      ),
    );
  }
  return [];
}

function parsePositiveIntId(raw: number | string | undefined): number | undefined {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return undefined;
}

export function mapCinemetaMetaToResult(
  meta: CinemetaMetaRaw,
  mediaType: MediaType,
  source = 'cinemeta',
): MediaSearchResult | null {
  const title = meta.name?.trim();
  if (!title) return null;

  const rawId = meta.imdb_id ?? meta.id;
  const imdbId =
    typeof rawId === 'string' && rawId.startsWith('tt') ? rawId : undefined;
  const tmdbId = parsePositiveIntId(meta.moviedb_id);
  const year = parseYear(meta.year ?? meta.releaseInfo);
  const imdbRating = parseImdbRating(meta.imdbRating);
  const runtimeMinutes = parseRuntimeMinutes(meta.runtime);
  const rawGenres = Array.isArray(meta.genres)
    ? meta.genres
    : Array.isArray(meta.genre)
      ? meta.genre
      : [];
  const genres = Array.from(
    new Set(rawGenres.map((g) => g.trim()).filter(Boolean)),
  );
  const director = parseStringListField(meta.director);
  const cast = Array.isArray(meta.cast)
    ? meta.cast.map((c) => c.trim()).filter(Boolean).slice(0, 12)
    : [];
  const writer = parseStringListField(meta.writer);
  const awards = meta.awards?.trim() || undefined;
  const awardsSummary = awards ? parseAwardsSummary(awards) : undefined;
  const trailer = extractTrailerInfo(meta, title, year);
  const externalIds: ExternalIds = {
    ...(imdbId ? { imdbId } : {}),
    ...(tmdbId !== undefined ? { tmdbId } : {}),
  };

  return {
    mediaType,
    title,
    ...(year !== undefined ? { year } : {}),
    ...(meta.poster ? { posterUrl: meta.poster } : {}),
    ...(meta.background ? { backgroundUrl: meta.background } : {}),
    ...(meta.description?.trim() ? { overview: meta.description.trim() } : {}),
    ...(genres.length > 0 ? { genres } : {}),
    ...(imdbRating !== undefined ? { imdbRating } : {}),
    ...(runtimeMinutes !== undefined ? { runtimeMinutes } : {}),
    ...(trailer.trailerYoutubeId
      ? { trailerYoutubeId: trailer.trailerYoutubeId }
      : {}),
    trailerUrl: trailer.trailerUrl,
    ...(director.length > 0 ? { director } : {}),
    ...(cast.length > 0 ? { cast } : {}),
    ...(writer.length > 0 ? { writer } : {}),
    ...(meta.country?.trim() ? { country: meta.country.trim() } : {}),
    ...(awards ? { awards } : {}),
    ...(awardsSummary ? { awardsSummary } : {}),
    externalIds,
    source,
  };
}

function stripHtml(html?: string | null): string | undefined {
  if (!html) return undefined;
  const cleaned = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || undefined;
}

async function searchCinemeta(
  query: string,
  mediaType: MediaType,
  httpFetch: HttpFetch,
  timeoutMs: number,
): Promise<MediaSearchResult[]> {
  const url = `https://v3-cinemeta.strem.io/catalog/${mediaType}/top/search=${encodeURIComponent(query)}.json`;
  const data = await fetchJsonWithTimeout<CinemetaSearchResponse>(
    httpFetch,
    url,
    {},
    timeoutMs,
  );
  const metas = Array.isArray(data?.metas) ? data.metas : [];
  const results: MediaSearchResult[] = [];

  for (const meta of metas) {
    const mapped = mapCinemetaMetaToResult(meta, mediaType, 'cinemeta');
    if (mapped) results.push(mapped);
  }

  return results;
}

async function searchImdbSuggestion(
  query: string,
  type: MediaSearchType,
  httpFetch: HttpFetch,
  timeoutMs: number,
): Promise<{ results: MediaSearchResult[]; people: PersonSuggestion[] }> {
  const url = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(query)}.json`;
  const data = await fetchJsonWithTimeout<ImdbSuggestionResponse>(
    httpFetch,
    url,
    {},
    timeoutMs,
  );
  const list = Array.isArray(data?.d) ? data.d : [];
  const results: MediaSearchResult[] = [];
  const rawPeople: Array<{
    person: PersonSuggestion;
    rank: number;
    index: number;
  }> = [];

  list.forEach((item, index) => {
    const label = item.l?.trim();
    const id = item.id?.trim();
    if (!label || !id) return;

    if (id.startsWith('nm')) {
      const knownFor = item.s?.trim() || undefined;
      const imageUrl = item.i?.imageUrl?.trim() || undefined;
      rawPeople.push({
        person: {
          id,
          name: label,
          ...(knownFor ? { knownFor } : {}),
          ...(imageUrl ? { imageUrl } : {}),
          source: 'imdb',
        },
        rank:
          typeof item.rank === 'number' && Number.isFinite(item.rank)
            ? item.rank
            : Number.POSITIVE_INFINITY,
        index,
      });
      return;
    }

    if (!id.startsWith('tt')) return;

    const qid = (item.qid ?? item.q ?? '').toLowerCase();
    let mediaType: MediaType | null = null;
    if (qid === 'movie' || qid === 'tvmovie' || qid === 'feature') {
      mediaType = 'movie';
    } else if (
      qid === 'tvseries' ||
      qid === 'tvminiseries' ||
      qid === 'tv series' ||
      qid === 'tv mini series'
    ) {
      mediaType = 'series';
    }
    if (!mediaType) return;
    if (type !== 'all' && mediaType !== type) return;

    const year = parseYear(item.y);
    results.push({
      mediaType,
      title: label,
      ...(year !== undefined ? { year } : {}),
      ...(item.i?.imageUrl ? { posterUrl: item.i.imageUrl } : {}),
      trailerUrl: buildYoutubeSearchTrailerUrl(label, year),
      externalIds: { imdbId: id },
      source: 'imdb_suggestion',
    });
  });

  rawPeople.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.index - b.index;
  });

  const seenPeople = new Set<string>();
  const people: PersonSuggestion[] = [];
  for (const entry of rawPeople) {
    if (seenPeople.has(entry.person.id)) continue;
    seenPeople.add(entry.person.id);
    people.push(entry.person);
    if (people.length >= 8) break;
  }

  return { results, people };
}

interface TmdbSearchPersonItem {
  id?: number;
  name?: string;
  known_for_department?: string;
  profile_path?: string | null;
  known_for?: Array<{ title?: string; name?: string }>;
}

interface TmdbSearchPersonResponse {
  results?: TmdbSearchPersonItem[];
}

const PEOPLE_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_PEOPLE_CACHE_ENTRIES = 300;
const peopleProfileCache = new Map<
  string,
  { expiresAt: number; people: PersonSuggestion[] }
>();

export function clearPeopleProfileCache(): void {
  peopleProfileCache.clear();
}

async function searchTmdbPeopleProfiles(
  query: string,
  tmdbApiKey: string,
  httpFetch: HttpFetch,
  timeoutMs: number,
): Promise<PersonSuggestion[]> {
  const url = `https://api.themoviedb.org/3/search/person?api_key=${encodeURIComponent(tmdbApiKey)}&query=${encodeURIComponent(query)}`;
  const data = await fetchJsonWithTimeout<TmdbSearchPersonResponse>(
    httpFetch,
    url,
    {},
    timeoutMs,
  );
  const items = Array.isArray(data?.results) ? data.results : [];
  const out: PersonSuggestion[] = [];

  for (const item of items.slice(0, 8)) {
    const name = item.name?.trim();
    if (!name || typeof item.id !== 'number') continue;
    const credits = (item.known_for ?? [])
      .map((k) => k.title?.trim() || k.name?.trim())
      .filter((t): t is string => Boolean(t))
      .slice(0, 2);
    const dept = item.known_for_department?.trim();
    const knownForParts = [dept, ...credits].filter(Boolean);
    const imageUrl = item.profile_path
      ? `https://image.tmdb.org/t/p/w185${item.profile_path}`
      : undefined;
    out.push({
      id: `tmdb:${item.id}`,
      name,
      ...(knownForParts.length > 0 ? { knownFor: knownForParts.join(', ') } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      source: 'tmdb',
    });
  }

  return out;
}

export async function searchPeopleProfiles(params: {
  query: string;
  limit?: number;
  tmdbApiKey?: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<PersonSuggestion[]> {
  const trimmed = params.query.trim();
  if (trimmed.length < 2) return [];
  const limit = Math.max(1, Math.min(12, params.limit ?? 8));
  const cacheKey = `${params.tmdbApiKey ? 'tmdb' : 'imdb'}:${trimmed.toLowerCase()}`;
  const now = Date.now();
  const cached = peopleProfileCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    peopleProfileCache.delete(cacheKey);
    peopleProfileCache.set(cacheKey, cached);
    return cached.people.slice(0, limit);
  }
  if (cached) {
    peopleProfileCache.delete(cacheKey);
  }

  const [imdbSettled, tmdbSettled] = await Promise.allSettled([
    searchImdbSuggestion(trimmed, 'all', params.httpFetch, params.timeoutMs),
    params.tmdbApiKey
      ? searchTmdbPeopleProfiles(
          trimmed,
          params.tmdbApiKey,
          params.httpFetch,
          params.timeoutMs,
        )
      : Promise.resolve<PersonSuggestion[]>([]),
  ]);

  const imdbPeople =
    imdbSettled.status === 'fulfilled' ? imdbSettled.value.people : [];
  const tmdbPeople =
    tmdbSettled.status === 'fulfilled' ? tmdbSettled.value : [];

  const mergedByKey = new Map<string, PersonSuggestion>();
  for (const person of [...imdbPeople, ...tmdbPeople]) {
    const key = normalizeForMatch(person.name);
    if (!key) continue;
    const existing = mergedByKey.get(key);
    if (!existing) {
      mergedByKey.set(key, person);
    } else {
      mergedByKey.set(key, {
        ...existing,
        imageUrl: existing.imageUrl ?? person.imageUrl,
        knownFor: existing.knownFor ?? person.knownFor,
      });
    }
  }

  const people = Array.from(mergedByKey.values()).slice(0, 12);

  if (peopleProfileCache.size >= MAX_PEOPLE_CACHE_ENTRIES) {
    const oldest = peopleProfileCache.keys().next().value;
    if (oldest) peopleProfileCache.delete(oldest);
  }
  peopleProfileCache.set(cacheKey, {
    expiresAt: now + PEOPLE_CACHE_TTL_MS,
    people,
  });

  return people.slice(0, limit);
}

async function searchTvmaze(
  query: string,
  httpFetch: HttpFetch,
  timeoutMs: number,
): Promise<MediaSearchResult[]> {
  const url = `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`;
  const data = await fetchJsonWithTimeout<TvmazeSearchItem[]>(
    httpFetch,
    url,
    {},
    timeoutMs,
  );
  if (!Array.isArray(data)) return [];

  const results: MediaSearchResult[] = [];
  for (const entry of data) {
    const show = entry.show;
    const title = show?.name?.trim();
    if (!show || !title || typeof show.id !== 'number') continue;

    const year = parseYear(show.premiered);
    const posterUrl = show.image?.medium ?? show.image?.original;
    const overview = stripHtml(show.summary);
    const imdbId = show.externals?.imdb?.trim() || undefined;

    results.push({
      mediaType: 'series',
      title,
      ...(year !== undefined ? { year } : {}),
      ...(posterUrl ? { posterUrl } : {}),
      ...(overview ? { overview } : {}),
      externalIds: {
        tvmazeId: show.id,
        ...(imdbId ? { imdbId } : {}),
      },
      source: 'tvmaze',
    });
  }

  return results;
}

function dedupeResults(items: MediaSearchResult[]): MediaSearchResult[] {
  const seen = new Map<string, number>();
  const out: MediaSearchResult[] = [];

  for (const item of items) {
    const key = item.externalIds.imdbId
      ? `${item.mediaType}:${item.externalIds.imdbId}`
      : item.externalIds.tvmazeId
        ? `${item.mediaType}:tvmaze:${item.externalIds.tvmazeId}`
        : `${item.mediaType}:${item.title.toLowerCase()}:${item.year ?? ''}`;
    const existingIdx = seen.get(key);
    if (existingIdx !== undefined) {
      const existing = out[existingIdx]!;
      out[existingIdx] = {
        ...existing,
        posterUrl: existing.posterUrl ?? item.posterUrl,
        backgroundUrl: existing.backgroundUrl ?? item.backgroundUrl,
        overview: existing.overview ?? item.overview,
        year: existing.year ?? item.year,
        genres: existing.genres?.length ? existing.genres : item.genres,
        imdbRating: existing.imdbRating ?? item.imdbRating,
        runtimeMinutes: existing.runtimeMinutes ?? item.runtimeMinutes,
        trailerYoutubeId: existing.trailerYoutubeId ?? item.trailerYoutubeId,
        trailerUrl:
          existing.trailerYoutubeId
            ? existing.trailerUrl
            : item.trailerYoutubeId
              ? item.trailerUrl
              : (existing.trailerUrl ?? item.trailerUrl),
        director: existing.director?.length ? existing.director : item.director,
        cast: existing.cast?.length ? existing.cast : item.cast,
        writer: existing.writer?.length ? existing.writer : item.writer,
        country: existing.country ?? item.country,
        awards: existing.awards ?? item.awards,
        awardsSummary: existing.awardsSummary ?? item.awardsSummary,
        externalIds: {
          ...item.externalIds,
          ...existing.externalIds,
        },
      };
      continue;
    }
    seen.set(key, out.length);
    out.push(item);
  }

  return out;
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function titleRelevanceScore(title: string, normalizedQuery: string): number {
  const normTitle = normalizeForMatch(title);
  const normQuery = normalizeForMatch(normalizedQuery);
  if (!normTitle || !normQuery) return 0;
  if (normTitle === normQuery) return 4;
  if (normTitle.startsWith(normQuery)) return 3;
  if (normTitle.includes(normQuery)) return 2;
  const tokens = normQuery.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => normTitle.includes(t))) {
    return 1;
  }
  return 0;
}

export async function searchMediaWithPeople(params: {
  query: string;
  type: MediaSearchType;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<{ results: MediaSearchResult[]; people: PersonSuggestion[] }> {
  const query = params.query.trim();
  if (!query) return { results: [], people: [] };

  const cinemetaTypes: MediaType[] =
    params.type === 'all' ? ['movie', 'series'] : [params.type];

  // Query Cinemeta and IMDb Suggestion in parallel:
  // - Cinemeta provides rich overviews and broad catalog coverage.
  // - IMDb Suggestion is popularity-ranked, extracts people suggestions, and provides
  //   verified m.media-amazon.com poster URLs.
  const [cinemetaSettled, imdbSettled] = await Promise.all([
    Promise.allSettled(
      cinemetaTypes.map((mt) =>
        searchCinemeta(query, mt, params.httpFetch, params.timeoutMs),
      ),
    ),
    Promise.allSettled([
      searchImdbSuggestion(
        query,
        params.type,
        params.httpFetch,
        params.timeoutMs,
      ),
    ]),
  ]);

  const cinemetaResults: MediaSearchResult[] = [];
  for (const res of cinemetaSettled) {
    if (res.status === 'fulfilled') {
      cinemetaResults.push(...res.value);
    }
  }

  const imdbPayload =
    imdbSettled[0]?.status === 'fulfilled'
      ? imdbSettled[0].value
      : { results: [], people: [] };
  const imdbResults = imdbPayload.results;
  const people = imdbPayload.people;

  const imdbByKey = new Map<
    string,
    { item: MediaSearchResult; rank: number }
  >();
  imdbResults.forEach((item, rank) => {
    if (item.externalIds.imdbId) {
      imdbByKey.set(`${item.mediaType}:${item.externalIds.imdbId}`, {
        item,
        rank,
      });
    }
  });

  const merged: Array<{
    item: MediaSearchResult;
    imdbRank: number;
    fromCinemeta: boolean;
    originalIndex: number;
  }> = [];
  const seenImdbKeys = new Set<string>();

  for (const cm of cinemetaResults) {
    const imdbKey = cm.externalIds.imdbId
      ? `${cm.mediaType}:${cm.externalIds.imdbId}`
      : null;
    const imdbMatch = imdbKey ? imdbByKey.get(imdbKey) : undefined;
    if (imdbKey && imdbMatch) {
      seenImdbKeys.add(imdbKey);
      merged.push({
        item: {
          ...cm,
          // Prefer IMDb's verified imageUrl over Cinemeta's synthesized Metahub URL
          posterUrl: imdbMatch.item.posterUrl ?? cm.posterUrl,
          year: cm.year ?? imdbMatch.item.year,
        },
        imdbRank: imdbMatch.rank,
        fromCinemeta: true,
        originalIndex: merged.length,
      });
    } else {
      merged.push({
        item: cm,
        imdbRank: Number.POSITIVE_INFINITY,
        fromCinemeta: true,
        originalIndex: merged.length,
      });
    }
  }

  imdbResults.forEach((im, rank) => {
    const imdbKey = im.externalIds.imdbId
      ? `${im.mediaType}:${im.externalIds.imdbId}`
      : null;
    if (imdbKey && seenImdbKeys.has(imdbKey)) return;
    merged.push({
      item: im,
      imdbRank: rank,
      fromCinemeta: false,
      originalIndex: merged.length,
    });
  });

  // Fallback to TVMaze when Cinemeta fails/returns empty for series
  if (
    cinemetaResults.length === 0 &&
    (params.type === 'all' || params.type === 'series')
  ) {
    const tvmazeSettled = await Promise.allSettled([
      searchTvmaze(query, params.httpFetch, params.timeoutMs),
    ]);
    if (tvmazeSettled[0]?.status === 'fulfilled') {
      for (const tv of tvmazeSettled[0].value) {
        merged.push({
          item: tv,
          imdbRank: Number.POSITIVE_INFINITY,
          fromCinemeta: false,
          originalIndex: merged.length,
        });
      }
    }
  }

  const normalizedQuery = query.toLowerCase();
  const foldedQuery = normalizeForMatch(query);
  const queryTokens = foldedQuery.split(/\s+/).filter(Boolean);
  const topPerson = people[0];
  const isStrongPersonMatch = Boolean(
    topPerson &&
      queryTokens.length > 0 &&
      queryTokens.every((token) =>
        normalizeForMatch(topPerson.name).includes(token),
      ),
  );
  const hasExactImdbTitleMatch = imdbResults.some(
    (im) => normalizeForMatch(im.title) === foldedQuery,
  );
  const isPersonQuery = isStrongPersonMatch && !hasExactImdbTitleMatch;

  const isNameMentionDoc = (entry: (typeof merged)[number]): boolean => {
    const isDoc = (entry.item.genres ?? []).some(
      (g) => g.toLowerCase() === 'documentary',
    );
    const titleMatchesPerson =
      queryTokens.length > 0 &&
      queryTokens.every((t) => normalizeForMatch(entry.item.title).includes(t));
    return (isDoc && titleMatchesPerson) || (!entry.fromCinemeta && titleMatchesPerson);
  };

  merged.sort((a, b) => {
    if (isPersonQuery) {
      const docA = isNameMentionDoc(a) ? 1 : 0;
      const docB = isNameMentionDoc(b) ? 1 : 0;
      if (docA !== docB) return docA - docB;

      const cmA = a.fromCinemeta ? 1 : 0;
      const cmB = b.fromCinemeta ? 1 : 0;
      if (cmA !== cmB) return cmB - cmA;

      const hasPosterA = a.item.posterUrl ? 1 : 0;
      const hasPosterB = b.item.posterUrl ? 1 : 0;
      if (hasPosterA !== hasPosterB) return hasPosterB - hasPosterA;

      return a.originalIndex - b.originalIndex;
    }

    const relA = titleRelevanceScore(a.item.title, normalizedQuery);
    const relB = titleRelevanceScore(b.item.title, normalizedQuery);
    if (relA !== relB) return relB - relA;

    if (a.imdbRank !== b.imdbRank) return a.imdbRank - b.imdbRank;

    const hasPosterA = a.item.posterUrl ? 1 : 0;
    const hasPosterB = b.item.posterUrl ? 1 : 0;
    if (hasPosterA !== hasPosterB) return hasPosterB - hasPosterA;

    return a.originalIndex - b.originalIndex;
  });

  const resultCap = isPersonQuery || params.type === 'all' ? 40 : 25;
  return {
    results: dedupeResults(merged.map((m) => m.item)).slice(0, resultCap),
    people,
  };
}

export async function searchMedia(params: {
  query: string;
  type: MediaSearchType;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaSearchResult[]> {
  const { results } = await searchMediaWithPeople(params);
  return results;
}

export async function resolveExternalIdsByTitle(params: {
  title: string;
  year?: number;
  mediaType: MediaType;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<ExternalIds | null> {
  const candidates = await searchMedia({
    query: params.title,
    type: params.mediaType,
    httpFetch: params.httpFetch,
    timeoutMs: params.timeoutMs,
  });

  if (candidates.length === 0) return null;

  const normalizedTitle = params.title.trim().toLowerCase();
  const exactYearMatch = candidates.find(
    (c) =>
      c.title.trim().toLowerCase() === normalizedTitle &&
      (params.year === undefined || c.year === params.year) &&
      (c.externalIds.imdbId || c.externalIds.tvmazeId),
  );
  if (exactYearMatch) return exactYearMatch.externalIds;

  const titleMatch = candidates.find(
    (c) =>
      c.title.trim().toLowerCase() === normalizedTitle &&
      (c.externalIds.imdbId || c.externalIds.tvmazeId),
  );
  if (titleMatch) return titleMatch.externalIds;

  const firstWithId = candidates.find(
    (c) => c.externalIds.imdbId || c.externalIds.tvmazeId,
  );
  return firstWithId ? firstWithId.externalIds : null;
}
