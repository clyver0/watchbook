import {
  classifyEpisodeStatus,
  compareEpisodePointers,
  normalizeIsoDate,
  type EpisodePointer,
  type ExternalIds,
  type NextEpisodeInfo,
  type SeasonSummary,
} from '@watchbook/shared';
import {
  fetchJsonWithTimeout,
  UpstreamHttpError,
  type HttpFetch,
} from './http.js';

interface TvmazeEpisode {
  season?: number;
  number?: number;
  name?: string;
  airdate?: string | null;
  airtime?: string | null;
}

interface TvmazeShow {
  id: number;
  status?: string | null;
  averageRuntime?: number | null;
  runtime?: number | null;
  externals?: { imdb?: string | null };
  _embedded?: {
    nextepisode?: TvmazeEpisode | null;
    previousepisode?: TvmazeEpisode | null;
    episodes?: TvmazeEpisode[] | null;
  };
}

interface CinemetaMetaResponse {
  meta?: {
    status?: string;
    videos?: Array<{
      season?: number;
      episode?: number;
      number?: number;
      title?: string;
      name?: string;
      released?: string;
    }>;
  };
}

interface TmdbFindResponse {
  tv_results?: Array<{ id?: number }>;
}

interface TmdbTvResponse {
  status?: string;
  next_episode_to_air?: {
    season_number?: number;
    episode_number?: number;
    name?: string;
    air_date?: string;
  } | null;
  last_episode_to_air?: {
    season_number?: number;
    episode_number?: number;
    name?: string;
    air_date?: string;
  } | null;
}

export interface EpisodeLookupResult {
  nextEpisode: NextEpisodeInfo;
  episodeSource?: string;
  resolvedTvmazeId?: number;
  resolvedImdbId?: string;
}

interface CatalogEpisodeItem {
  season?: number;
  episode?: number;
  airDate?: string;
}

function summarizeEpisodeCatalog(
  episodes: CatalogEpisodeItem[],
  clientToday: string,
): Pick<
  NextEpisodeInfo,
  | 'latestReleased'
  | 'totalSeasons'
  | 'totalEpisodes'
  | 'releasedEpisodes'
  | 'seasons'
> {
  const seasonMap = new Map<number, { episodeCount: number; releasedCount: number }>();
  let totalEpisodes = 0;
  let releasedEpisodes = 0;
  let latestReleased: EpisodePointer | undefined;

  for (const ep of episodes) {
    if (
      typeof ep.season !== 'number' ||
      ep.season < 1 ||
      typeof ep.episode !== 'number' ||
      ep.episode < 1
    ) {
      continue;
    }

    totalEpisodes++;
    const entry = seasonMap.get(ep.season) ?? {
      episodeCount: 0,
      releasedCount: 0,
    };
    entry.episodeCount++;

    const airDate = normalizeIsoDate(ep.airDate);
    const isReleased = airDate !== undefined && airDate <= clientToday;
    if (isReleased) {
      entry.releasedCount++;
      releasedEpisodes++;
      const pointer: EpisodePointer = { season: ep.season, episode: ep.episode };
      if (!latestReleased || compareEpisodePointers(pointer, latestReleased) > 0) {
        latestReleased = pointer;
      }
    }

    seasonMap.set(ep.season, entry);
  }

  if (seasonMap.size === 0) {
    return {};
  }

  const seasons: SeasonSummary[] = [...seasonMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([season, stats]) => ({
      season,
      episodeCount: stats.episodeCount,
      releasedCount: stats.releasedCount,
    }));

  return {
    ...(latestReleased
      ? { latestReleased }
      : { latestReleased: { season: 1, episode: 0 } }),
    totalSeasons: seasons.length,
    totalEpisodes,
    releasedEpisodes,
    seasons,
  };
}

