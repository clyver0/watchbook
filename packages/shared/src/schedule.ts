import { addDays, format, getDay, getISOWeek, parseISO } from 'date-fns';
import {
  compareEpisodePointers,
  formatEpisodeCode,
  getLocalIsoDate,
  getSeriesEpisodeBounds,
  stepSeriesEpisode,
} from './episodes.js';
import type {
  EpisodePointer,
  IsoDateString,
  SchedulePrefs,
  SeriesProgress,
  WatchItem,
} from './types.js';

export type WeekdayKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';

export const DEFAULT_SCHEDULE_PREFS: SchedulePrefs = {
  weeklyHours: {
    '0': 3.5, // Sunday
    '1': 0,
    '2': 0,
    '3': 0,
    '4': 0,
    '5': 0,
    '6': 3.5, // Saturday
  },
  maxMoviesPerDay: null,
  maxMoviesPerWeek: null,
  episodesPerSession: 1,
  alternateMediaTypes: true,
  defaultMovieMinutes: 115,
  defaultEpisodeMinutes: 48,
};

export const EMPTY_SCHEDULE_PREFS: SchedulePrefs = {
  weeklyHours: {
    '0': 0,
    '1': 0,
    '2': 0,
    '3': 0,
    '4': 0,
    '5': 0,
    '6': 0,
  },
  maxMoviesPerDay: null,
  maxMoviesPerWeek: null,
  episodesPerSession: 1,
  alternateMediaTypes: true,
  defaultMovieMinutes: 115,
  defaultEpisodeMinutes: 48,
};

export function hasActiveScheduleRoutine(
  prefs: SchedulePrefs | undefined | null,
  todayIso?: IsoDateString,
): boolean {
  if (!prefs) return false;
  if (Object.values(prefs.weeklyHours).some((h) => h > 0)) {
    return true;
  }
  const today = todayIso ?? getLocalIsoDate(new Date());
  return Object.entries(prefs.dateOverrides ?? {}).some(
    ([iso, h]) => iso >= today && h > 0,
  );
}

export function hasExpiredOneOffRoutine(
  prefs: SchedulePrefs | undefined | null,
  todayIso?: IsoDateString,
): boolean {
  const today = todayIso ?? getLocalIsoDate(new Date());
  if (hasActiveScheduleRoutine(prefs, today)) return false;
  return Object.entries(prefs?.dateOverrides ?? {}).some(
    ([iso, h]) => iso < today && h > 0,
  );
}

export interface ScheduledSlot {
  slotKey: string;
  item: WatchItem;
  mediaType: 'movie' | 'series';
  estimatedMinutes: number;
  episodePointer?: EpisodePointer;
  isNewReleaseDate?: boolean;
  isPinned?: boolean;
  pinnedOverdue?: boolean;
  originalScheduledDate?: IsoDateString;
}

export interface ScheduledDay {
  date: IsoDateString;
  weekday: number;
  capacityMinutes: number;
  usedMinutes: number;
  remainingMinutes: number;
  overBudget: boolean;
  isOverride?: boolean;
  isPinnedExtraDay?: boolean;
  slots: ScheduledSlot[];
}

export interface WatchSchedulePlan {
  days: ScheduledDay[];
  totalScheduledMinutes: number;
  totalScheduledSlots: number;
  unscheduledCount: number;
}

export interface FirstScheduledSlotInfo {
  isoDate: IsoDateString;
  slot: ScheduledSlot;
}

export function getFirstScheduledSlotByItem(
  plan: WatchSchedulePlan,
): Record<string, FirstScheduledSlotInfo> {
  const result: Record<string, FirstScheduledSlotInfo> = {};
  for (const day of plan.days) {
    for (const slot of day.slots) {
      if (!Object.prototype.hasOwnProperty.call(result, slot.item.id)) {
        result[slot.item.id] = {
          isoDate: day.date,
          slot,
        };
      }
    }
  }
  return result;
}

