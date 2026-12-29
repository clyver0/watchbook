import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Clock } from '../src/clock.js';
import { createDbClient } from '../src/db/client.js';
import { initSchema } from '../src/db/schema.js';
import type { HttpFetch } from '../src/providers/http.js';

function createFakeClock(initialIso = '2026-12-28T09:00:00.000Z'): {
  clock: Clock;
  setIso: (iso: string) => void;
} {
  let now = Date.parse(initialIso);
  return {
    clock: {
      nowMs: () => now,
      nowIso: () => new Date(now).toISOString(),
      todayIso: () => new Date(now).toISOString().slice(0, 10),
    },
    setIso: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Zero-key media search, providers & daily refresh engine', () => {
  it('searches Cinemeta primarily and falls back to IMDb Suggestion & TVMaze', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const { clock } = createFakeClock();

    let mode: 'cinemeta' | 'fallback' = 'cinemeta';
    const mockFetch: HttpFetch = async (input) => {
      const url = String(input);
      if (url.includes('v3-cinemeta.strem.io/catalog/movie')) {
        if (mode === 'fallback') return jsonResponse({}, 503);
        return jsonResponse({
          metas: [
            {
              id: 'tt15239678',
              type: 'movie',
              name: 'Dune: Part Two',
              releaseInfo: '2024',
              poster: 'https://img.example/dune2.jpg',
            },
          ],
        });
      }
      if (url.includes('v3-cinemeta.strem.io/catalog/series')) {
        if (mode === 'fallback') return jsonResponse({}, 503);
        return jsonResponse({ metas: [] });
      }
      if (url.includes('v3.sg.media-imdb.com/suggestion')) {
        return jsonResponse({
          d: [
            {
              id: 'tt11280740',
              l: 'Severance',
              qid: 'tvSeries',
              y: 2022,
              i: { imageUrl: 'https://img.example/sev.jpg' },
            },
          ],
        });
      }
      if (url.includes('api.tvmaze.com/search/shows')) {
        return jsonResponse([
          {
            show: {
              id: 44933,
              name: 'Severance',
              premiered: '2022-02-18',
              summary: '<p>Workplace thriller.</p>',
              externals: { imdb: 'tt11280740' },
            },
          },
        ]);
      }
      return jsonResponse({}, 404);
    };

    const app = createApp({
      db,
      clock,
      httpFetch: mockFetch,
      config: { serveStatic: false },
    });

    const reg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 's@example.com',
        password: 'password123',
        displayName: 'Searcher',
      }),
    });
    const token = (await reg.json()).token as string;

    // Primary Cinemeta
    const res1 = await app.request('/api/media/search?q=Dune&type=all', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res1.status).toBe(200);
    const data1 = await res1.json();
    expect(data1.results[0]).toMatchObject({
      title: 'Dune: Part Two',
      year: 2024,
      mediaType: 'movie',
      externalIds: { imdbId: 'tt15239678' },
      source: 'cinemeta',
    });

    // Fallback when Cinemeta fails
    mode = 'fallback';
    const res2 = await app.request('/api/media/search?q=Severance&type=series', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res2.status).toBe(200);
    const data2 = await res2.json();
    expect(data2.results).toHaveLength(1);
    expect(data2.results[0]).toMatchObject({
      title: 'Severance',
      externalIds: { imdbId: 'tt11280740' },
    });

    db.close();
  });

  it('merges Cinemeta overview with IMDb verified poster and ranks popular IMDb matches first', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const { clock } = createFakeClock();

    const mockFetch: HttpFetch = async (input) => {
      const url = String(input);
      if (url.includes('v3-cinemeta.strem.io/catalog/series')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt22527652',
              type: 'series',
              name: 'Harry Potter and the Weekly Sessions',
              releaseInfo: '2022',
              poster: 'https://images.metahub.space/poster/small/tt22527652/img',
            },
            {
              id: 'tt13918446',
              type: 'series',
              name: 'Harry Potter',
              releaseInfo: '2026',
              poster: 'https://images.metahub.space/poster/small/tt13918446/img',
              description: 'HBO series adaptation.',
            },
          ],
        });
      }
      if (url.includes('v3.sg.media-imdb.com/suggestion')) {
        return jsonResponse({
          d: [
            {
              id: 'tt13918446',
              l: 'Harry Potter',
              qid: 'tvSeries',
              y: 2026,
              i: { imageUrl: 'https://m.media-amazon.com/images/M/hp2026.jpg' },
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    };

    const app = createApp({
      db,
      clock,
      httpFetch: mockFetch,
      config: { serveStatic: false },
    });

    const reg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'merge@example.com',
        password: 'password123',
        displayName: 'Merger',
      }),
    });
    const token = (await reg.json()).token as string;

    const res = await app.request(
      '/api/media/search?q=Harry%20Potter&type=series',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results[0]).toMatchObject({
      title: 'Harry Potter',
      year: 2026,
      posterUrl: 'https://m.media-amazon.com/images/M/hp2026.jpg',
      overview: 'HBO series adaptation.',
      externalIds: { imdbId: 'tt13918446' },
    });

    db.close();
  });

  it('refreshes TVMaze/JustWatch strictly on imdbId, skips same-day, handles 12h providers, rollover, and stale fallback', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const { clock, setIso } = createFakeClock('2026-12-28T08:00:00.000Z');

    let tvmazeCalls = 0;
    let justWatchCalls = 0;
    let simulateOutage = false;

    const mockFetch: HttpFetch = async (input) => {
      const url = String(input);
      if (simulateOutage) {
        return jsonResponse({ error: 'down' }, 503);
      }

      if (url.includes('api.tvmaze.com/lookup/shows?imdb=tt11280740')) {
        tvmazeCalls++;
        return jsonResponse({ id: 44933, status: 'Running' });
      }
      if (url.includes('api.tvmaze.com/shows/44933')) {
        tvmazeCalls++;
        return jsonResponse({
          id: 44933,
          status: 'Running',
          externals: { imdb: 'tt11280740' },
          _embedded: {
            nextepisode: {
              season: 2,
              number: 4,
              name: "Woe's Hollow",
              airdate: '2026-12-28',
              airtime: '21:00',
            },
          },
        });
      }

      if (url === 'https://apis.justwatch.com/graphql') {
        justWatchCalls++;
        return jsonResponse({
          data: {
            popularTitles: {
              edges: [
                // Decoy with same title but DIFFERENT imdbId -> MUST be ignored!
                {
                  node: {
                    id: 'decoy',
                    content: {
                      title: 'Severance',
                      externalIds: { imdbId: 'tt99999999' },
                    },
                    offers: [
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://fake.example',
                        package: { clearName: 'FakeFlix', shortName: 'ffx' },
                      },
                    ],
                  },
                },
                // Exact IMDb match with duplicate offers -> MUST dedupe by (shortName, monetizationType)
                {
                  node: {
                    id: 'real',
                    content: {
                      title: 'Severance',
                      externalIds: { imdbId: 'tt11280740' },
                    },
                    offers: [
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://tv.apple.com/br/severance',
                        package: {
                          clearName: 'Apple TV+',
                          shortName: 'atp',
                          icon: '/icon/123/{profile}.png',
                        },
                      },
                      {
                        monetizationType: 'FLATRATE',
                        standardWebURL: 'https://tv.apple.com/br/severance-hd',
                        package: {
                          clearName: 'Apple TV+',
                          shortName: 'atp',
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        });
      }

      return jsonResponse({}, 404);
    };

    const app = createApp({
      db,
      clock,
      httpFetch: mockFetch,
      config: { serveStatic: false, providerTimeoutMs: 1000, addEnrichTimeoutMs: 1000 },
    });

    const reg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'r@example.com',
        password: 'password123',
        displayName: 'Refresher',
      }),
    });
    const token = (await reg.json()).token as string;

    const teamRes = await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Couple', preferredCountry: 'BR' }),
    });
    const teamId = (await teamRes.json()).team.id as string;

    // Add Severance (enriches automatically) and an unresolved title-only series
    await app.request('/api/watchlist', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        mediaType: 'series',
        title: 'Severance',
        year: 2022,
        externalIds: { imdbId: 'tt11280740' },
        clientToday: '2026-12-28',
      }),
    });

    await app.request('/api/watchlist', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        mediaType: 'series',
        title: 'Totally Unknown Indie Show',
        year: 2025,
        clientToday: '2026-12-28',
      }),
    });

    const callsAfterAddTvmaze = tvmazeCalls;
    const callsAfterAddJw = justWatchCalls;

    // Same-day refresh -> both items already checked on 2026-12-28 -> skipped!
    const sameDayRes = await app.request('/api/watchlist/refresh-daily', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        clientToday: '2026-12-28',
        country: 'BR',
      }),
    });
    expect(sameDayRes.status).toBe(200);
    const sameDayData = await sameDayRes.json();
    expect(sameDayData.skippedCount).toBe(2);
    expect(sameDayData.refreshedCount).toBe(0);
    expect(tvmazeCalls).toBe(callsAfterAddTvmaze);
    expect(justWatchCalls).toBe(callsAfterAddJw);

    const sev = sameDayData.items.find((x: { title: string }) => x.title === 'Severance');
    expect(sev.mediaInfo.nextEpisode).toMatchObject({
      season: 2,
      episode: 4,
      releaseStatus: 'aired_today',
    });
    expect(sev.mediaInfo.watchProviders).toHaveLength(1);
    expect(sev.mediaInfo.watchProviders[0]).toMatchObject({
      providerName: 'Apple TV+',
      shortName: 'atp',
      monetizationType: 'flatrate',
      country: 'BR',
    });
    expect(sev.mediaInfo.fallbackSearchUrl).toContain('justwatch.com/br/search');

    const unknown = sameDayData.items.find(
      (x: { title: string }) => x.title === 'Totally Unknown Indie Show',
    );
    expect(unknown.mediaInfo.nextEpisode.releaseStatus).toBe('unknown');
    expect(unknown.mediaInfo.fallbackSearchUrl).toContain('justwatch.com/br/search');

    // Advance clock > 12h within SAME day -> refreshes watch providers ONLY (not TVMaze episode!)
    setIso('2026-12-28T21:30:00.000Z');
    const twelveHourRes = await app.request('/api/watchlist/refresh-daily', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        clientToday: '2026-12-28',
        country: 'BR',
      }),
    });
    expect(twelveHourRes.status).toBe(200);
    const twelveHourData = await twelveHourRes.json();
    expect(twelveHourData.refreshedCount).toBe(2);
    expect(tvmazeCalls).toBe(callsAfterAddTvmaze); // episode NOT re-fetched on same day
    expect(justWatchCalls).toBe(callsAfterAddJw + 1); // providers re-fetched after 12h

    // Day rollover (2026-12-29) WITH upstream outage -> preserves cached data with stale: true
    setIso('2026-12-29T08:00:00.000Z');
    simulateOutage = true;
    const outageRes = await app.request('/api/watchlist/refresh-daily', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        clientToday: '2026-12-29',
        country: 'BR',
      }),
    });
    expect(outageRes.status).toBe(200);
    const outageData = await outageRes.json();
    expect(outageData.failedCount).toBeGreaterThanOrEqual(1);
    const staleSev = outageData.items.find((x: { title: string }) => x.title === 'Severance');
    expect(staleSev.mediaInfo.stale).toBe(true);
    expect(staleSev.mediaInfo.watchProviders[0].shortName).toBe('atp');
    expect(staleSev.mediaInfo.nextEpisode.season).toBe(2);

    // Day rollover recovers when upstream returns -> uses cached tvmazeId directly (/shows/44933)
    simulateOutage = false;
    const tvmazeBeforeRecovery = tvmazeCalls;
    const recoverRes = await app.request('/api/watchlist/refresh-daily', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        clientToday: '2026-12-29',
        country: 'BR',
      }),
    });
    expect(recoverRes.status).toBe(200);
    const recoverData = await recoverRes.json();
    expect(recoverData.refreshedCount).toBe(1);
    expect(recoverData.skippedCount).toBe(1);
    expect(tvmazeCalls).toBe(tvmazeBeforeRecovery + 1); // single /shows/44933 call, skipped /lookup!
    const recoveredSev = recoverData.items.find((x: { title: string }) => x.title === 'Severance');
    expect(recoveredSev.mediaInfo.stale).toBe(false);

    db.close();
  });

  it('falls back to Cinemeta for episodes and WatchHub for watch providers', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const { clock } = createFakeClock('2026-12-28T10:00:00.000Z');

    const mockFetch: HttpFetch = async (input) => {
      const url = String(input);
      if (url.includes('api.tvmaze.com')) {
        return jsonResponse({}, 503);
      }
      if (url.includes('v3-cinemeta.strem.io/meta/series/tt0903747.json')) {
        return jsonResponse({
          meta: {
            status: 'Ended',
            videos: [
              {
                season: 5,
                episode: 16,
                title: 'Felina',
                released: '2013-09-29T00:00:00.000Z',
              },
            ],
          },
        });
      }
      if (url === 'https://apis.justwatch.com/graphql') {
        return jsonResponse({}, 503);
      }
      if (url.includes('watchhub.strem.io/stream/series/tt0903747.json')) {
        return jsonResponse({
          streams: [
            {
              name: 'Netflix',
              title: 'Watch on Netflix (Subscription)',
              externalUrl: 'https://www.netflix.com/title/70143836',
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    };

    const app = createApp({
      db,
      clock,
      httpFetch: mockFetch,
      config: { serveStatic: false, providerTimeoutMs: 1000, addEnrichTimeoutMs: 1000 },
    });

    const reg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'fb@example.com',
        password: 'password123',
        displayName: 'Fallback',
      }),
    });
    const token = (await reg.json()).token as string;

    const teamRes = await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Fallback Team', preferredCountry: 'BR' }),
    });
    const teamId = (await teamRes.json()).team.id as string;

    const addRes = await app.request('/api/watchlist', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        mediaType: 'series',
        title: 'Breaking Bad',
        year: 2008,
        externalIds: { imdbId: 'tt0903747' },
        clientToday: '2026-12-28',
      }),
    });
    expect(addRes.status).toBe(201);
    const { item } = await addRes.json();
    expect(item.mediaInfo.episodeSource).toBe('cinemeta');
    expect(item.mediaInfo.nextEpisode.releaseStatus).toBe('ended');
    expect(item.mediaInfo.providerSource).toBe('watchhub');
    expect(item.mediaInfo.watchProviders[0]).toMatchObject({
      providerName: 'Netflix',
      monetizationType: 'flatrate',
      country: 'BR',
    });

    db.close();
  });
});
