import { format } from 'date-fns';
import type {
  EpisodePointer,
  EpisodeReleaseStatus,
  IsoDateString,
  NextEpisodeInfo,
  SeasonSummary,
  SeriesProgress,
} from './types.js';

export interface ClassifyEpisodeStatusInput {
  nextAirDate?: string | null;
  previousAirDate?: string | null;
  todayDate: string;
  showStatus?: string | null;
  hasNextEpisode?: boolean;
  nextEpisode?: unknown;
}

export function normalizeIsoDate(value?: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : undefined;
}

export function getLocalIsoDate(date: Date = new Date()): IsoDateString {
  return format(date, 'yyyy-MM-dd');
}

export function classifyEpisodeStatus(
  input: ClassifyEpisodeStatusInput,
): EpisodeReleaseStatus {
  const nextAirDate = normalizeIsoDate(input.nextAirDate);
  const previousAirDate = normalizeIsoDate(input.previousAirDate);
  const todayDate = normalizeIsoDate(input.todayDate) ?? input.todayDate;
  const isEnded = input.showStatus?.trim().toLowerCase() === 'ended';

  if (isEnded && !nextAirDate) {
    return 'ended';
  }

  const targetAirDate = nextAirDate ?? previousAirDate;
  if (targetAirDate) {
    if (targetAirDate === todayDate) return 'aired_today';
    if (targetAirDate > todayDate) return 'upcoming';
    return 'already_aired';
  }

  const hasNextEpisodeObject =
    input.hasNextEpisode === true ||
    (input.nextEpisode !== undefined && input.nextEpisode !== null);

  return hasNextEpisodeObject ? 'tba' : 'unknown';
}

export function isDailyRefreshNeeded(
  lastCheckedDate: string | null | undefined,
  clientToday: string,
): boolean {
  if (!lastCheckedDate) return true;
  const normalizedLast = normalizeIsoDate(lastCheckedDate) ?? lastCheckedDate;
  const normalizedToday = normalizeIsoDate(clientToday) ?? clientToday;
  return normalizedLast < normalizedToday;
}

export function compareEpisodePointers(
  a: EpisodePointer,
  b: EpisodePointer,
): number {
  if (a.season !== b.season) return a.season - b.season;
  return a.episode - b.episode;
}

export interface SeriesEpisodeBounds {
  maxReleased: EpisodePointer | null;
  seasonsByNumber: Map<number, SeasonSummary>;
  maxSeason: number | null;
}

export function getSeriesEpisodeBounds(
  nextEpisode?: NextEpisodeInfo,
): SeriesEpisodeBounds {
  const seasonsByNumber = new Map<number, SeasonSummary>();
  let maxSeason: number | null = null;

  if (Array.isArray(nextEpisode?.seasons)) {
    for (const s of nextEpisode.seasons) {
      seasonsByNumber.set(s.season, s);
      if (maxSeason === null || s.season > maxSeason) {
        maxSeason = s.season;
      }
    }
  }

  if (nextEpisode?.latestReleased) {
    return {
      maxReleased: nextEpisode.latestReleased,
      seasonsByNumber,
      maxSeason,
    };
  }

  if (
    nextEpisode &&
    typeof nextEpisode.season === 'number' &&
    nextEpisode.season >= 1 &&
    typeof nextEpisode.episode === 'number' &&
    nextEpisode.episode >= 1
  ) {
    if (
      nextEpisode.releaseStatus === 'upcoming' ||
      nextEpisode.releaseStatus === 'tba'
    ) {
      if (nextEpisode.episode > 1) {
        return {
          maxReleased: {
            season: nextEpisode.season,
            episode: nextEpisode.episode - 1,
          },
          seasonsByNumber,
          maxSeason,
        };
      }
      if (nextEpisode.season > 1) {
        const prevSeason = seasonsByNumber.get(nextEpisode.season - 1);
        return {
          maxReleased: {
            season: nextEpisode.season - 1,
            episode: prevSeason?.releasedCount ?? prevSeason?.episodeCount ?? 1,
          },
          seasonsByNumber,
          maxSeason,
        };
      }
      // S01E01 hasn't aired yet -> 0 episodes released
      return {
        maxReleased: { season: 1, episode: 0 },
        seasonsByNumber,
        maxSeason,
      };
    }

    if (
      nextEpisode.releaseStatus === 'aired_today' ||
      nextEpisode.releaseStatus === 'already_aired' ||
      nextEpisode.releaseStatus === 'ended'
    ) {
      return {
        maxReleased: {
          season: nextEpisode.season,
          episode: nextEpisode.episode,
        },
        seasonsByNumber,
        maxSeason,
      };
    }
  }

  return {
    maxReleased: null,
    seasonsByNumber,
    maxSeason,
  };
}