interface SeriesCursor {
  item: WatchItem;
  progress: SeriesProgress;
  remainingReleasedBudget: number;
  upcomingEpisode?: EpisodePointer;
  upcomingAirDate?: string;
  episodeMinutes: number;
  skippedCodes: Set<string>;
  exhausted: boolean;
}

function formatEpisodeKey(pointer: EpisodePointer): string {
  return formatEpisodeCode(pointer.season, pointer.episode);
}

interface MovieCandidate {
  item: WatchItem;
  remainingMinutes: number;
  scheduled: boolean;
}

function getMovieRemainingMinutes(
  item: WatchItem,
  defaultMovieMinutes: number,
): number {
  const total = item.movieProgress?.totalMinutes ?? defaultMovieMinutes;
  const watched = item.movieProgress?.watchedMinutes ?? 0;
  return Math.max(15, total - watched);
}

function getEpisodeMinutes(
  item: WatchItem,
  defaultEpisodeMinutes: number,
): number {
  return item.mediaInfo?.nextEpisode?.averageRuntimeMinutes ?? defaultEpisodeMinutes;
}

function initSeriesCursor(
  item: WatchItem,
  defaultEpisodeMinutes: number,
  skippedCodesList?: string[],
): SeriesCursor {
  const nextEp = item.mediaInfo?.nextEpisode;
  const bounds = getSeriesEpisodeBounds(nextEp);
  const baseProgress: SeriesProgress = {
    currentSeason: Math.max(1, item.seriesProgress?.currentSeason ?? 1),
    currentEpisode: Math.max(0, item.seriesProgress?.currentEpisode ?? 0),
    watchedEpisodes: item.seriesProgress?.watchedEpisodes ?? 0,
    totalEpisodes: nextEp?.totalEpisodes ?? item.seriesProgress?.totalEpisodes,
  };

  let upcomingEpisode: EpisodePointer | undefined;
  let upcomingAirDate: string | undefined;
  if (
    nextEp &&
    (nextEp.releaseStatus === 'upcoming' ||
      nextEp.releaseStatus === 'aired_today') &&
    typeof nextEp.season === 'number' &&
    nextEp.season >= 1 &&
    typeof nextEp.episode === 'number' &&
    nextEp.episode >= 1 &&
    nextEp.airDate
  ) {
    upcomingEpisode = { season: nextEp.season, episode: nextEp.episode };
    upcomingAirDate = nextEp.airDate;
  }

  // Cap how many episodes of a single unknown-bounds series we project into the calendar
  const maxProjected = bounds.maxReleased ? 100 : 12;

  return {
    item,
    progress: baseProgress,
    remainingReleasedBudget: maxProjected,
    upcomingEpisode,
    upcomingAirDate,
    episodeMinutes: getEpisodeMinutes(item, defaultEpisodeMinutes),
    skippedCodes: new Set(
      (skippedCodesList ?? []).map((code) => code.trim().toUpperCase()),
    ),
    exhausted: false,
  };
}

