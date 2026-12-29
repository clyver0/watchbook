import { describe, expect, it, beforeEach } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { createCoreApp } from '../src/coreApp.js';
import { createD1Client } from '../src/db/d1.js';
import {
  clearDiscoverCache,
  discoverMedia,
  getMediaDetails,
} from '../src/providers/discover.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Discover Library & Edge/D1 readiness', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  it('filters catalog by multi-genre, year range, rating, runtime, country, and extracts trailers', async () => {
    const requestedUrls: string[] = [];
    const mockFetch = async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes('/catalog/movie/top/genre=Sci-Fi')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt0133093',
              name: 'The Matrix',
              releaseInfo: '1999',
              imdbRating: '8.7',
              runtime: '136 min',
              genres: ['Action', 'Sci-Fi', 'Thriller'],
              description: 'A hacker discovers reality is a simulation.',
              country: 'United States',
              director: ['Lana Wachowski'],
              cast: ['Keanu Reeves', 'Carrie-Anne Moss'],
              trailers: [{ source: 'FVI84Dfx2-I', type: 'Trailer' }],
            },
            {
              id: 'tt0113568',
              name: 'Ghost in the Shell',
              releaseInfo: '1995',
              imdbRating: '7.9',
              runtime: '83 min',
              genres: ['Animation', 'Sci-Fi', 'Thriller'],
              description: 'A cyborg policewoman hunts a mysterious hacker.',
              country: 'Japan',
              trailerStreams: [{ title: 'Trailer', ytId: 'oP2Pt6XY3cQ' }],
            },
            {
              id: 'tt9999999',
              name: 'Low Rated Sci-Fi',
              releaseInfo: '2022',
              imdbRating: '5.1',
              runtime: '180 min',
              genres: ['Sci-Fi'],
              description: 'Skip me.',
              country: 'United States',
            },
          ],
        });
      }
      return jsonResponse({ metas: [] });
    };

    const res = await discoverMedia({
      type: 'movie',
      genres: ['Sci-Fi', 'Thriller'],
      yearFrom: 1990,
      yearTo: 2000,
      minRating: 7.5,
      maxRuntime: 120,
      country: 'Japan',
      sort: 'rating',
      page: 1,
      httpFetch: mockFetch as typeof fetch,
      timeoutMs: 2000,
    });

    expect(requestedUrls.some((u) => u.includes('genre=Sci-Fi'))).toBe(true);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.title).toBe('Ghost in the Shell');
    expect(res.items[0]?.trailerYoutubeId).toBe('oP2Pt6XY3cQ');
    expect(res.items[0]?.trailerUrl).toBe(
      'https://www.youtube.com/watch?v=oP2Pt6XY3cQ',
    );
    expect(res.items[0]?.runtimeMinutes).toBe(83);
  });

  it('uses Cinemeta exact-year catalog when yearFrom === yearTo and fetches details', async () => {
    const requestedUrls: string[] = [];
    const mockFetch = async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes('/catalog/movie/year/genre=1999')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt0137523',
              name: 'Fight Club',
              year: 1999,
              imdbRating: '8.8',
              genres: ['Drama'],
              description: 'An insomniac office worker forms an underground club.',
            },
          ],
        });
      }
      if (url.includes('/meta/movie/tt0137523.json')) {
        return jsonResponse({
          meta: {
            id: 'tt0137523',
            name: 'Fight Club',
            year: 1999,
            imdbRating: '8.8',
            runtime: '139 min',
            genres: ['Drama'],
            description: 'Full synopsis here.',
            director: ['David Fincher'],
            cast: ['Brad Pitt', 'Edward Norton'],
            trailers: [{ source: 'qtRKdVHc-cE', type: 'Trailer' }],
          },
        });
      }
      return jsonResponse({ metas: [] });
    };

    const res = await discoverMedia({
      type: 'movie',
      yearFrom: 1999,
      yearTo: 1999,
      sort: 'newest',
      page: 1,
      httpFetch: mockFetch as typeof fetch,
      timeoutMs: 2000,
    });

    expect(requestedUrls.some((u) => u.includes('/catalog/movie/year/genre=1999'))).toBe(true);
    expect(res.items[0]?.title).toBe('Fight Club');
    // Fallback YouTube search trailer when no explicit ytId
    expect(res.items[0]?.trailerUrl).toContain('youtube.com/results');

    const detail = await getMediaDetails({
      mediaType: 'movie',
      imdbId: 'tt0137523',
      httpFetch: mockFetch as typeof fetch,
      timeoutMs: 2000,
    });
    expect(detail?.director).toEqual(['David Fincher']);
    expect(detail?.trailerYoutubeId).toBe('qtRKdVHc-cE');
  });

  it('collects extra photos from TMDB, Cinemeta background/stills, and TVMaze fallback in getMediaDetails', async () => {
    const mockFetch = async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/meta/movie/tt2582802.json')) {
        return jsonResponse({
          meta: {
            id: 'tt2582802',
            name: 'Whiplash',
            year: 2014,
            moviedb_id: 244786,
            poster: 'https://images.example.com/whiplash-poster.jpg',
            background: 'https://images.example.com/whiplash-bg.jpg',
            description: 'A young drummer.',
          },
        });
      }
      if (url.includes('api.themoviedb.org/3/movie/244786/images')) {
        return jsonResponse({
          backdrops: [
            { file_path: '/bg1.jpg', iso_639_1: null, vote_count: 50 },
            { file_path: '/bg2.jpg', iso_639_1: 'en', vote_count: 10 },
          ],
          posters: [{ file_path: '/p1.jpg', iso_639_1: 'en' }],
        });
      }
      if (url.includes('/meta/series/tt11280740.json')) {
        return jsonResponse({
          meta: {
            id: 'tt11280740',
            name: 'Severance',
            year: 2022,
            background: 'https://images.example.com/sev-bg.jpg',
            videos: [
              {
                season: 1,
                episode: 1,
                title: 'Good News About Hell',
                thumbnail: 'https://images.example.com/sev-s1e1.jpg',
              },
            ],
          },
        });
      }
      if (url.includes('api.tvmaze.com/lookup/shows?imdb=tt11280740')) {
        return jsonResponse({ id: 44933 });
      }
      if (url.includes('api.tvmaze.com/shows/44933/images')) {
        return jsonResponse([
          {
            type: 'background',
            resolutions: {
              original: { url: 'https://static.tvmaze.com/sev-bg-2.jpg' },
              medium: { url: 'https://static.tvmaze.com/sev-bg-2-med.jpg' },
            },
          },
        ]);
      }
      return jsonResponse({});
    };

    const movieDetail = await getMediaDetails({
      mediaType: 'movie',
      imdbId: 'tt2582802',
      tmdbApiKey: 'test-tmdb-key',
      httpFetch: mockFetch as typeof fetch,
      timeoutMs: 2000,
    });

    expect(movieDetail?.images?.length).toBe(4);
    expect(movieDetail?.images?.[0]?.url).toBe(
      'https://image.tmdb.org/t/p/w1280/bg1.jpg',
    );
    expect(movieDetail?.images?.some((i) => i.url.includes('whiplash-bg.jpg'))).toBe(
      true,
    );

    const seriesDetail = await getMediaDetails({
      mediaType: 'series',
      imdbId: 'tt11280740',
      httpFetch: mockFetch as typeof fetch,
      timeoutMs: 2000,
    });

    expect(seriesDetail?.images?.length).toBe(3);
    expect(
      seriesDetail?.images?.find((i) => i.kind === 'still')?.caption,
    ).toBe('S01E01 · Good News About Hell');
    expect(
      seriesDetail?.images?.some((i) => i.url.includes('tvmaze.com/sev-bg-2.jpg')),
    ).toBe(true);
  });

  it('hashes and verifies passwords with edge-safe PBKDF2 and works on D1 client with SSE disabled', async () => {
    const hash = await hashPassword('couple-secret-123');
    expect(hash.startsWith('pbkdf2$100000$')).toBe(true);
    expect(await verifyPassword('couple-secret-123', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);

    // Mock minimal D1DatabaseLike
    const rowsByQuery: Record<string, Record<string, unknown>[]> = {};
    const mockD1 = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...vals: unknown[]) {
            bound = vals;
            return this;
          },
          async all<T>() {
            if (sql.includes('FROM users WHERE id = ?')) {
              return {
                results: (rowsByQuery.users ?? []).filter(
                  (r) => r.id === bound[0],
                ) as T[],
              };
            }
            if (sql.includes('FROM team_members WHERE team_id = ?')) {
              return {
                results: [{ '1': 1 }] as unknown as T[],
              };
            }
            return { results: [] as T[] };
          },
        };
      },
    };

    const db = createD1Client(mockD1);
    const app = createCoreApp({
      db,
      config: {
        jwtSecret: 'test-secret-edge-123456',
        corsOrigins: ['https://watchbook.workers.dev'],
        defaultCountry: 'BR',
        providerTimeoutMs: 2000,
        addEnrichTimeoutMs: 2000,
        enableSse: false,
      },
    });

    const health = await app.request('/api/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });
  });
});