function buildTvmazeResult(
  show: TvmazeShow,
  clientToday: string,
): EpisodeLookupResult {
  const nextEp = show._embedded?.nextepisode ?? null;
  const prevEp = show._embedded?.previousepisode ?? null;
  const embeddedEpisodes = Array.isArray(show._embedded?.episodes)
    ? show._embedded.episodes
    : [];

  const catalog = summarizeEpisodeCatalog(
    embeddedEpisodes.map((ep) => ({
      season: ep.season,
      episode: ep.number,
      airDate: ep.airdate ?? undefined,
    })),
    clientToday,
  );

  // If _embedded.episodes wasn't returned, still infer latestReleased from previousepisode
  const fallbackLatestReleased: EpisodePointer | undefined =
    !catalog.latestReleased &&
    typeof prevEp?.season === 'number' &&
    prevEp.season >= 1 &&
    typeof prevEp?.number === 'number' &&
    prevEp.number >= 1
      ? { season: prevEp.season, episode: prevEp.number }
      : undefined;

  const releaseStatus = classifyEpisodeStatus({
    nextAirDate: nextEp?.airdate,
    previousAirDate: prevEp?.airdate,
    todayDate: clientToday,
    showStatus: show.status,
    nextEpisode: nextEp,
  });

  const avgRuntime =
    typeof show.averageRuntime === 'number' && show.averageRuntime > 0
      ? Math.round(show.averageRuntime)
      : typeof show.runtime === 'number' && show.runtime > 0
        ? Math.round(show.runtime)
        : undefined;

  const chosen = nextEp ?? prevEp;
  const airDate = normalizeIsoDate(chosen?.airdate);
  const nextEpisode: NextEpisodeInfo = {
    ...(typeof chosen?.season === 'number' ? { season: chosen.season } : {}),
    ...(typeof chosen?.number === 'number' ? { episode: chosen.number } : {}),
    ...(chosen?.name ? { title: chosen.name } : {}),
    ...(airDate ? { airDate } : {}),
    ...(chosen?.airtime ? { airtime: chosen.airtime } : {}),
    releaseStatus,
    ...catalog,
    ...(avgRuntime ? { averageRuntimeMinutes: avgRuntime } : {}),
    ...(fallbackLatestReleased ? { latestReleased: fallbackLatestReleased } : {}),
  };

  return {
    nextEpisode,
    episodeSource: 'tvmaze',
    resolvedTvmazeId: show.id,
    ...(show.externals?.imdb ? { resolvedImdbId: show.externals.imdb } : {}),
  };
}

