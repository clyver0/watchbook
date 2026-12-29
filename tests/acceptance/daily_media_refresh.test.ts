import {
  MediaSearchResponseSchema,
  RefreshDailyResponseSchema,
} from '@watchbook/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addWatchItem,
  createMemoryContext,
  createTeam,
  FakeClock,
  getWatchlist,
  refreshDaily,
  registerUser,
  requestJson,
  type TestAppContext,
} from './helpers.js';

interface MockUpstreamState {
  cinemetaFailSearch: boolean;
  justwatchFailIds: Set<string>;
  watchhubFailIds: Set<string>;
  tvmazeFailIds: Set<number>;
  severanceNextAirDate: string;
  andorNextAirDate: string;
  calls: {
    cinemetaSearch: number;
    cinemetaMeta: number;
    tvmazeLookup: number;
    tvmazeShow: number;
    justwatch: number;
    watchhub: number;
    imdbSuggestion: number;
    total: number;
  };
}

function createInitialMockState(): MockUpstreamState {
  return {
    cinemetaFailSearch: false,
    justwatchFailIds: new Set(),
    watchhubFailIds: new Set(),
    tvmazeFailIds: new Set(),
    severanceNextAirDate: '2026-12-28',
    andorNextAirDate: '2026-12-30',
    calls: {
      cinemetaSearch: 0,
      cinemetaMeta: 0,
      tvmazeLookup: 0,
      tvmazeShow: 0,
      justwatch: 0,
      watchhub: 0,
      imdbSuggestion: 0,
      total: 0,
    },
  };
}

function resetCallCounters(state: MockUpstreamState): void {
  state.calls.cinemetaSearch = 0;
  state.calls.cinemetaMeta = 0;
  state.calls.tvmazeLookup = 0;
  state.calls.tvmazeShow = 0;
  state.calls.justwatch = 0;
  state.calls.watchhub = 0;
  state.calls.imdbSuggestion = 0;
  state.calls.total = 0;
}

