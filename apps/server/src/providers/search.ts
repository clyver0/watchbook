import type {
  ExternalIds,
  MediaSearchResult,
  MediaSearchType,
  MediaType,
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
  imdbRating?: number | string;
  runtime?: string | number;
  genres?: string[];
  genre?: string[];
  trailers?: Array<{ source?: string; type?: string }>;
  trailerStreams?: Array<{ title?: string; ytId?: string }>;
  director?: string[] | string;
  cast?: string[];
  country?: string;
  awards?: string;
}

interface CinemetaSearchResponse {
  metas?: CinemetaMetaRaw[];
}

interface ImdbSuggestionResponse {
  d?: Array<{
    id?: string;
    l?: string;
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
  const director = Array.isArray(meta.director)
    ? meta.director.map((d) => d.trim()).filter(Boolean)
    : typeof meta.director === 'string' && meta.director.trim()
      ? [meta.director.trim()]
      : [];
  const cast = Array.isArray(meta.cast)
    ? meta.cast.map((c) => c.trim()).filter(Boolean).slice(0, 8)
    : [];
  const trailer = extractTrailerInfo(meta, title, year);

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
    ...(meta.country?.trim() ? { country: meta.country.trim() } : {}),
    ...(meta.awards?.trim() ? { awards: meta.awards.trim() } : {}),
    externalIds: imdbId ? { imdbId } : {},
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
): Promise<MediaSearchResult[]> {
  const url = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(query)}.json`;
  const data = await fetchJsonWithTimeout<ImdbSuggestionResponse>(
    httpFetch,
    url,
    {},
    timeoutMs,
  );
  const list = Array.isArray(data?.d) ? data.d : [];
  const results: MediaSearchResult[] = [];

  for (const item of list) {
    const title = item.l?.trim();
    const id = item.id?.trim();
    if (!title || !id || !id.startsWith('tt')) continue;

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
    if (!mediaType) continue;
    if (type !== 'all' && mediaType !== type) continue;

    const year = parseYear(item.y);
    results.push({
      mediaType,
      title,
      ...(year !== undefined ? { year } : {}),
      ...(item.i?.imageUrl ? { posterUrl: item.i.imageUrl } : {}),
      trailerUrl: buildYoutubeSearchTrailerUrl(title, year),
      externalIds: { imdbId: id },
      source: 'imdb_suggestion',
    });
  }

  return results;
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
        country: existing.country ?? item.country,
        awards: existing.awards ?? item.awards,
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

function titleRelevanceScore(title: string, normalizedQuery: string): number {
  const normTitle = title.trim().toLowerCase();
  if (normTitle === normalizedQuery) return 4;
  if (normTitle.startsWith(normalizedQuery)) return 3;
  if (normTitle.includes(normalizedQuery)) return 2;
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => normTitle.includes(t))) {
    return 1;
  }
  return 0;
}

export async function searchMedia(params: {
  query: string;
  type: MediaSearchType;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<MediaSearchResult[]> {
  const query = params.query.trim();
  if (!query) return [];

  const cinemetaTypes: MediaType[] =
    params.type === 'all' ? ['movie', 'series'] : [params.type];

  // Query Cinemeta and IMDb Suggestion in parallel:
  // - Cinemeta provides rich overviews and broad catalog coverage.
  // - IMDb Suggestion is popularity-ranked and provides verified m.media-amazon.com
  //   poster URLs (avoiding Cinemeta's synthesized Metahub URLs that often 404).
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

  const imdbResults: MediaSearchResult[] =
    imdbSettled[0]?.status === 'fulfilled' ? imdbSettled[0].value : [];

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
        originalIndex: merged.length,
      });
    } else {
      merged.push({
        item: cm,
        imdbRank: Number.POSITIVE_INFINITY,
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
          originalIndex: merged.length,
        });
      }
    }
  }

  const normalizedQuery = query.toLowerCase();
  merged.sort((a, b) => {
    const relA = titleRelevanceScore(a.item.title, normalizedQuery);
    const relB = titleRelevanceScore(b.item.title, normalizedQuery);
    if (relA !== relB) return relB - relA;

    if (a.imdbRank !== b.imdbRank) return a.imdbRank - b.imdbRank;

    const hasPosterA = a.item.posterUrl ? 1 : 0;
    const hasPosterB = b.item.posterUrl ? 1 : 0;
    if (hasPosterA !== hasPosterB) return hasPosterB - hasPosterA;

    return a.originalIndex - b.originalIndex;
  });

  return dedupeResults(merged.map((m) => m.item)).slice(0, 20);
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