async function fetchFromTvmaze(params: {
  imdbId?: string;
  tvmazeId?: number;
  clientToday: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<EpisodeLookupResult | null> {
  let show: TvmazeShow | null = null;
  const embedQuery =
    'embed[]=nextepisode&embed[]=previousepisode&embed[]=episodes';

  if (params.tvmazeId) {
    const url = `https://api.tvmaze.com/shows/${params.tvmazeId}?${embedQuery}`;
    show = await fetchJsonWithTimeout<TvmazeShow>(
      params.httpFetch,
      url,
      {},
      params.timeoutMs,
    );
  } else if (params.imdbId) {
    const lookupUrl = `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(params.imdbId)}`;
    const lookedUp = await fetchJsonWithTimeout<TvmazeShow>(
      params.httpFetch,
      lookupUrl,
      {},
      params.timeoutMs,
    );
    if (lookedUp && typeof lookedUp.id === 'number') {
      if (lookedUp._embedded) {
        show = lookedUp;
      } else {
        const showUrl = `https://api.tvmaze.com/shows/${lookedUp.id}?${embedQuery}`;
        show = await fetchJsonWithTimeout<TvmazeShow>(
          params.httpFetch,
          showUrl,
          {},
          params.timeoutMs,
        );
      }
    }
  }

  if (!show || typeof show.id !== 'number') return null;
  return buildTvmazeResult(show, params.clientToday);
}

async function fetchFromCinemeta(params: {
  imdbId: string;
  clientToday: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<EpisodeLookupResult | null> {
  const url = `https://v3-cinemeta.strem.io/meta/series/${encodeURIComponent(params.imdbId)}.json`;
  const data = await fetchJsonWithTimeout<CinemetaMetaResponse>(
    params.httpFetch,
    url,
    {},
    params.timeoutMs,
  );
  const meta = data?.meta;
  if (!meta) return null;

  const videos = Array.isArray(meta.videos) ? meta.videos : [];
  type VideoItem = NonNullable<NonNullable<CinemetaMetaResponse['meta']>['videos']>[number];

  let nextEp: VideoItem | undefined;
  let nextDate: string | undefined;
  let prevEp: VideoItem | undefined;
  let prevDate: string | undefined;

  for (const video of videos) {
    const released = normalizeIsoDate(video.released);
    if (!released) continue;

    if (released >= params.clientToday) {
      if (!nextDate || released < nextDate) {
        nextDate = released;
        nextEp = video;
      }
    } else {
      if (!prevDate || released > prevDate) {
        prevDate = released;
        prevEp = video;
      }
    }
  }

  const releaseStatus = classifyEpisodeStatus({
    nextAirDate: nextDate,
    previousAirDate: prevDate,
    todayDate: params.clientToday,
    showStatus: meta.status,
    nextEpisode: nextEp,
  });

  const chosen = nextEp ?? prevEp;
  const chosenEpNumber = chosen?.episode ?? chosen?.number;
  const chosenAirDate = nextDate ?? prevDate;

  const catalog = summarizeEpisodeCatalog(
    videos.map((v) => ({
      season: v.season,
      episode: v.episode ?? v.number,
      airDate: v.released,
    })),
    params.clientToday,
  );

  return {
    nextEpisode: {
      ...(typeof chosen?.season === 'number' ? { season: chosen.season } : {}),
      ...(typeof chosenEpNumber === 'number' ? { episode: chosenEpNumber } : {}),
      ...(chosen?.title || chosen?.name
        ? { title: chosen.title ?? chosen.name }
        : {}),
      ...(chosenAirDate ? { airDate: chosenAirDate } : {}),
      releaseStatus,
      ...catalog,
    },
    episodeSource: 'cinemeta',
  };
}

async function fetchFromTmdb(params: {
  imdbId?: string;
  tmdbId?: number;
  clientToday: string;
  tmdbApiKey: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<EpisodeLookupResult | null> {
  let tmdbId = params.tmdbId;
  if (!tmdbId && params.imdbId) {
    const findUrl = `https://api.themoviedb.org/3/find/${encodeURIComponent(params.imdbId)}?external_source=imdb_id&api_key=${encodeURIComponent(params.tmdbApiKey)}`;
    const findRes = await fetchJsonWithTimeout<TmdbFindResponse>(
      params.httpFetch,
      findUrl,
      {},
      params.timeoutMs,
    );
    tmdbId = findRes?.tv_results?.[0]?.id;
  }

  if (!tmdbId) return null;

  const tvUrl = `https://api.themoviedb.org/3/tv/${tmdbId}?api_key=${encodeURIComponent(params.tmdbApiKey)}`;
  const tv = await fetchJsonWithTimeout<TmdbTvResponse>(
    params.httpFetch,
    tvUrl,
    {},
    params.timeoutMs,
  );

  const nextEp = tv.next_episode_to_air ?? null;
  const prevEp = tv.last_episode_to_air ?? null;

  const releaseStatus = classifyEpisodeStatus({
    nextAirDate: nextEp?.air_date,
    previousAirDate: prevEp?.air_date,
    todayDate: params.clientToday,
    showStatus: tv.status,
    nextEpisode: nextEp,
  });

  const chosen = nextEp ?? prevEp;
  const airDate = normalizeIsoDate(chosen?.air_date);

  return {
    nextEpisode: {
      ...(typeof chosen?.season_number === 'number'
        ? { season: chosen.season_number }
        : {}),
      ...(typeof chosen?.episode_number === 'number'
        ? { episode: chosen.episode_number }
        : {}),
      ...(chosen?.name ? { title: chosen.name } : {}),
      ...(airDate ? { airDate } : {}),
      releaseStatus,
    },
    episodeSource: 'tmdb',
  };
}

export async function fetchNextEpisodeInfo(params: {
  externalIds: ExternalIds;
  cachedTvmazeId?: number | null;
  clientToday: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
  tmdbApiKey?: string;
}): Promise<EpisodeLookupResult> {
  const tvmazeId = params.externalIds.tvmazeId ?? params.cachedTvmazeId ?? undefined;
  const imdbId = params.externalIds.imdbId;

  if (!tvmazeId && !imdbId && !(params.tmdbApiKey && params.externalIds.tmdbId)) {
    return {
      nextEpisode: { releaseStatus: 'unknown' },
    };
  }

  let hadUpstreamError = false;

  if (tvmazeId || imdbId) {
    try {
      const tvmazeRes = await fetchFromTvmaze({
        imdbId,
        tvmazeId,
        clientToday: params.clientToday,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      if (tvmazeRes) return tvmazeRes;
    } catch (err) {
      if (!(err instanceof UpstreamHttpError && err.status === 404)) {
        hadUpstreamError = true;
      }
    }
  }

  if (imdbId) {
    try {
      const cinemetaRes = await fetchFromCinemeta({
        imdbId,
        clientToday: params.clientToday,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      if (cinemetaRes) return cinemetaRes;
    } catch (err) {
      if (!(err instanceof UpstreamHttpError && err.status === 404)) {
        hadUpstreamError = true;
      }
    }
  }

  if (params.tmdbApiKey && (imdbId || params.externalIds.tmdbId)) {
    try {
      const tmdbRes = await fetchFromTmdb({
        imdbId,
        tmdbId: params.externalIds.tmdbId,
        clientToday: params.clientToday,
        tmdbApiKey: params.tmdbApiKey,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      if (tmdbRes) return tmdbRes;
    } catch (err) {
      if (!(err instanceof UpstreamHttpError && err.status === 404)) {
        hadUpstreamError = true;
      }
    }
  }

  if (hadUpstreamError) {
    throw new Error('All upstream episode providers failed');
  }

  return {
    nextEpisode: { releaseStatus: 'unknown' },
  };
}
