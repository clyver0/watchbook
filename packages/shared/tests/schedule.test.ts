import { describe, expect, it } from 'vitest';
import {
  buildWatchSchedule,
  DEFAULT_SCHEDULE_PREFS,
  EMPTY_SCHEDULE_PREFS,
  getFirstScheduledSlotByItem,
  hasActiveScheduleRoutine,
  hasExpiredOneOffRoutine,
  type WatchItem,
} from '../src/index.js';

function makeItem(overrides: Partial<WatchItem>): WatchItem {
  return {
    id: overrides.id ?? 'item-1',
    teamId: 'team-1',
    mediaType: overrides.mediaType ?? 'movie',
    title: overrides.title ?? 'La La Land',
    year: overrides.year ?? 2016,
    externalIds: {},
    position: overrides.position ?? 0,
    status: overrides.status ?? 'queued',
    version: 1,
    addedByUserId: 'u1',
    updatedByUserId: 'u1',
    createdAt: '2026-12-28T09:00:00.000Z',
    updatedAt: '2026-12-28T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

describe('Time-budgeted Watch Schedule planner', () => {
  it('packs only onto enabled weekend days (Sat & Sun) and alternates series episodes with movies', () => {
    const items: WatchItem[] = [
      makeItem({
        id: 'hp',
        mediaType: 'series',
        title: 'Harry Potter',
        position: 0,
        seriesProgress: { currentSeason: 1, currentEpisode: 0 },
        mediaInfo: {
          cacheKey: 'series:hp:BR',
          lastCheckedDate: '2026-12-28',
          lastCheckedAt: '2026-12-28T09:00:00.000Z',
          nextEpisode: {
            season: 1,
            episode: 3,
            airDate: '2027-01-10',
            releaseStatus: 'upcoming',
            averageRuntimeMinutes: 50,
          },
          watchProviders: [],
          providerSource: 'justwatch',
        },
      }),
      makeItem({
        id: 'lala',
        mediaType: 'movie',
        title: 'La La Land',
        position: 1,
        movieProgress: { watchedMinutes: 0, totalMinutes: 128 },
      }),
      makeItem({
        id: 'whiplash',
        mediaType: 'movie',
        title: 'Whiplash',
        position: 2,
        movieProgress: { watchedMinutes: 0, totalMinutes: 106 },
      }),
    ];

    // 2026-12-28 is Monday -> first enabled day should be Saturday 2027-01-02 (4h = 240m)
    const plan = buildWatchSchedule({
      activeItems: items,
      startDate: '2026-12-28',
      prefs: {
        ...DEFAULT_SCHEDULE_PREFS,
        weeklyHours: {
          '0': 4,
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 0,
          '6': 4,
        },
        episodesPerSession: 1,
        alternateMediaTypes: true,
      },
    });

    // Every scheduled day must be Saturday (6) or Sunday (0)
    expect(plan.days.every((d) => d.weekday === 6 || d.weekday === 0)).toBe(true);
    expect(plan.days[0]!.date).toBe('2027-01-02');

    // Day 1 (Sat, 240m): Harry Potter S01E01 (50m) + La La Land (128m) = 178m (Whiplash 106m doesn't fit in remaining 62m)
    expect(plan.days[0]!.slots.map((s) => s.item.title)).toEqual([
      'Harry Potter',
      'La La Land',
    ]);
    expect(plan.days[0]!.slots[0]!.episodePointer).toEqual({
      season: 1,
      episode: 1,
    });
    expect(plan.days[0]!.usedMinutes).toBe(178);

    // Day 2 (Sun 2027-01-03): Harry Potter S01E02 (50m) + Whiplash (106m) = 156m
    expect(plan.days[1]!.date).toBe('2027-01-03');
    expect(plan.days[1]!.slots.map((s) => s.item.title)).toEqual([
      'Harry Potter',
      'Whiplash',
    ]);
    expect(plan.days[1]!.slots[0]!.episodePointer).toEqual({
      season: 1,
      episode: 2,
    });

    // Upcoming S01E03 airs 2027-01-10 (Sunday) -> must NOT be scheduled before 2027-01-10!
    const ep3Day = plan.days.find((d) =>
      d.slots.some(
        (s) => s.episodePointer?.season === 1 && s.episodePointer?.episode === 3,
      ),
    );
    expect(ep3Day?.date).toBe('2027-01-10');
  });

  it('respects maxMoviesPerDay and maxMoviesPerWeek limits', () => {
    const movies = [
      makeItem({ id: 'm1', title: 'Movie 1', position: 0 }),
      makeItem({ id: 'm2', title: 'Movie 2', position: 1 }),
      makeItem({ id: 'm3', title: 'Movie 3', position: 2 }),
    ];

    const plan = buildWatchSchedule({
      activeItems: movies,
      startDate: '2026-12-28',
      prefs: {
        ...DEFAULT_SCHEDULE_PREFS,
        weeklyHours: {
          '0': 6,
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 0,
          '6': 6,
        },
        maxMoviesPerDay: 1,
        maxMoviesPerWeek: 1,
      },
    });

    const daysWithMovies = plan.days.filter((d) => d.slots.length > 0);
    expect(daysWithMovies).toHaveLength(3);
    expect(daysWithMovies[0]!.slots).toHaveLength(1);
    expect(daysWithMovies[1]!.slots).toHaveLength(1);
    expect(daysWithMovies[2]!.slots).toHaveLength(1);
  });

  it('supports one-off dateOverrides to add a single extra Friday or skip a single Saturday without changing weekly routine', () => {
    const movies = [
      makeItem({ id: 'm1', title: 'Movie 1', position: 0 }),
      makeItem({ id: 'm2', title: 'Movie 2', position: 1 }),
      makeItem({ id: 'm3', title: 'Movie 3', position: 2 }),
    ];

    // 2026-12-28 is Monday.
    // Friday 2027-01-01 is normally 0h -> add 3h override for THAT Friday only!
    // Saturday 2027-01-02 is normally 3.5h -> skip THAT Saturday only (0h override)!
    const plan = buildWatchSchedule({
      activeItems: movies,
      startDate: '2026-12-28',
      prefs: {
        ...DEFAULT_SCHEDULE_PREFS,
        weeklyHours: {
          '0': 3.5,
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 0,
          '6': 3.5,
        },
        dateOverrides: {
          '2027-01-01': 3,
          '2027-01-02': 0,
        },
      },
    });

    // First scheduled day is the one-off Friday 2027-01-01 (marked isOverride: true)
    expect(plan.days[0]!.date).toBe('2027-01-01');
    expect(plan.days[0]!.isOverride).toBe(true);
    expect(plan.days[0]!.capacityMinutes).toBe(180);

    // Saturday 2027-01-02 is skipped
    expect(plan.days.some((d) => d.date === '2027-01-02')).toBe(false);

    // Sunday 2027-01-03 is normal routine
    expect(plan.days[1]!.date).toBe('2027-01-03');
    expect(plan.days[1]!.isOverride).toBeUndefined();

    // Next Friday 2027-01-08 is NOT included (override was one-off only!)
    expect(plan.days.some((d) => d.date === '2027-01-08')).toBe(false);

    // Next Saturday 2027-01-09 IS included (weekly routine untouched!)
    expect(plan.days.some((d) => d.date === '2027-01-09')).toBe(true);
  });

  it('skips individual episodes listed in skippedEpisodes without removing the series', () => {
    const series = makeItem({
      id: 'hp',
      mediaType: 'series',
      title: 'Harry Potter',
      position: 0,
      seriesProgress: { currentSeason: 1, currentEpisode: 0 },
    });

    const plan = buildWatchSchedule({
      activeItems: [series],
      startDate: '2026-12-28',
      prefs: {
        ...DEFAULT_SCHEDULE_PREFS,
        skippedEpisodes: {
          hp: ['S01E01'],
        },
      },
    });

    // S01E01 is skipped, so the first scheduled episode is S01E02 and the series stays active!
    expect(plan.days[0]!.slots[0]!.episodePointer).toEqual({
      season: 1,
      episode: 2,
    });
    expect(plan.days[1]!.slots[0]!.episodePointer).toEqual({
      season: 1,
      episode: 3,
    });
  });

  it('detects active routines, empty routines, and expired one-off overrides', () => {
    expect(hasActiveScheduleRoutine(undefined, '2026-12-30')).toBe(false);
    expect(hasActiveScheduleRoutine(null, '2026-12-30')).toBe(false);
    expect(hasActiveScheduleRoutine(EMPTY_SCHEDULE_PREFS, '2026-12-30')).toBe(false);
    expect(hasExpiredOneOffRoutine(EMPTY_SCHEDULE_PREFS, '2026-12-30')).toBe(false);

    // Weekly hours configured -> active, not expired
    expect(hasActiveScheduleRoutine(DEFAULT_SCHEDULE_PREFS, '2026-12-30')).toBe(true);
    expect(hasExpiredOneOffRoutine(DEFAULT_SCHEDULE_PREFS, '2026-12-30')).toBe(false);

    // Only today or future dateOverride > 0 -> active, not expired
    const todayOverride = {
      ...EMPTY_SCHEDULE_PREFS,
      dateOverrides: { '2026-12-30': 2 },
    };
    expect(hasActiveScheduleRoutine(todayOverride, '2026-12-30')).toBe(true);
    expect(hasExpiredOneOffRoutine(todayOverride, '2026-12-30')).toBe(false);

    const futureOverride = {
      ...EMPTY_SCHEDULE_PREFS,
      dateOverrides: { '2027-01-05': 2.5 },
    };
    expect(hasActiveScheduleRoutine(futureOverride, '2026-12-30')).toBe(true);
    expect(hasExpiredOneOffRoutine(futureOverride, '2026-12-30')).toBe(false);

    // Only past dateOverride > 0 -> inactive AND expired one-off
    const pastOverride = {
      ...EMPTY_SCHEDULE_PREFS,
      dateOverrides: { '2026-12-25': 3 },
    };
    expect(hasActiveScheduleRoutine(pastOverride, '2026-12-30')).toBe(false);
    expect(hasExpiredOneOffRoutine(pastOverride, '2026-12-30')).toBe(true);

    // Past dateOverride with 0 hours -> neither active nor expired one-off
    const zeroOverride = {
      ...EMPTY_SCHEDULE_PREFS,
      dateOverrides: { '2026-12-25': 0, '2027-01-05': 0 },
    };
    expect(hasActiveScheduleRoutine(zeroOverride, '2026-12-30')).toBe(false);
    expect(hasExpiredOneOffRoutine(zeroOverride, '2026-12-30')).toBe(false);

    // Past override + weekly hours still active -> not expired
    const pastPlusWeekly = {
      ...DEFAULT_SCHEDULE_PREFS,
      dateOverrides: { '2026-12-25': 2 },
    };
    expect(hasActiveScheduleRoutine(pastPlusWeekly, '2026-12-30')).toBe(true);
    expect(hasExpiredOneOffRoutine(pastPlusWeekly, '2026-12-30')).toBe(false);
  });

  it('produces an empty schedule with EMPTY_SCHEDULE_PREFS and maps first scheduled slot per item', () => {
    const items = [
      makeItem({
        id: 'series-1',
        mediaType: 'series',
        title: 'Dark',
        position: 0,
        seriesProgress: { currentSeason: 1, currentEpisode: 0 },
      }),
      makeItem({
        id: 'movie-1',
        mediaType: 'movie',
        title: 'Arrival',
        position: 1,
        movieProgress: { watchedMinutes: 0, totalMinutes: 116 },
      }),
    ];

    const emptyPlan = buildWatchSchedule({
      activeItems: items,
      startDate: '2026-12-28',
      prefs: EMPTY_SCHEDULE_PREFS,
    });
    expect(emptyPlan.days).toHaveLength(0);
    expect(emptyPlan.totalScheduledSlots).toBe(0);
    expect(getFirstScheduledSlotByItem(emptyPlan)).toEqual({});

    const activePlan = buildWatchSchedule({
      activeItems: items,
      startDate: '2026-12-28',
      prefs: DEFAULT_SCHEDULE_PREFS,
    });
    const firstSlots = getFirstScheduledSlotByItem(activePlan);

    // Both appear on first enabled day (Sat 2027-01-02); series-1 also appears on Sun, but map keeps FIRST occurrence
    expect(firstSlots['series-1']?.isoDate).toBe('2027-01-02');
    expect(firstSlots['series-1']?.slot.episodePointer).toEqual({
      season: 1,
      episode: 1,
    });
    expect(firstSlots['movie-1']?.isoDate).toBe('2027-01-02');
    expect(firstSlots['movie-1']?.slot.item.id).toBe('movie-1');
  });

  it('pins movies to a non-routine day without pulling unpinned queue items into that day', () => {
    const pinnedMovie = makeItem({
      id: 'm-pin',
      title: 'Interstellar',
      position: 1,
      scheduledDate: '2026-12-30', // Wednesday (0h in DEFAULT_SCHEDULE_PREFS)
      movieProgress: { watchedMinutes: 0, totalMinutes: 169 },
    });
    const regularMovie = makeItem({
      id: 'm-reg',
      title: 'Arrival',
      position: 0,
      movieProgress: { watchedMinutes: 0, totalMinutes: 116 },
    });

    const plan = buildWatchSchedule({
      activeItems: [regularMovie, pinnedMovie],
      startDate: '2026-12-28',
      prefs: DEFAULT_SCHEDULE_PREFS,
    });

    const wed = plan.days.find((d) => d.date === '2026-12-30');
    expect(wed).toBeTruthy();
    expect(wed?.isPinnedExtraDay).toBe(true);
    expect(wed?.overBudget).toBe(false);
    expect(wed?.slots).toHaveLength(1);
    expect(wed?.slots[0]?.item.id).toBe('m-pin');
    expect(wed?.slots[0]?.isPinned).toBe(true);

    const sat = plan.days.find((d) => d.date === '2027-01-02');
    expect(sat?.slots.map((s) => s.item.id)).toContain('m-reg');
    expect(sat?.slots.map((s) => s.item.id)).not.toContain('m-pin');
  });

  it('surfaces overdue pinned items on startDate with pinnedOverdue and supports far-future pins', () => {
    const overdueMovie = makeItem({
      id: 'm-old',
      title: 'Dune',
      position: 0,
      scheduledDate: '2026-12-20',
      movieProgress: { watchedMinutes: 0, totalMinutes: 155 },
    });
    const farFutureMovie = makeItem({
      id: 'm-future',
      title: 'Blade Runner',
      position: 1,
      scheduledDate: '2027-03-15',
      movieProgress: { watchedMinutes: 0, totalMinutes: 117 },
    });

    const plan = buildWatchSchedule({
      activeItems: [overdueMovie, farFutureMovie],
      startDate: '2026-12-28',
      horizonDays: 30,
      prefs: DEFAULT_SCHEDULE_PREFS,
    });

    const today = plan.days.find((d) => d.date === '2026-12-28');
    expect(today?.slots[0]?.item.id).toBe('m-old');
    expect(today?.slots[0]?.isPinned).toBe(true);
    expect(today?.slots[0]?.pinnedOverdue).toBe(true);
    expect(today?.slots[0]?.originalScheduledDate).toBe('2026-12-20');

    const futureDay = plan.days.find((d) => d.date === '2027-03-15');
    expect(futureDay?.slots[0]?.item.id).toBe('m-future');
    expect(futureDay?.slots[0]?.isPinned).toBe(true);
  });

  it('holds a pinned series until its scheduledDate and continues on routine days after', () => {
    const pinnedSeries = makeItem({
      id: 's-pin',
      mediaType: 'series',
      title: 'Severance',
      position: 0,
      scheduledDate: '2027-01-03', // Sunday (after Sat 2027-01-02)
      seriesProgress: { currentSeason: 1, currentEpisode: 0 },
    });

    const plan = buildWatchSchedule({
      activeItems: [pinnedSeries],
      startDate: '2026-12-28',
      prefs: DEFAULT_SCHEDULE_PREFS,
    });

    const sat = plan.days.find((d) => d.date === '2027-01-02');
    expect(sat?.slots.filter((s) => s.item.id === 's-pin') ?? []).toHaveLength(0);

    const sun = plan.days.find((d) => d.date === '2027-01-03');
    expect(sun?.slots[0]?.item.id).toBe('s-pin');
    expect(sun?.slots[0]?.isPinned).toBe(true);
    expect(sun?.slots[0]?.episodePointer).toEqual({ season: 1, episode: 1 });

    const nextSat = plan.days.find((d) => d.date === '2027-01-09');
    expect(nextSat?.slots[0]?.item.id).toBe('s-pin');
    expect(nextSat?.slots[0]?.isPinned).toBeUndefined();
    expect(nextSat?.slots[0]?.episodePointer).toEqual({ season: 1, episode: 2 });
  });
});