export function isSeriesCaughtUp(
  progress: SeriesProgress | undefined,
  nextEpisode?: NextEpisodeInfo,
): boolean {
  const { maxReleased } = getSeriesEpisodeBounds(nextEpisode);
  if (!maxReleased) return false;
  if (maxReleased.season === 1 && maxReleased.episode === 0) return true;

  const current: EpisodePointer = {
    season: Math.max(1, progress?.currentSeason ?? 1),
    episode: Math.max(0, progress?.currentEpisode ?? 0),
  };
  return compareEpisodePointers(current, maxReleased) >= 0;
}

export interface StepEpisodeResult {
  progress: SeriesProgress;
  blocked: boolean;
  reason?: 'caught_up' | 'not_aired_yet' | 'at_start';
}

export function stepSeriesEpisode(
  progress: SeriesProgress | undefined,
  direction: 1 | -1,
  nextEpisode?: NextEpisodeInfo,
): StepEpisodeResult {
  const currentSeason = Math.max(1, progress?.currentSeason ?? 1);
  const currentEpisode = Math.max(0, progress?.currentEpisode ?? 0);
  const watchedEpisodes = Math.max(0, progress?.watchedEpisodes ?? 0);
  const totalEpisodes =
    nextEpisode?.totalEpisodes ?? progress?.totalEpisodes;
  const bounds = getSeriesEpisodeBounds(nextEpisode);

  if (direction === -1) {
    if (currentSeason <= 1 && currentEpisode <= 0) {
      return {
        progress: {
          currentSeason: 1,
          currentEpisode: 0,
          watchedEpisodes: 0,
          ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
        },
        blocked: true,
        reason: 'at_start',
      };
    }

    let nextSeason = currentSeason;
    let nextEp = currentEpisode - 1;

    if (nextEp <= 0 && currentSeason > 1) {
      nextSeason = currentSeason - 1;
      const prevSeasonInfo = bounds.seasonsByNumber.get(nextSeason);
      nextEp = prevSeasonInfo?.releasedCount || prevSeasonInfo?.episodeCount || 1;
    }

    return {
      progress: {
        currentSeason: nextSeason,
        currentEpisode: Math.max(0, nextEp),
        watchedEpisodes: Math.max(0, watchedEpisodes - 1),
        ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
      },
      blocked: false,
    };
  }

  // Forward (+1 Ep)
  if (
    bounds.maxReleased &&
    bounds.maxReleased.season === 1 &&
    bounds.maxReleased.episode === 0
  ) {
    return {
      progress: {
        currentSeason: 1,
        currentEpisode: 0,
        watchedEpisodes: 0,
        ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
      },
      blocked: true,
      reason: 'not_aired_yet',
    };
  }

  const seasonInfo = bounds.seasonsByNumber.get(currentSeason);
  const seasonCap =
    seasonInfo && seasonInfo.episodeCount > 0
      ? seasonInfo.episodeCount
      : undefined;

  let candidateSeason = currentSeason;
  let candidateEp = currentEpisode + 1;

  if (seasonCap !== undefined && candidateEp > seasonCap) {
    const nextSeasonInfo = bounds.seasonsByNumber.get(currentSeason + 1);
    if (nextSeasonInfo && nextSeasonInfo.releasedCount > 0) {
      candidateSeason = currentSeason + 1;
      candidateEp = 1;
    }
  }

  if (
    bounds.maxReleased &&
    compareEpisodePointers(
      { season: candidateSeason, episode: candidateEp },
      bounds.maxReleased,
    ) > 0
  ) {
    return {
      progress: {
        currentSeason,
        currentEpisode,
        watchedEpisodes,
        ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
      },
      blocked: true,
      reason: 'caught_up',
    };
  }

  return {
    progress: {
      currentSeason: candidateSeason,
      currentEpisode: candidateEp,
      watchedEpisodes: watchedEpisodes + 1,
      ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
    },
    blocked: false,
  };
}

export function stepSeriesSeason(
  progress: SeriesProgress | undefined,
  nextEpisode?: NextEpisodeInfo,
): StepEpisodeResult {
  const currentSeason = Math.max(1, progress?.currentSeason ?? 1);
  const currentEpisode = Math.max(0, progress?.currentEpisode ?? 0);
  const watchedEpisodes = Math.max(0, progress?.watchedEpisodes ?? 0);
  const totalEpisodes =
    nextEpisode?.totalEpisodes ?? progress?.totalEpisodes;
  const bounds = getSeriesEpisodeBounds(nextEpisode);

  const candidate: EpisodePointer = { season: currentSeason + 1, episode: 1 };

  if (
    bounds.maxReleased &&
    compareEpisodePointers(candidate, bounds.maxReleased) > 0
  ) {
    return {
      progress: {
        currentSeason,
        currentEpisode,
        watchedEpisodes,
        ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
      },
      blocked: true,
      reason: 'caught_up',
    };
  }

  return {
    progress: {
      currentSeason: candidate.season,
      currentEpisode: 1,
      watchedEpisodes: watchedEpisodes + 1,
      ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
    },
    blocked: false,
  };
}