function getNextEpisodeForDate(
  cursor: SeriesCursor,
  dateIso: string,
): {
  nextProgress: SeriesProgress;
  pointer: EpisodePointer;
  isNewReleaseDate: boolean;
  stepsConsumed: number;
} | null {
  if (cursor.exhausted || cursor.remainingReleasedBudget <= 0) return null;

  const nextEp = cursor.item.mediaInfo?.nextEpisode;
  let probeProgress = cursor.progress;
  let budget = cursor.remainingReleasedBudget;
  let stepsConsumed = 0;

  while (budget > 0) {
    const step = stepSeriesEpisode(probeProgress, 1, nextEp);
    if (!step.blocked) {
      stepsConsumed++;
      budget--;
      const pointer: EpisodePointer = {
        season: step.progress.currentSeason,
        episode: step.progress.currentEpisode,
      };
      if (cursor.skippedCodes.has(formatEpisodeKey(pointer))) {
        probeProgress = step.progress;
        continue;
      }
      return {
        nextProgress: step.progress,
        pointer,
        isNewReleaseDate: false,
        stepsConsumed,
      };
    }

    // If caught up on released episodes, check if the upcoming episode has aired on or before dateIso
    if (
      cursor.upcomingEpisode &&
      cursor.upcomingAirDate &&
      dateIso >= cursor.upcomingAirDate
    ) {
      const currentPointer: EpisodePointer = {
        season: probeProgress.currentSeason,
        episode: probeProgress.currentEpisode,
      };
      if (compareEpisodePointers(currentPointer, cursor.upcomingEpisode) < 0) {
        if (cursor.skippedCodes.has(formatEpisodeKey(cursor.upcomingEpisode))) {
          return null;
        }
        return {
          nextProgress: {
            currentSeason: cursor.upcomingEpisode.season,
            currentEpisode: cursor.upcomingEpisode.episode,
            watchedEpisodes: (probeProgress.watchedEpisodes ?? 0) + 1,
            totalEpisodes: probeProgress.totalEpisodes,
          },
          pointer: cursor.upcomingEpisode,
          isNewReleaseDate: dateIso === cursor.upcomingAirDate,
          stepsConsumed: stepsConsumed + 1,
        };
      }
    }

    return null;
  }

  return null;
}