function createMockHttpFetch(state: MockUpstreamState): typeof fetch {
  return async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    state.calls.total += 1;

    // 1. Stremio Cinemeta Search
    if (url.includes('v3-cinemeta.strem.io/catalog/')) {
      state.calls.cinemetaSearch += 1;
      if (state.cinemetaFailSearch) {
        return new Response('Upstream error', { status: 503 });
      }
      if (url.includes('/series/')) {
        return Response.json({
          metas: [
            {
              id: 'tt11280740',
              type: 'series',
              name: 'Severance',
              releaseInfo: '2022–',
              poster: 'https://images.example.com/severance.jpg',
              description: 'Lumon Industries employees undergo severance.',
            },
          ],
        });
      }
      return Response.json({
        metas: [
          {
            id: 'tt1375666',
            type: 'movie',
            name: 'Inception',
            releaseInfo: '2010',
            poster: 'https://images.example.com/inception.jpg',
            description: 'A thief enters dreams.',
          },
        ],
      });
    }

    // 2. IMDb Suggestion fallback search
    if (url.includes('v3.sg.media-imdb.com/suggestion/')) {
      state.calls.imdbSuggestion += 1;
      return Response.json({
        d: [
          {
            id: 'tt11280740',
            l: 'Severance',
            qid: 'tvSeries',
            y: 2022,
            i: { imageUrl: 'https://images.example.com/severance-imdb.jpg' },
          },
        ],
      });
    }

    // 3. TVMaze search fallback
    if (url.includes('api.tvmaze.com/search/shows')) {
      return Response.json([
        {
          show: {
            id: 44933,
            name: 'Severance',
            premiered: '2022-02-18',
            externals: { imdb: 'tt11280740' },
            image: { medium: 'https://images.example.com/severance-tvm.jpg' },
            summary: '<p>Lumon thriller.</p>',
          },
        },
      ]);
    }

    // 4. TVMaze IMDb Lookup
    if (url.includes('api.tvmaze.com/lookup/shows')) {
      state.calls.tvmazeLookup += 1;
      const imdb = new URL(url).searchParams.get('imdb');
      if (imdb === 'tt11280740') {
        return Response.json({ id: 44933, name: 'Severance', status: 'Running' });
      }
      if (imdb === 'tt9253284') {
        return Response.json({ id: 50001, name: 'Andor', status: 'Running' });
      }
      if (imdb === 'tt0903747') {
        return Response.json({
          id: 169,
          name: 'Breaking Bad',
          status: 'Ended',
        });
      }
      return new Response('Not found', { status: 404 });
    }

    // 5. TVMaze Show Details with nextepisode + previousepisode
    if (url.includes('api.tvmaze.com/shows/')) {
      state.calls.tvmazeShow += 1;
      const match = /\/shows\/(\d+)/.exec(url);
      const showId = match ? Number(match[1]) : 0;
      if (state.tvmazeFailIds.has(showId)) {
        return new Response('TVMaze error', { status: 500 });
      }
      if (showId === 44933) {
        return Response.json({
          id: 44933,
          name: 'Severance',
          status: 'Running',
          _embedded: {
            nextepisode: {
              season: 2,
              number: 4,
              name: "Woe's Hollow",
              airdate: state.severanceNextAirDate,
              airtime: '21:00',
            },
            previousepisode: {
              season: 2,
              number: 3,
              name: 'Who Is Alive?',
              airdate: '2026-12-21',
            },
          },
        });
      }
      if (showId === 50001) {
        return Response.json({
          id: 50001,
          name: 'Andor',
          status: 'Running',
          _embedded: {
            nextepisode: {
              season: 2,
              number: 1,
              name: 'One Year Later',
              airdate: state.andorNextAirDate,
              airtime: '22:00',
            },
          },
        });
      }
      if (showId === 169) {
        return Response.json({
          id: 169,
          name: 'Breaking Bad',
          status: 'Ended',
          _embedded: {
            previousepisode: {
              season: 5,
              number: 16,
              name: 'Felina',
              airdate: '2013-09-29',
            },
          },
        });
      }
      return new Response('Not found', { status: 404 });
    }

    // 6. Cinemeta Meta fallback
    if (url.includes('v3-cinemeta.strem.io/meta/')) {
      state.calls.cinemetaMeta += 1;
      return Response.json({ meta: { id: 'unknown', videos: [] } });
    }

    // 7. JustWatch GraphQL (BR offers + decoy title + duplicate offers)
    if (url.includes('apis.justwatch.com/graphql')) {
      state.calls.justwatch += 1;
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(bodyText || '{}') as {
        variables?: {
          searchQuery?: string;
          filter?: { searchQuery?: string };
          searchTitlesFilter?: { searchQuery?: string };
        };
      };
      const searchQuery = (
        parsed.variables?.searchTitlesFilter?.searchQuery ??
        parsed.variables?.searchQuery ??
        parsed.variables?.filter?.searchQuery ??
        ''
      ).toLowerCase();

      if (searchQuery.includes('severance')) {
        if (state.justwatchFailIds.has('tt11280740')) {
          return new Response('JustWatch 500', { status: 500 });
        }
        return Response.json({
          data: {
            popularTitles: {
              edges: [
                // Decoy title with wrong imdbId that MUST be ignored
                {
                  node: {
                    id: 'decoy',
                    objectType: 'SHOW',
                    content: {
                      title: 'Severance',
                      fullPath: '/br/serie/severance-decoy',
                      externalIds: { imdbId: 'tt9999999' },
                    },
                    offers: [
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://decoy.example.com',
                        package: { clearName: 'DecoyStream', shortName: 'dec' },
                      },
                    ],
                  },
                },
                // Exact imdbId match with duplicate (shortName, monetizationType)
                {
                  node: {
                    id: 'jw-sev',
                    objectType: 'SHOW',
                    content: {
                      title: 'Severance',
                      fullPath: '/br/serie/severance',
                      externalIds: { imdbId: 'tt11280740' },
                    },
                    offers: [
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://tv.apple.com/br/severance',
                        package: { clearName: 'Apple TV+', shortName: 'atp' },
                      },
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://tv.apple.com/br/severance-4k',
                        package: { clearName: 'Apple TV+', shortName: 'atp' },
                      },
                    ],
                  },
                },
              ],
            },
          },
        });
      }

      if (searchQuery.includes('andor')) {
        if (state.justwatchFailIds.has('tt9253284')) {
          return new Response('JustWatch 500', { status: 500 });
        }
        return Response.json({
          data: {
            popularTitles: {
              edges: [
                {
                  node: {
                    id: 'jw-andor',
                    objectType: 'SHOW',
                    content: {
                      title: 'Andor',
                      fullPath: '/br/serie/andor',
                      externalIds: { imdbId: 'tt9253284' },
                    },
                    offers: [
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://www.disneyplus.com/br/andor',
                        package: { clearName: 'Disney Plus', shortName: 'dnp' },
                      },
                    ],
                  },
                },
              ],
            },
          },
        });
      }

      if (searchQuery.includes('breaking bad')) {
        return Response.json({
          data: {
            popularTitles: {
              edges: [
                {
                  node: {
                    id: 'jw-bb',
                    objectType: 'SHOW',
                    content: {
                      title: 'Breaking Bad',
                      fullPath: '/br/serie/breaking-bad',
                      externalIds: { imdbId: 'tt0903747' },
                    },
                    offers: [
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://www.netflix.com/br/title/70143836',
                        package: { clearName: 'Netflix', shortName: 'nfx' },
                      },
                    ],
                  },
                },
              ],
            },
          },
        });
      }

      if (searchQuery.includes('inception')) {
        if (state.justwatchFailIds.has('tt1375666')) {
          return new Response('JustWatch 500', { status: 500 });
        }
        return Response.json({
          data: {
            popularTitles: {
              edges: [
                {
                  node: {
                    id: 'jw-inc',
                    objectType: 'MOVIE',
                    content: {
                      title: 'Inception',
                      fullPath: '/br/filme/inception',
                      externalIds: { imdbId: 'tt1375666' },
                    },
                    offers: [
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://www.max.com/br/inception',
                        package: { clearName: 'Max', shortName: 'max' },
                      },
                      {
                        monetizationType: 'RENT',
                        standardWebURL: 'https://tv.apple.com/br/inception-rent',
                        package: { clearName: 'Apple TV', shortName: 'itu' },
                      },
                    ],
                  },
                },
              ],
            },
          },
        });
      }

      return Response.json({ data: { popularTitles: { edges: [] } } });
    }

    // 8. WatchHub fallback streams
    if (url.includes('watchhub.strem.io/stream/')) {
      state.calls.watchhub += 1;
      for (const failId of state.watchhubFailIds) {
        if (url.includes(failId)) {
          return new Response('WatchHub 500', { status: 500 });
        }
      }
      if (url.includes('tt9253284')) {
        return Response.json({
          streams: [
            {
              name: 'WatchHub',
              title: 'Disney+ (WatchHub)',
              externalUrl: 'https://www.disneyplus.com/watchhub/andor',
            },
          ],
        });
      }
      return Response.json({ streams: [] });
    }

    return new Response(`Unhandled mock URL: ${url}`, { status: 404 });
  };
}

