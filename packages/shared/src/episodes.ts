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

export function formatEpisodeCode(season: number, episode: number): string {
  const s = Math.max(0, Math.floor(season));
  const e = Math.max(0, Math.floor(episode));
  return `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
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

export interface EpisodeConfirmationAnalysis {
  current: EpisodePointer;
  nextExpected: EpisodePointer | null;
  isAlreadyWatched: boolean;
  isNextExpected: boolean;
  pendingBefore: EpisodePointer[];
  hasUnknownSeasonGap: boolean;
  totalEpisodesToMark: number | null;
  nextProgress: SeriesProgress;
  nextOnlyProgress: SeriesProgress | null;
}

export function analyzeEpisodeConfirmation(
  progress: SeriesProgress | undefined,
  target: EpisodePointer,
  nextEpisode?: NextEpisodeInfo,
): EpisodeConfirmationAnalysis {
  const current: EpisodePointer = {
    season: Math.max(1, progress?.currentSeason ?? 1),
    episode: Math.max(0, progress?.currentEpisode ?? 0),
  };
  const baseWatched = Math.max(0, progress?.watchedEpisodes ?? 0);
  const totalEpisodes = nextEpisode?.totalEpisodes ?? progress?.totalEpisodes;
  const bounds = getSeriesEpisodeBounds(nextEpisode);

  const firstStep = stepSeriesEpisode(progress, 1, nextEpisode);
  const nextExpected: EpisodePointer | null = firstStep.blocked
    ? null
    : {
        season: firstStep.progress.currentSeason,
        episode: firstStep.progress.currentEpisode,
      };
  const nextOnlyProgress: SeriesProgress | null = firstStep.blocked
    ? null
    : firstStep.progress;

  const isAlreadyWatched = compareEpisodePointers(target, current) <= 0;
  const isNextExpected =
    nextExpected !== null &&
    target.season === nextExpected.season &&
    target.episode === nextExpected.episode;

  const pendingBefore: EpisodePointer[] = [];
  let hasUnknownSeasonGap = false;
  let reachedTarget = isAlreadyWatched;

  if (!isAlreadyWatched) {
    let probeProgress: SeriesProgress = {
      currentSeason: current.season,
      currentEpisode: current.episode,
      watchedEpisodes: baseWatched,
      ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
    };

    const MAX_ITERATIONS = 100;

    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const probeSeason = probeProgress.currentSeason;
      const probeEpisode = probeProgress.currentEpisode;

      if (probeSeason < target.season) {
        const seasonInfo = bounds.seasonsByNumber.get(probeSeason);
        if (!seasonInfo || seasonInfo.episodeCount <= 0) {
          hasUnknownSeasonGap = true;
          break;
        }
      }

      const step = stepSeriesEpisode(probeProgress, 1, nextEpisode);
      if (step.blocked) {
        if (target.season > current.season && probeSeason < target.season) {
          hasUnknownSeasonGap = true;
        } else if (probeSeason === target.season) {
          let ep = probeEpisode + 1;
          while (ep < target.episode && pendingBefore.length < MAX_ITERATIONS) {
            pendingBefore.push({ season: target.season, episode: ep });
            ep++;
          }
          reachedTarget = ep >= target.episode;
        }
        break;
      }

      const cursor: EpisodePointer = {
        season: step.progress.currentSeason,
        episode: step.progress.currentEpisode,
      };

      if (probeSeason < target.season && cursor.season === probeSeason) {
        const seasonInfo = bounds.seasonsByNumber.get(probeSeason);
        if (
          seasonInfo &&
          seasonInfo.episodeCount > 0 &&
          cursor.episode > seasonInfo.episodeCount
        ) {
          hasUnknownSeasonGap = true;
          break;
        }
      }

      const cmp = compareEpisodePointers(cursor, target);
      if (cmp >= 0) {
        reachedTarget = cmp === 0;
        break;
      }

      pendingBefore.push(cursor);
      probeProgress = step.progress;
    }

    if (!reachedTarget && target.season > current.season) {
      hasUnknownSeasonGap = true;
    }

    if (
      target.season > current.season &&
      hasUnknownSeasonGap &&
      pendingBefore.length === 0 &&
      nextExpected !== null &&
      compareEpisodePointers(nextExpected, target) < 0
    ) {
      pendingBefore.push(nextExpected);
    }
  }

  const totalEpisodesToMark: number | null = isAlreadyWatched
    ? 0
    : hasUnknownSeasonGap || !reachedTarget
      ? null
      : pendingBefore.length + 1;

  const nextProgress: SeriesProgress = {
    currentSeason: target.season,
    currentEpisode: target.episode,
    watchedEpisodes:
      baseWatched +
      (totalEpisodesToMark ?? Math.max(1, pendingBefore.length + 1)),
    ...(totalEpisodes !== undefined ? { totalEpisodes } : {}),
  };

  return {
    current,
    nextExpected,
    isAlreadyWatched,
    isNextExpected,
    pendingBefore,
    hasUnknownSeasonGap,
    totalEpisodesToMark,
    nextProgress,
    nextOnlyProgress,
  };
}

export interface RemainingEpisodesInfo {
  isCaughtUp: boolean;
  nextExpected: EpisodePointer | null;
  remainingCount: number | null;
  sampleCodes: string[];
}

export function getRemainingUnwatchedEpisodes(
  progress: SeriesProgress | undefined,
  nextEpisode?: NextEpisodeInfo,
): RemainingEpisodesInfo {
  if (isSeriesCaughtUp(progress, nextEpisode)) {
    return {
      isCaughtUp: true,
      nextExpected: null,
      remainingCount: 0,
      sampleCodes: [],
    };
  }

  const bounds = getSeriesEpisodeBounds(nextEpisode);
  if (bounds.maxReleased) {
    const analysis = analyzeEpisodeConfirmation(
      progress,
      bounds.maxReleased,
      nextEpisode,
    );
    const samplePointers: EpisodePointer[] = analysis.hasUnknownSeasonGap
      ? analysis.pendingBefore.length > 0
        ? analysis.pendingBefore
        : analysis.nextExpected
          ? [analysis.nextExpected]
          : []
      : analysis.totalEpisodesToMark === null
        ? analysis.pendingBefore
        : [...analysis.pendingBefore, bounds.maxReleased];

    return {
      isCaughtUp: false,
      nextExpected: analysis.nextExpected,
      remainingCount: analysis.totalEpisodesToMark,
      sampleCodes: samplePointers
        .slice(0, 6)
        .map((ep) => formatEpisodeCode(ep.season, ep.episode)),
    };
  }

  const step = stepSeriesEpisode(progress, 1, nextEpisode);
  const nextExpected: EpisodePointer | null = step.blocked
    ? null
    : {
        season: step.progress.currentSeason,
        episode: step.progress.currentEpisode,
      };

  return {
    isCaughtUp: false,
    nextExpected,
    remainingCount: null,
    sampleCodes: nextExpected
      ? [formatEpisodeCode(nextExpected.season, nextExpected.episode)]
      : [],
  };
}