export function buildWatchSchedule(params: {
  activeItems: WatchItem[];
  prefs?: SchedulePrefs;
  startDate: IsoDateString;
  horizonDays?: number;
}): WatchSchedulePlan {
  const prefs = params.prefs ?? DEFAULT_SCHEDULE_PREFS;
  const horizonDays = Math.max(7, Math.min(90, params.horizonDays ?? 42));
  const sortedActive = [...params.activeItems]
    .filter((i) => i.status !== 'completed')
    .sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999));

  const movies: MovieCandidate[] = [];
  const seriesMap = new Map<string, SeriesCursor>();
  const orderedIds = sortedActive.map((item) => {
    if (item.mediaType === 'movie') {
      movies.push({
        item,
        remainingMinutes: getMovieRemainingMinutes(
          item,
          prefs.defaultMovieMinutes,
        ),
        scheduled: false,
      });
    } else {
      seriesMap.set(
        item.id,
        initSeriesCursor(
          item,
          prefs.defaultEpisodeMinutes,
          prefs.skippedEpisodes?.[item.id],
        ),
      );
    }
    return item.id;
  });

  const movieById = new Map(movies.map((m) => [m.item.id, m]));
  const moviesScheduledInWeek = new Map<string, number>();

  // Map pinned dates: effectiveDate -> ordered list of item IDs pinned to that date.
  // Past/overdue pins (< startDate) are surfaced on startDate with pinnedOverdue: true.
  const pinnedByDate = new Map<
    IsoDateString,
    Array<{ id: string; overdue: boolean; originalDate: IsoDateString }>
  >();
  const effectivePinDateById = new Map<string, IsoDateString>();

  for (const item of sortedActive) {
    const rawPin = item.scheduledDate;
    if (!rawPin) continue;
    const overdue = rawPin < params.startDate;
    const effectiveDate = (overdue ? params.startDate : rawPin) as IsoDateString;
    effectivePinDateById.set(item.id, effectiveDate);
    const list = pinnedByDate.get(effectiveDate) ?? [];
    list.push({ id: item.id, overdue, originalDate: rawPin });
    pinnedByDate.set(effectiveDate, list);
  }

  const days: ScheduledDay[] = [];
  const baseDate = parseISO(params.startDate);
  let totalScheduledMinutes = 0;
  let totalScheduledSlots = 0;

  const schedulePinnedForDate = (
    dateIso: IsoDateString,
    weekKey: string,
    slots: ScheduledSlot[],
    seriesEpsToday: Map<string, number>,
  ): { usedMinutes: number; moviesToday: number } => {
    const pinnedEntries = pinnedByDate.get(dateIso);
    if (!pinnedEntries || pinnedEntries.length === 0) {
      return { usedMinutes: 0, moviesToday: 0 };
    }
    let usedMinutes = 0;
    let moviesToday = 0;

    for (const entry of pinnedEntries) {
      const movie = movieById.get(entry.id);
      if (movie && !movie.scheduled) {
        movie.scheduled = true;
        moviesToday++;
        moviesScheduledInWeek.set(
          weekKey,
          (moviesScheduledInWeek.get(weekKey) ?? 0) + 1,
        );
        usedMinutes += movie.remainingMinutes;
        slots.push({
          slotKey: `${dateIso}:movie:${movie.item.id}`,
          item: movie.item,
          mediaType: 'movie',
          estimatedMinutes: movie.remainingMinutes,
          isPinned: true,
          ...(entry.overdue
            ? { pinnedOverdue: true, originalScheduledDate: entry.originalDate }
            : {}),
        });
        continue;
      }

      const cursor = seriesMap.get(entry.id);
      if (cursor) {
        let scheduledCount = 0;
        while (scheduledCount < prefs.episodesPerSession) {
          const nextEp = getNextEpisodeForDate(cursor, dateIso);
          if (!nextEp) break;
          cursor.progress = nextEp.nextProgress;
          cursor.remainingReleasedBudget = Math.max(
            0,
            cursor.remainingReleasedBudget - nextEp.stepsConsumed,
          );
          if (
            cursor.upcomingEpisode &&
            compareEpisodePointers(nextEp.pointer, cursor.upcomingEpisode) >= 0
          ) {
            cursor.exhausted = true;
          }
          scheduledCount++;
          seriesEpsToday.set(
            entry.id,
            (seriesEpsToday.get(entry.id) ?? 0) + 1,
          );
          usedMinutes += cursor.episodeMinutes;
          slots.push({
            slotKey: `${dateIso}:series:${cursor.item.id}:S${nextEp.pointer.season}E${nextEp.pointer.episode}`,
            item: cursor.item,
            mediaType: 'series',
            estimatedMinutes: cursor.episodeMinutes,
            episodePointer: nextEp.pointer,
            isNewReleaseDate: nextEp.isNewReleaseDate,
            isPinned: true,
            ...(entry.overdue
              ? {
                  pinnedOverdue: true,
                  originalScheduledDate: entry.originalDate,
                }
              : {}),
          });
        }
      }
    }

    return { usedMinutes, moviesToday };
  };

  let lastHorizonDateIso = params.startDate;

  for (let offset = 0; offset < horizonDays; offset++) {
    const currentDate = addDays(baseDate, offset);
    const dateIso = format(currentDate, 'yyyy-MM-dd') as IsoDateString;
    lastHorizonDateIso = dateIso;
    const weekday = getDay(currentDate);
    const weeklyHours = prefs.weeklyHours[String(weekday) as WeekdayKey] ?? 0;
    const hasOverride =
      prefs.dateOverrides !== undefined &&
      Object.prototype.hasOwnProperty.call(prefs.dateOverrides, dateIso);
    const hours = hasOverride ? prefs.dateOverrides![dateIso]! : weeklyHours;
    const capacityMinutes = Math.round(hours * 60);
    const hasPinnedToday = (pinnedByDate.get(dateIso)?.length ?? 0) > 0;

    if (capacityMinutes <= 0 && !hasPinnedToday) continue;

    const weekKey = `${currentDate.getFullYear()}-W${getISOWeek(currentDate)}`;
    const seriesEpsToday = new Map<string, number>();
    const slots: ScheduledSlot[] = [];

    const pinnedResult = schedulePinnedForDate(
      dateIso,
      weekKey,
      slots,
      seriesEpsToday,
    );
    let usedMinutes = pinnedResult.usedMinutes;
    let moviesToday = pinnedResult.moviesToday;
    const isPinnedExtraDay = capacityMinutes <= 0 && slots.length > 0;

    if (capacityMinutes <= 0 && slots.length === 0) {
      // Pinned item(s) could not be scheduled today (e.g., series waiting for upcoming airDate)
      continue;
    }

    let lastScheduledType: 'movie' | 'series' | null =
      slots.length > 0 ? slots[slots.length - 1]!.mediaType : null;
    let safety = 0;

    while (capacityMinutes > 0 && safety < 24) {
      safety++;
      const remaining = capacityMinutes - usedMinutes;
      if (remaining < 15 && slots.length > 0) break;

      const weekMovies = moviesScheduledInWeek.get(weekKey) ?? 0;
      const canScheduleMovie =
        (prefs.maxMoviesPerDay == null || moviesToday < prefs.maxMoviesPerDay) &&
        (prefs.maxMoviesPerWeek == null || weekMovies < prefs.maxMoviesPerWeek);

      // Candidate selection:
      // 1. Respect queue order.
      // 2. Skip items pinned to another date (movies stay reserved for their pinned date;
      //    series wait until their pinned start date has passed).
      // 3. If alternateMediaTypes is enabled and we just scheduled a series session or movie,
      //    prefer the opposite type if one fits in the remaining time.
      const pickCandidate = (
        preferType: 'movie' | 'series' | null,
      ): {
        type: 'movie' | 'series';
        id: string;
        minutes: number;
        ep?: {
          nextProgress: SeriesProgress;
          pointer: EpisodePointer;
          isNewReleaseDate: boolean;
          stepsConsumed: number;
        };
      } | null => {
        for (const id of orderedIds) {
          const effectivePin = effectivePinDateById.get(id);
          const movie = movieById.get(id);
          if (movie) {
            if (movie.scheduled || !canScheduleMovie) continue;
            if (effectivePin) continue;
            if (preferType && preferType !== 'movie') continue;
            const fits =
              movie.remainingMinutes <= remaining ||
              (slots.length === 0 && movie.remainingMinutes <= capacityMinutes + 60);
            if (!fits) continue;
            return { type: 'movie', id, minutes: movie.remainingMinutes };
          }

          const cursor = seriesMap.get(id);
          if (cursor) {
            if (effectivePin && dateIso <= effectivePin) continue;
            if (preferType && preferType !== 'series') continue;
            const epsCount = seriesEpsToday.get(id) ?? 0;
            if (epsCount >= prefs.episodesPerSession) continue;
            const nextEp = getNextEpisodeForDate(cursor, dateIso);
            if (!nextEp) continue;
            const fits =
              cursor.episodeMinutes <= remaining || slots.length === 0;
            if (!fits) continue;
            return {
              type: 'series',
              id,
              minutes: cursor.episodeMinutes,
              ep: nextEp,
            };
          }
        }
        return null;
      };

      const desiredType =
        prefs.alternateMediaTypes && lastScheduledType
          ? lastScheduledType === 'series'
            ? 'movie'
            : 'series'
          : null;

      const chosen = pickCandidate(desiredType) ?? pickCandidate(null);
      if (!chosen) break;

      if (chosen.type === 'movie') {
        const movie = movieById.get(chosen.id)!;
        movie.scheduled = true;
        moviesToday++;
        moviesScheduledInWeek.set(weekKey, weekMovies + 1);
        usedMinutes += chosen.minutes;
        lastScheduledType = 'movie';
        slots.push({
          slotKey: `${dateIso}:movie:${movie.item.id}`,
          item: movie.item,
          mediaType: 'movie',
          estimatedMinutes: chosen.minutes,
        });
      } else if (chosen.ep) {
        const cursor = seriesMap.get(chosen.id)!;
        cursor.progress = chosen.ep.nextProgress;
        cursor.remainingReleasedBudget = Math.max(
          0,
          cursor.remainingReleasedBudget - chosen.ep.stepsConsumed,
        );
        if (
          cursor.upcomingEpisode &&
          compareEpisodePointers(chosen.ep.pointer, cursor.upcomingEpisode) >= 0
        ) {
          cursor.exhausted = true;
        }
        seriesEpsToday.set(chosen.id, (seriesEpsToday.get(chosen.id) ?? 0) + 1);
        usedMinutes += chosen.minutes;
        lastScheduledType = 'series';
        slots.push({
          slotKey: `${dateIso}:series:${cursor.item.id}:S${chosen.ep.pointer.season}E${chosen.ep.pointer.episode}`,
          item: cursor.item,
          mediaType: 'series',
          estimatedMinutes: chosen.minutes,
          episodePointer: chosen.ep.pointer,
          isNewReleaseDate: chosen.ep.isNewReleaseDate,
        });
      }
    }

    if (slots.length > 0 || days.length < 6) {
      totalScheduledMinutes += usedMinutes;
      totalScheduledSlots += slots.length;
      days.push({
        date: dateIso,
        weekday,
        capacityMinutes,
        usedMinutes,
        remainingMinutes: Math.max(0, capacityMinutes - usedMinutes),
        overBudget: isPinnedExtraDay ? false : usedMinutes > capacityMinutes,
        ...(hasOverride ? { isOverride: true } : {}),
        ...(isPinnedExtraDay ? { isPinnedExtraDay: true } : {}),
        slots,
      });
    }

    const anyMoviesLeft = movies.some((m) => !m.scheduled);
    const anySeriesLeft = [...seriesMap.values()].some(
      (c) => !c.exhausted && c.remainingReleasedBudget > 0,
    );
    const anyFuturePinsInHorizon = [...pinnedByDate.keys()].some(
      (d) => d > dateIso && d <= format(addDays(baseDate, horizonDays - 1), 'yyyy-MM-dd'),
    );
    if (!anyMoviesLeft && !anySeriesLeft && !anyFuturePinsInHorizon && days.length >= 2) {
      break;
    }
  }

  // Append any far-future pinned dates beyond horizonDays in chronological order
  const farFutureDates = [...pinnedByDate.keys()]
    .filter((d) => d > lastHorizonDateIso)
    .sort();

  for (const dateIso of farFutureDates) {
    const currentDate = parseISO(dateIso);
    const weekday = getDay(currentDate);
    const weekKey = `${currentDate.getFullYear()}-W${getISOWeek(currentDate)}`;
    const weeklyHours = prefs.weeklyHours[String(weekday) as WeekdayKey] ?? 0;
    const hasOverride =
      prefs.dateOverrides !== undefined &&
      Object.prototype.hasOwnProperty.call(prefs.dateOverrides, dateIso);
    const hours = hasOverride ? prefs.dateOverrides![dateIso]! : weeklyHours;
    const capacityMinutes = Math.round(hours * 60);
    const seriesEpsToday = new Map<string, number>();
    const slots: ScheduledSlot[] = [];

    const pinnedResult = schedulePinnedForDate(
      dateIso,
      weekKey,
      slots,
      seriesEpsToday,
    );
    if (slots.length === 0) continue;

    const isPinnedExtraDay = capacityMinutes <= 0;
    totalScheduledMinutes += pinnedResult.usedMinutes;
    totalScheduledSlots += slots.length;
    days.push({
      date: dateIso,
      weekday,
      capacityMinutes,
      usedMinutes: pinnedResult.usedMinutes,
      remainingMinutes: Math.max(0, capacityMinutes - pinnedResult.usedMinutes),
      overBudget: isPinnedExtraDay ? false : pinnedResult.usedMinutes > capacityMinutes,
      ...(hasOverride ? { isOverride: true } : {}),
      ...(isPinnedExtraDay ? { isPinnedExtraDay: true } : {}),
      slots,
    });
  }

  const unscheduledCount = movies.filter((m) => !m.scheduled).length;

  return {
    days,
    totalScheduledMinutes,
    totalScheduledSlots,
    unscheduledCount,
  };
}