describe('R3 Acceptance — Daily Real-Time Episode & Watch Provider Refresh', () => {
  const contexts: TestAppContext[] = [];

  afterEach(async () => {
    while (contexts.length > 0) {
      await contexts.pop()?.close();
    }
  });

  it('searches free sources with fallback, hydrates daily episodes/providers, hits same-day cache, rolls over on D+1, and isolates partial failures', async () => {
    const state = createInitialMockState();
    const clock = new FakeClock('2026-12-28T09:00:00.000Z');
    const ctx = await createMemoryContext({
      clock,
      httpFetch: createMockHttpFetch(state),
    });
    contexts.push(ctx);

    const user = await registerUser(ctx.app, {
      email: 'r3@example.com',
      password: 'password123',
      displayName: 'R3 Tester',
    });
    const team = await createTeam(ctx.app, user.token, {
      name: 'Daily Refresh Team',
      preferredCountry: 'BR',
    });

    // 1. Media search via Cinemeta + fallback when Cinemeta fails
    const searchRes = await requestJson(
      ctx.app,
      'GET',
      '/api/media/search?q=Severance&type=series',
      { token: user.token },
    );
    expect(searchRes.status).toBe(200);
    const parsedSearch = MediaSearchResponseSchema.parse(searchRes.data);
    expect(parsedSearch.results.length).toBeGreaterThan(0);
    expect(parsedSearch.results[0]?.externalIds.imdbId).toBe('tt11280740');

    state.cinemetaFailSearch = true;
    const fallbackSearchRes = await requestJson(
      ctx.app,
      'GET',
      '/api/media/search?q=Severance&type=series',
      { token: user.token },
    );
    expect(fallbackSearchRes.status).toBe(200);
    const parsedFallback = MediaSearchResponseSchema.parse(
      fallbackSearchRes.data,
    );
    expect(parsedFallback.results.length).toBeGreaterThan(0);
    state.cinemetaFailSearch = false;

    // 2. Add items: even if JustWatch temporarily fails during add, item creation succeeds (best-effort)
    state.justwatchFailIds.add('tt1375666');
    const incAdd = await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'movie',
      title: 'Inception',
      year: 2010,
      externalIds: { imdbId: 'tt1375666' },
      country: 'BR',
      clientToday: '2026-12-28',
    });
    expect(incAdd.item.title).toBe('Inception');
    state.justwatchFailIds.delete('tt1375666');

    await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'series',
      title: 'Severance',
      year: 2022,
      externalIds: { imdbId: 'tt11280740' },
      country: 'BR',
      clientToday: '2026-12-28',
    });
    await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'series',
      title: 'Andor',
      year: 2022,
      externalIds: { imdbId: 'tt9253284' },
      country: 'BR',
      clientToday: '2026-12-28',
    });
    await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'series',
      title: 'Breaking Bad',
      year: 2008,
      externalIds: { imdbId: 'tt0903747' },
      country: 'BR',
      clientToday: '2026-12-28',
    });

    // Clear media_cache or force Day D refresh to validate full batch behavior
    const dayDRefresh = await refreshDaily(ctx.app, user.token, {
      teamId: team.id,
      clientToday: '2026-12-28',
      country: 'BR',
      force: true,
    });
    expect(dayDRefresh.failedCount).toBe(0);

    const dayDList = await getWatchlist(ctx.app, user.token, team.id, {
      country: 'BR',
    });
    const byTitle = new Map(dayDList.items.map((item) => [item.title, item]));

    const severanceD = byTitle.get('Severance');
    expect(severanceD?.mediaInfo?.nextEpisode?.releaseStatus).toBe('aired_today');
    expect(severanceD?.mediaInfo?.nextEpisode?.airDate).toBe('2026-12-28');
    // Strict imdbId match excluded decoy 'dec', and deduped duplicate 'atp' flatrate
    expect(severanceD?.mediaInfo?.watchProviders).toHaveLength(1);
    expect(severanceD?.mediaInfo?.watchProviders[0]).toMatchObject({
      shortName: 'atp',
      monetizationType: 'flatrate',
      country: 'BR',
    });

    const andorD = byTitle.get('Andor');
    expect(andorD?.mediaInfo?.nextEpisode?.releaseStatus).toBe('upcoming');
    expect(andorD?.mediaInfo?.nextEpisode?.airDate).toBe('2026-12-30');
    expect(andorD?.mediaInfo?.watchProviders[0]?.shortName).toBe('dnp');

    const bbD = byTitle.get('Breaking Bad');
    expect(bbD?.mediaInfo?.nextEpisode?.releaseStatus).toBe('ended');
    expect(bbD?.mediaInfo?.watchProviders[0]?.shortName).toBe('nfx');

    const incD = byTitle.get('Inception');
    expect(incD?.mediaInfo?.watchProviders.map((p) => p.shortName)).toEqual([
      'max',
      'itu',
    ]);

    // 3. Same-day D cache hit (2h later, within 12h): zero upstream calls!
    clock.advanceHours(2);
    resetCallCounters(state);
    const sameDayAgain = await refreshDaily(ctx.app, user.token, {
      teamId: team.id,
      clientToday: '2026-12-28',
      country: 'BR',
    });
    expect(sameDayAgain.refreshedCount).toBe(0);
    expect(sameDayAgain.skippedCount).toBe(4);
    expect(state.calls.total).toBe(0);

    // 4. Advance clock to Day D+1 (2026-12-29) -> triggers live refresh & updates statuses
    clock.setIso('2026-12-29T10:00:00.000Z');
    state.severanceNextAirDate = '2027-01-04';
    state.andorNextAirDate = '2026-12-29';
    resetCallCounters(state);

    const dayD1Refresh = RefreshDailyResponseSchema.parse(
      await refreshDaily(ctx.app, user.token, {
        teamId: team.id,
        clientToday: '2026-12-29',
        country: 'BR',
      }),
    );
    expect(dayD1Refresh.refreshedCount).toBe(4);
    expect(state.calls.total).toBeGreaterThan(0);

    const byTitleD1 = new Map(
      dayD1Refresh.items.map((item) => [item.title, item]),
    );
    expect(byTitleD1.get('Severance')?.mediaInfo?.nextEpisode?.releaseStatus).toBe(
      'upcoming',
    );
    expect(byTitleD1.get('Andor')?.mediaInfo?.nextEpisode?.releaseStatus).toBe(
      'aired_today',
    );

    // 5. Partial failure isolation on D+2 (2026-12-30):
    // - Andor: JustWatch fails (500) -> WatchHub fallback returns stream + separate fallbackSearchUrl
    // - Inception: Both JustWatch AND WatchHub fail (500) -> preserves stale cached providers with stale: true
    // - Severance & Breaking Bad: continue refreshing normally without failing batch
    clock.setIso('2026-12-30T10:00:00.000Z');
    state.justwatchFailIds.add('tt9253284'); // Andor -> falls back to WatchHub
    state.justwatchFailIds.add('tt1375666'); // Inception -> JustWatch fails
    state.watchhubFailIds.add('tt1375666'); // Inception -> WatchHub also fails -> preserves stale cache

    const partialRefresh = await refreshDaily(ctx.app, user.token, {
      teamId: team.id,
      clientToday: '2026-12-30',
      country: 'BR',
    });
    const byTitleD2 = new Map(
      partialRefresh.items.map((item) => [item.title, item]),
    );

    const andorFallback = byTitleD2.get('Andor');
    expect(andorFallback?.mediaInfo?.providerSource).toBe('watchhub');
    expect(andorFallback?.mediaInfo?.watchProviders.length).toBeGreaterThan(0);
    expect(andorFallback?.mediaInfo?.fallbackSearchUrl).toBeTruthy();

    const incStale = byTitleD2.get('Inception');
    expect(incStale?.mediaInfo?.stale).toBe(true);
    expect(incStale?.mediaInfo?.watchProviders.map((p) => p.shortName)).toEqual([
      'max',
      'itu',
    ]);

    const sevOk = byTitleD2.get('Severance');
    expect(sevOk?.mediaInfo?.stale).not.toBe(true);
    expect(sevOk?.mediaInfo?.watchProviders[0]?.shortName).toBe('atp');
  });
});
