import { describe, expect, it } from 'vitest';
import {
  AddWatchItemRequestSchema,
  classifyEpisodeStatus,
  compactActivePositions,
  getLocalIsoDate,
  isDailyRefreshNeeded,
  MediaRefreshInfoSchema,
  RefreshDailyRequestSchema,
  RegisterRequestSchema,
  reorderActiveItems,
  ReorderWatchlistRequestSchema,
  SyncEventSchema,
  TeamSummarySchema,
  UpdateWatchItemRequestSchema,
  WatchItemSchema,
  type WatchStatus,
} from '../src/index.js';

interface TestQueueItem {
  id: string;
  status: WatchStatus;
  position: number | null;
  createdAt: string;
  title: string;
}

describe('packages/shared schemas', () => {
  it('validates WatchItem and TeamSummary contracts', () => {
    const item = WatchItemSchema.parse({
      id: 'item-1',
      teamId: 'team-1',
      mediaType: 'series',
      title: 'Severance',
      year: 2022,
      externalIds: { imdbId: 'tt11280740', tvmazeId: 44933 },
      position: 0,
      status: 'watching',
      seriesProgress: {
        currentSeason: 2,
        currentEpisode: 3,
        watchedEpisodes: 12,
        totalEpisodes: 19,
      },
      version: 1,
      addedByUserId: 'user-1',
      updatedByUserId: 'user-1',
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
      completedAt: null,
      mediaInfo: {
        cacheKey: 'series:tt11280740:BR',
        lastCheckedDate: '2026-12-28',
        lastCheckedAt: '2026-12-28T10:00:00.000Z',
        nextEpisode: {
          season: 2,
          episode: 4,
          title: 'Woe\'s Hollow',
          airDate: '2026-12-30',
          releaseStatus: 'upcoming',
        },
        watchProviders: [
          {
            providerName: 'Apple TV+',
            shortName: 'atp',
            monetizationType: 'flatrate',
            country: 'BR',
          },
        ],
        providerSource: 'justwatch',
        episodeSource: 'tvmaze',
      },
    });

    expect(item.mediaInfo?.watchProviders[0]?.shortName).toBe('atp');

    const team = TeamSummarySchema.parse({
      id: 'team-1',
      name: 'Leo & Partner',
      preferredCountry: 'BR',
      queueVersion: 3,
      members: [
        {
          userId: 'user-1',
          displayName: 'Leo',
          email: 'leo@example.com',
          role: 'owner',
          joinedAt: '2026-12-28T10:00:00.000Z',
        },
      ],
    });
    expect(team.queueVersion).toBe(3);
  });

  it('validates request and sync schemas and rejects invalid ISO dates', () => {
    expect(
      RegisterRequestSchema.parse({
        email: '  user@example.com ',
        password: 'secret-password',
        displayName: '  User ',
      }),
    ).toEqual({
      email: 'user@example.com',
      password: 'secret-password',
      displayName: 'User',
    });

    expect(
      AddWatchItemRequestSchema.parse({
        teamId: 'team-1',
        mediaType: 'movie',
        title: 'Dune: Part Two',
        country: 'br',
        clientToday: '2026-12-28',
      }).country,
    ).toBe('BR');

    expect(() =>
      RefreshDailyRequestSchema.parse({
        teamId: 'team-1',
        clientToday: '28-12-2026',
      }),
    ).toThrow();

    expect(
      UpdateWatchItemRequestSchema.parse({
        status: 'completed',
        rating: 9.5,
        expectedItemVersion: 2,
      }).status,
    ).toBe('completed');

    expect(
      ReorderWatchlistRequestSchema.parse({
        teamId: 'team-1',
        itemId: 'item-2',
        toPosition: 0,
        expectedQueueVersion: 4,
      }).toPosition,
    ).toBe(0);

    expect(
      SyncEventSchema.parse({
        type: 'watchlist_changed',
        teamId: 'team-1',
        queueVersion: 5,
        actorId: 'user-2',
        timestamp: '2026-12-28T12:00:00.000Z',
      }).type,
    ).toBe('watchlist_changed');

    expect(
      MediaRefreshInfoSchema.parse({
        cacheKey: 'movie:tt15239678:BR',
        lastCheckedDate: '2026-12-28',
        lastCheckedAt: '2026-12-28T12:00:00.000Z',
        watchProviders: [],
        fallbackSearchUrl: 'https://www.justwatch.com/br/busca?q=Dune',
        providerSource: 'justwatch',
        stale: false,
      }).fallbackSearchUrl,
    ).toContain('justwatch.com');
  });
});

describe('queue helpers', () => {
  const baseItems: TestQueueItem[] = [
    {
      id: 'b',
      title: 'Item B',
      status: 'queued',
      position: 5,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'done',
      title: 'Done Item',
      status: 'completed',
      position: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'a',
      title: 'Item A',
      status: 'watching',
      position: 2,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'c',
      title: 'Item C',
      status: 'queued',
      position: null,
      createdAt: '2026-12-02T00:00:00.000Z',
    },
    {
      id: 'd',
      title: 'Item D',
      status: 'queued',
      position: null,
      createdAt: '2026-12-02T00:00:00.000Z',
    },
  ];

  it('compacts active positions to dense 0..N-1 and sets completed position to null', () => {
    const compacted = compactActivePositions(baseItems);
    expect(compacted.map((x) => [x.id, x.position])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 2],
      ['d', 3],
      ['done', null],
    ]);
    // Ensure input is not mutated
    expect(baseItems[1]?.position).toBe(1);
  });

  it('reorders an active item cleanly and preserves dense indices', () => {
    const reordered = reorderActiveItems(baseItems, 'c', 0);
    expect(reordered.map((x) => [x.id, x.position])).toEqual([
      ['c', 0],
      ['a', 1],
      ['b', 2],
      ['d', 3],
      ['done', null],
    ]);

    const movedDown = reorderActiveItems(reordered, 'c', 2);
    expect(movedDown.map((x) => [x.id, x.position])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 2],
      ['d', 3],
      ['done', null],
    ]);
  });

  it('throws on out-of-range position or completed/missing item', () => {
    expect(() => reorderActiveItems(baseItems, 'a', -1)).toThrow(RangeError);
    expect(() => reorderActiveItems(baseItems, 'a', 4)).toThrow(RangeError);
    expect(() => reorderActiveItems(baseItems, 'done', 0)).toThrow();
    expect(() => reorderActiveItems(baseItems, 'missing', 0)).toThrow();
  });
});

describe('episode status & daily refresh helpers', () => {
  it('follows Section 4.2 precedence for classifyEpisodeStatus', () => {
    // 1. Ended without nextAirDate always returns 'ended', even with previousAirDate
    expect(
      classifyEpisodeStatus({
        showStatus: 'Ended',
        nextAirDate: null,
        previousAirDate: '2026-12-28',
        todayDate: '2026-12-28',
      }),
    ).toBe('ended');

    // Ended with a future nextAirDate still evaluates the scheduled episode
    expect(
      classifyEpisodeStatus({
        showStatus: 'Ended',
        nextAirDate: '2026-12-30',
        todayDate: '2026-12-28',
      }),
    ).toBe('upcoming');

    // 2. Date comparison on nextAirDate ?? previousAirDate
    expect(
      classifyEpisodeStatus({
        nextAirDate: '2026-12-28T21:00:00.000Z',
        todayDate: '2026-12-28',
      }),
    ).toBe('aired_today');

    expect(
      classifyEpisodeStatus({
        nextAirDate: '2026-12-29',
        todayDate: '2026-12-28',
      }),
    ).toBe('upcoming');

    expect(
      classifyEpisodeStatus({
        previousAirDate: '2026-12-20',
        todayDate: '2026-12-28',
        showStatus: 'Running',
      }),
    ).toBe('already_aired');

    // 3. No air date: 'tba' when nextEpisode object exists, else 'unknown'
    expect(
      classifyEpisodeStatus({
        todayDate: '2026-12-28',
        nextEpisode: { season: 3, episode: 1 },
      }),
    ).toBe('tba');

    expect(
      classifyEpisodeStatus({
        todayDate: '2026-12-28',
        hasNextEpisode: true,
      }),
    ).toBe('tba');

    expect(
      classifyEpisodeStatus({
        todayDate: '2026-12-28',
      }),
    ).toBe('unknown');
  });

  it('evaluates isDailyRefreshNeeded and getLocalIsoDate accurately', () => {
    expect(isDailyRefreshNeeded(undefined, '2026-12-28')).toBe(true);
    expect(isDailyRefreshNeeded(null, '2026-12-28')).toBe(true);
    expect(isDailyRefreshNeeded('2026-12-27', '2026-12-28')).toBe(true);
    expect(isDailyRefreshNeeded('2026-12-28', '2026-12-28')).toBe(false);
    expect(isDailyRefreshNeeded('2026-12-29', '2026-12-28')).toBe(false);

    expect(getLocalIsoDate(new Date(2026, 11, 28, 15, 30, 0))).toBe('2026-12-28');
  });
});
