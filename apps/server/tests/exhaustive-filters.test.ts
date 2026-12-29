import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeAwardScore,
  matchesAwardFilter,
  parseAwardsSummary,
  parseDeterministicFilters,
  type MediaAwardFilter,
  type MediaDiscoverSort,
  type MediaPersonRole,
} from '@watchbook/shared';
import {
  clearDiscoverCache,
  discoverMedia,
  matchesPerson,
} from '../src/providers/discover.js';
import type { HttpFetch } from '../src/providers/http.js';
import {
  clearPeopleProfileCache,
  searchMediaWithPeople,
  searchPeopleProfiles,
} from '../src/providers/search.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// 1. EXACT REAL-WORLD REGRESSION: Kirsten Dunst -> Drop Dead Gorgeous (idx >= 16)
// ============================================================================
describe('1. Real-World Regression: Kirsten Dunst -> Drop Dead Gorgeous beyond index 16', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  function buildKirstenDunstMockFetch() {
    const movieTitles = [
      'Spider-Man',
      'Spider-Man 2',
      'Spider-Man 3',
      'Civil War',
      'Interview with the Vampire',
      'Jumanji',
      'Eternal Sunshine of the Spotless Mind',
      'Melancholia',
      'Marie Antoinette',
      'The Virgin Suicides',
      'Bring It On',
      'The Power of the Dog',
      'Hidden Figures',
      'Little Women',
      'Small Soldiers',
      'Mona Lisa Smile',
      'Drop Dead Gorgeous', // index 16
      'The Beguiled', // index 17
      'Wimbledon', // index 18
      'All Good Things', // index 19
    ];

    const movieStubs = movieTitles.map((name, idx) => ({
      id: `tt01000${String(idx).padStart(2, '0')}`,
      name,
      year: 1994 + idx,
      poster: `https://images.metahub.space/poster/medium/tt01000${String(idx).padStart(2, '0')}/img`,
      // Intentionally omit cast/director/genres so stub hydration is required!
    }));

    const seriesStubs = Array.from({ length: 20 }, (_, idx) => ({
      id: `tt02000${String(idx).padStart(2, '0')}`,
      name: idx === 10 ? 'Fargo' : `Unrelated Series ${idx + 1}`,
      year: 2010 + (idx % 12),
      poster: `https://images.metahub.space/poster/medium/tt02000${String(idx).padStart(2, '0')}/img`,
    }));

    const hydratedIds: string[] = [];

    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('v3.sg.media-imdb.com/suggestion')) {
        return jsonResponse({
          d: [
            {
              id: 'nm0000379',
              l: 'Kirsten Dunst',
              s: 'Actress, Producer, Director',
              rank: 45,
              i: { imageUrl: 'https://m.media-amazon.com/kirsten.jpg' },
            },
          ],
        });
      }

      if (url.includes('/catalog/movie/top/search=')) {
        return jsonResponse({ metas: movieStubs });
      }
      if (url.includes('/catalog/series/top/search=')) {
        return jsonResponse({ metas: seriesStubs });
      }

      const metaMatch = /\/meta\/(movie|series)\/(tt\d+)\.json/.exec(url);
      if (metaMatch) {
        const [, mediaType, imdbId] = metaMatch;
        hydratedIds.push(imdbId!);

        if (mediaType === 'movie') {
          const stub = movieStubs.find((m) => m.id === imdbId);
          if (stub) {
            return jsonResponse({
              meta: {
                ...stub,
                genres: ['Comedy', 'Drama'],
                imdbRating: '7.1',
                runtime: '97 min',
                cast: ['Kirsten Dunst', 'Ellen Barkin'],
                director: ['Michael Patrick Jann'],
                country: 'United States',
              },
            });
          }
        } else {
          const stub = seriesStubs.find((s) => s.id === imdbId);
          if (stub) {
            const isFargo = stub.name === 'Fargo';
            return jsonResponse({
              meta: {
                ...stub,
                genres: ['Crime', 'Drama'],
                imdbRating: isFargo ? '8.9' : '7.0',
                runtime: '53 min',
                cast: isFargo
                  ? ['Kirsten Dunst', 'Jesse Plemons']
                  : ['Other Actor'],
                country: 'United States',
              },
            });
          }
        }
      }

      return jsonResponse({ metas: [] });
    };

    return { mockFetch, hydratedIds, movieTitles };
  }

  it('discoverMedia(type="all", people=["Kirsten Dunst"]) hydrates both movies and series past index 16 and returns Drop Dead Gorgeous, All Good Things, and Fargo', async () => {
    const { mockFetch, hydratedIds } = buildKirstenDunstMockFetch();

    const res = await discoverMedia({
      type: 'all',
      people: ['Kirsten Dunst'],
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    const titles = res.items.map((i) => i.title);
    expect(titles).toContain('Drop Dead Gorgeous');
    expect(titles).toContain('The Beguiled');
    expect(titles).toContain('Wimbledon');
    expect(titles).toContain('All Good Things');
    expect(titles).toContain('Fargo');
    expect(res.items.some((i) => i.title.startsWith('Unrelated Series'))).toBe(
      false,
    );
    expect(hydratedIds).toContain('tt0100016'); // Drop Dead Gorgeous
    expect(hydratedIds).toContain('tt0100019'); // All Good Things
    expect(hydratedIds).toContain('tt0200010'); // Fargo
  });

  it('discoverMedia(type="movie", people=["Kirsten Dunst"]) returns all 20 movies including Drop Dead Gorgeous through All Good Things', async () => {
    const { mockFetch, movieTitles } = buildKirstenDunstMockFetch();

    const res = await discoverMedia({
      type: 'movie',
      people: ['Kirsten Dunst'],
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(res.items).toHaveLength(20);
    expect(res.items.map((i) => i.title)).toEqual(movieTitles);
  });

  it('discoverMedia(query="elizabethtown", people=["Kirsten Dunst"]) fetches query candidates in parallel so titles outside Cinemeta top-20 person cap are found', async () => {
    const { mockFetch: baseFetch } = buildKirstenDunstMockFetch();
    const mockFetch: HttpFetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/catalog/movie/top/search=elizabethtown.json')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt0368709',
              type: 'movie',
              name: 'Elizabethtown',
              releaseInfo: '2005',
            },
          ],
        });
      }
      if (url.includes('/meta/movie/tt0368709.json')) {
        return jsonResponse({
          meta: {
            id: 'tt0368709',
            type: 'movie',
            name: 'Elizabethtown',
            releaseInfo: '2005',
            genres: ['Comedy', 'Drama', 'Romance'],
            imdbRating: '6.3',
            runtime: '123 min',
            director: ['Cameron Crowe'],
            cast: ['Orlando Bloom', 'Kirsten Dunst', 'Susan Sarandon'],
            country: 'United States',
          },
        });
      }
      return baseFetch(input, init);
    };

    const res = await discoverMedia({
      query: 'elizabethtown',
      type: 'all',
      people: ['Kirsten Dunst'],
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(res.items.map((i) => i.title)).toEqual(['Elizabethtown']);
  });

  it('searchMediaWithPeople(query="Kirsten Dunst", type="all") does NOT truncate Drop Dead Gorgeous at 20', async () => {
    const { mockFetch } = buildKirstenDunstMockFetch();

    const { results, people } = await searchMediaWithPeople({
      query: 'Kirsten Dunst',
      type: 'all',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(people[0]?.name).toBe('Kirsten Dunst');
    expect(results.length).toBeGreaterThan(20);
    expect(results.map((r) => r.title)).toContain('Drop Dead Gorgeous');
    expect(results.map((r) => r.title)).toContain('All Good Things');
    expect(results.map((r) => r.title)).toContain('Fargo');
  });
});

// ============================================================================
// 2. PEOPLE FILTER EXHAUSTIVE MATRIX
// ============================================================================
describe('2. People Filter Exhaustive Matrix', () => {
  beforeEach(() => {
    clearDiscoverCache();
    clearPeopleProfileCache();
  });

  it.each<{
    role: MediaPersonRole;
    expectedTitles: string[];
  }>([
    {
      role: 'any',
      expectedTitles: [
        'Directed Feature',
        'Acted Feature',
        'Written Series',
        'Multi-Role Film',
      ],
    },
    {
      role: 'director',
      expectedTitles: ['Directed Feature', 'Multi-Role Film'],
    },
    {
      role: 'cast',
      expectedTitles: ['Acted Feature', 'Multi-Role Film'],
    },
    {
      role: 'writer',
      expectedTitles: ['Written Series', 'Multi-Role Film'],
    },
  ])(
    'filters single person accurately for personRole="$role" (including series creators in writer)',
    async ({ role, expectedTitles }) => {
      const mockFetch: HttpFetch = async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/catalog/movie/top/search=')) {
          return jsonResponse({
            metas: [
              {
                id: 'tt3000001',
                name: 'Directed Feature',
                year: 2018,
                director: ['Vince Gilligan'],
                cast: ['Someone Else'],
              },
              {
                id: 'tt3000002',
                name: 'Acted Feature',
                year: 2019,
                director: ['Other Director'],
                cast: ['Vince Gilligan'],
              },
              {
                id: 'tt3000004',
                name: 'Multi-Role Film',
                year: 2021,
                director: ['Vince Gilligan'],
                cast: ['Vince Gilligan'],
                writer: ['Vince Gilligan'],
              },
              {
                id: 'tt3000005',
                name: 'Unrelated Film',
                year: 2020,
                director: ['Someone Else'],
                cast: ['Another Actor'],
              },
            ],
          });
        }
        if (url.includes('/catalog/series/top/search=')) {
          return jsonResponse({
            metas: [
              {
                id: 'tt3000003',
                name: 'Written Series',
                year: 2015,
                writer: ['Vince Gilligan', 'Peter Gould'],
                cast: ['Bob Odenkirk'],
              },
            ],
          });
        }
        return jsonResponse({ metas: [] });
      };

      const res = await discoverMedia({
        type: 'all',
        people: ['Vince Gilligan'],
        personRole: role,
        sort: 'popular',
        page: 1,
        httpFetch: mockFetch,
        timeoutMs: 2000,
      });

      expect(res.items.map((i) => i.title).sort()).toEqual(
        [...expectedTitles].sort(),
      );
    },
  );

  it('supports multi-person AND filtering (2 people and 3 people), prioritizing intersection titles', async () => {
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/catalog/movie/top/search=Christopher%20Nolan')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt6723592',
              name: 'Tenet',
              year: 2020,
              director: ['Christopher Nolan'],
              cast: ['John David Washington', 'Robert Pattinson'],
            },
            {
              id: 'tt15398776',
              name: 'Oppenheimer',
              year: 2023,
              director: ['Christopher Nolan'],
              cast: ['Cillian Murphy', 'Emily Blunt'],
            },
            {
              id: 'tt1375666',
              name: 'Inception',
              year: 2010,
              director: ['Christopher Nolan'],
              cast: ['Leonardo DiCaprio', 'Cillian Murphy', 'Tom Hardy'],
            },
          ],
        });
      }
      if (url.includes('/catalog/movie/top/search=Cillian%20Murphy')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt15398776',
              name: 'Oppenheimer',
              year: 2023,
              director: ['Christopher Nolan'],
              cast: ['Cillian Murphy', 'Emily Blunt'],
            },
            {
              id: 'tt1375666',
              name: 'Inception',
              year: 2010,
              director: ['Christopher Nolan'],
              cast: ['Leonardo DiCaprio', 'Cillian Murphy', 'Tom Hardy'],
            },
            {
              id: 'tt0289043',
              name: '28 Days Later',
              year: 2002,
              director: ['Danny Boyle'],
              cast: ['Cillian Murphy'],
            },
          ],
        });
      }
      if (url.includes('/catalog/movie/top/search=Tom%20Hardy')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt1375666',
              name: 'Inception',
              year: 2010,
              director: ['Christopher Nolan'],
              cast: ['Leonardo DiCaprio', 'Cillian Murphy', 'Tom Hardy'],
            },
            {
              id: 'tt1392190',
              name: 'Mad Max: Fury Road',
              year: 2015,
              director: ['George Miller'],
              cast: ['Tom Hardy', 'Charlize Theron'],
            },
          ],
        });
      }
      return jsonResponse({ metas: [] });
    };

    const twoPeople = await discoverMedia({
      type: 'movie',
      people: ['Christopher Nolan', 'Cillian Murphy'],
      sort: 'newest',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(twoPeople.items.map((i) => i.title)).toEqual([
      'Oppenheimer',
      'Inception',
    ]);

    const threePeople = await discoverMedia({
      type: 'movie',
      people: ['Christopher Nolan', 'Cillian Murphy', 'Tom Hardy'],
      sort: 'newest',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(threePeople.items.map((i) => i.title)).toEqual(['Inception']);
  });

  it.each([
    { credit: 'Zoë Kravitz', query: 'zoe kravitz', expected: true },
    { credit: 'zoe kravitz', query: 'Zoë Kravitz', expected: true },
    { credit: 'Penélope Cruz', query: 'penelope cruz', expected: true },
    { credit: 'Alfonso Cuarón', query: 'alfonso cuaron', expected: true },
    { credit: 'Christopher Nolan', query: 'Nolan', expected: true },
    { credit: 'Robert Pattinson', query: 'Pattinson', expected: true },
    { credit: 'Christopher Nolan', query: 'Nolan Christopher', expected: true },
    { credit: 'Christopher Nolan', query: 'Jonathan Nolan', expected: false },
  ])(
    'matchesPerson("$credit" vs "$query") -> $expected',
    ({ credit, query, expected }) => {
      const item = {
        mediaType: 'movie' as const,
        title: 'Test Movie',
        cast: [credit],
        externalIds: { imdbId: 'tt0000001' },
        source: 'cinemeta',
      };
      expect(matchesPerson(item, query, 'any')).toBe(expected);
      expect(matchesPerson(item, query, 'cast')).toBe(expected);
      expect(matchesPerson(item, query, 'director')).toBe(false);
    },
  );

  it('combines TMDB combined_credits genre_ids & vote_average with genres + minRating filters', async () => {
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.themoviedb.org/3/search/person')) {
        return jsonResponse({
          results: [{ id: 137427, name: 'Denis Villeneuve', popularity: 40 }],
        });
      }
      if (url.includes('api.themoviedb.org/3/person/137427/combined_credits')) {
        return jsonResponse({
          cast: [],
          crew: [
            {
              id: 693134,
              media_type: 'movie',
              title: 'Dune: Part Two',
              release_date: '2024-02-27',
              popularity: 99,
              vote_average: 8.3,
              genre_ids: [878, 12], // Sci-Fi, Adventure
              department: 'Directing',
              job: 'Director',
            },
            {
              id: 335984,
              media_type: 'movie',
              title: 'Blade Runner 2049',
              release_date: '2017-10-04',
              popularity: 80,
              vote_average: 7.6,
              genre_ids: [878, 18], // Sci-Fi, Drama
              department: 'Directing',
              job: 'Director',
            },
            {
              id: 273481,
              media_type: 'movie',
              title: 'Sicario',
              release_date: '2015-09-17',
              popularity: 75,
              vote_average: 7.9,
              genre_ids: [28, 80, 53], // Action, Crime, Thriller (no Sci-Fi)
              department: 'Directing',
              job: 'Director',
            },
          ],
        });
      }
      return jsonResponse({ metas: [] });
    };

    const res = await discoverMedia({
      type: 'movie',
      people: ['Denis Villeneuve'],
      personRole: 'director',
      genres: ['Sci-Fi'],
      minRating: 8.0,
      sort: 'rating',
      page: 1,
      tmdbApiKey: 'test-key',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(res.items.map((i) => i.title)).toEqual(['Dune: Part Two']);
    expect(res.items[0]?.imdbRating).toBe(8.3);
    expect(res.items[0]?.genres).toEqual(['Sci-Fi', 'Adventure']);
  });

  it('searchPeopleProfiles merges IMDb + TMDB, dedupes by normalized name, preserves photo, caches, and rejects <2 chars', async () => {
    let imdbCalls = 0;
    let tmdbCalls = 0;

    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('v3.sg.media-imdb.com/suggestion')) {
        imdbCalls += 1;
        return jsonResponse({
          d: [
            {
              id: 'nm0000195',
              l: 'Alfonso Cuarón',
              s: 'Director, Writer',
              rank: 30,
              // No imageUrl on IMDb -> must be filled by TMDB!
            },
            {
              id: 'nm0000196',
              l: 'Jonás Cuarón',
              s: 'Writer, Director',
              rank: 200,
              i: { imageUrl: 'https://m.media-amazon.com/jonas.jpg' },
            },
          ],
        });
      }
      if (url.includes('api.themoviedb.org/3/search/person')) {
        tmdbCalls += 1;
        return jsonResponse({
          results: [
            {
              id: 11218,
              name: 'Alfonso Cuaron', // Unaccented duplicate -> must merge with IMDb entry
              known_for_department: 'Directing',
              profile_path: '/alfonso.jpg',
              known_for: [{ title: 'Gravity' }, { title: 'Roma' }],
            },
            {
              id: 99999,
              name: 'Carlos Cuarón',
              known_for_department: 'Writing',
              profile_path: '/carlos.jpg',
              known_for: [{ title: 'Y Tu Mamá También' }],
            },
          ],
        });
      }
      return jsonResponse({});
    };

    // Short query < 2 chars returns [] without calling network
    expect(
      await searchPeopleProfiles({
        query: 'a',
        tmdbApiKey: 'test-key',
        httpFetch: mockFetch,
        timeoutMs: 2000,
      }),
    ).toEqual([]);
    expect(imdbCalls).toBe(0);
    expect(tmdbCalls).toBe(0);

    const first = await searchPeopleProfiles({
      query: 'Cuaron',
      tmdbApiKey: 'test-key',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(first).toHaveLength(3);
    expect(first[0]?.name).toBe('Alfonso Cuarón');
    expect(first[0]?.imageUrl).toBe('https://image.tmdb.org/t/p/w185/alfonso.jpg');
    expect(first[1]?.name).toBe('Jonás Cuarón');
    expect(first[1]?.imageUrl).toBe('https://m.media-amazon.com/jonas.jpg');
    expect(first[2]?.name).toBe('Carlos Cuarón');
    expect(imdbCalls).toBe(1);
    expect(tmdbCalls).toBe(1);

    // Second call with same query hits cache (no extra network calls)
    const cached = await searchPeopleProfiles({
      query: 'cuaron',
      tmdbApiKey: 'test-key',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(cached).toHaveLength(3);
    expect(imdbCalls).toBe(1);
    expect(tmdbCalls).toBe(1);
  });
});

// ============================================================================
// 3. GENRES & EXCLUDE GENRES EXHAUSTIVE MATRIX
// ============================================================================
describe('3. Genres & Exclude Genres Exhaustive Matrix', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  const genreCorpus = [
    {
      id: 'tt4000001',
      name: 'Pure Drama',
      year: 2020,
      genres: ['Drama'],
      imdbRating: '8.0',
    },
    {
      id: 'tt4000002',
      name: 'Drama Thriller Mystery',
      year: 2021,
      genres: ['Drama', 'Thriller', 'Mystery'],
      imdbRating: '8.2',
    },
    {
      id: 'tt4000003',
      name: 'Drama Horror',
      year: 2019,
      genres: ['Drama', 'Horror'],
      imdbRating: '7.5',
    },
    {
      id: 'tt4000004',
      name: 'Drama Romance',
      year: 2018,
      genres: ['Drama', 'Romance'],
      imdbRating: '7.8',
    },
    {
      id: 'tt4000005',
      name: 'Science Fiction Epic',
      year: 2022,
      genres: ['Science Fiction', 'Action & Adventure'],
      imdbRating: '8.4',
    },
    {
      id: 'tt4000006',
      name: 'Sci-Fi Fantasy Show',
      year: 2023,
      genres: ['Sci-Fi & Fantasy', 'War & Politics'],
      imdbRating: '8.6',
    },
  ];

  const makeCatalogMock = (): HttpFetch => async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/catalog/movie/')) {
      return jsonResponse({ metas: genreCorpus });
    }
    return jsonResponse({ metas: [] });
  };

  it('handles single genre, multi-genre AND (2-3 genres), excludeGenres (single & multiple), and combined genres + excludeGenres', async () => {
    const mockFetch = makeCatalogMock();

    const single = await discoverMedia({
      type: 'movie',
      genres: ['Drama'],
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(single.items.map((i) => i.title)).toEqual([
      'Pure Drama',
      'Drama Thriller Mystery',
      'Drama Horror',
      'Drama Romance',
    ]);

    const threeGenres = await discoverMedia({
      type: 'movie',
      genres: ['Drama', 'Thriller', 'Mystery'],
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(threeGenres.items.map((i) => i.title)).toEqual([
      'Drama Thriller Mystery',
    ]);

    const dramaNoHorrorNoRomance = await discoverMedia({
      type: 'movie',
      genres: ['Drama'],
      excludeGenres: ['Horror', 'Romance'],
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(dramaNoHorrorNoRomance.items.map((i) => i.title)).toEqual([
      'Pure Drama',
      'Drama Thriller Mystery',
    ]);
  });

  it.each([
    {
      genres: ['Sci-Fi'],
      expected: ['Science Fiction Epic', 'Sci-Fi Fantasy Show'],
    },
    {
      genres: ['Science Fiction'],
      expected: ['Science Fiction Epic', 'Sci-Fi Fantasy Show'],
    },
    {
      genres: ['Action', 'Adventure'],
      expected: ['Science Fiction Epic'],
    },
    {
      genres: ['Fantasy', 'War'],
      expected: ['Sci-Fi Fantasy Show'],
    },
  ])(
    'normalizes genre aliases for $genres -> $expected',
    async ({ genres, expected }) => {
      const res = await discoverMedia({
        type: 'movie',
        genres,
        sort: 'popular',
        page: 1,
        httpFetch: makeCatalogMock(),
        timeoutMs: 2000,
      });
      expect(res.items.map((i) => i.title)).toEqual(expected);
    },
  );

  it.each(['Reality-TV', 'Talk-Show', 'Game-Show'])(
    'series-only genre "%s" in type="all" queries ONLY series catalog and never movie catalog',
    async (seriesGenre) => {
      const requestedUrls: string[] = [];
      const mockFetch: HttpFetch = async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        requestedUrls.push(url);
        if (url.includes('/catalog/series/')) {
          return jsonResponse({
            metas: [
              {
                id: 'tt4100001',
                name: `${seriesGenre} Hit`,
                year: 2022,
                genres: [seriesGenre],
              },
            ],
          });
        }
        return jsonResponse({ metas: [] });
      };

      const res = await discoverMedia({
        type: 'all',
        genres: [seriesGenre],
        sort: 'popular',
        page: 1,
        httpFetch: mockFetch,
        timeoutMs: 2000,
      });

      expect(requestedUrls.some((u) => u.includes('/catalog/series/'))).toBe(
        true,
      );
      expect(requestedUrls.some((u) => u.includes('/catalog/movie/'))).toBe(
        false,
      );
      expect(res.items.map((i) => i.title)).toEqual([`${seriesGenre} Hit`]);
    },
  );
});

// ============================================================================
// 4. AWARDS & NOMINATIONS EXHAUSTIVE MATRIX
// ============================================================================
describe('4. Awards & Nominations Exhaustive Matrix', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  const awardCorpus: Array<{
    label: string;
    raw: string | undefined;
    expectedMatches: Record<MediaAwardFilter, boolean>;
  }> = [
    {
      label: '1 Oscar win',
      raw: 'Won 1 Oscar. 15 wins & 22 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: true,
        oscar_nominated: true,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: true,
      },
    },
    {
      label: '4 Oscars win (Parasite)',
      raw: 'Won 4 Oscars. 309 wins & 261 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: true,
        oscar_nominated: true,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: true,
      },
    },
    {
      label: '11 Oscars + Another X wins',
      raw: 'Won 11 Oscars. Another 114 wins & 83 nominations.',
      expectedMatches: {
        any_award: true,
        oscar_winner: true,
        oscar_nominated: true,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: true,
      },
    },
    {
      label: '7 Oscar nominations (0 wins)',
      raw: 'Nominated for 7 Oscars. 21 wins & 43 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: true,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: true,
      },
    },
    {
      label: '1 Oscar nomination (low wins)',
      raw: 'Nominated for 1 Oscar. 3 wins & 8 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: true,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: '16 Primetime Emmys',
      raw: 'Won 16 Primetime Emmys. 172 wins & 269 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: true,
        bafta: false,
        highly_awarded: true,
      },
    },
    {
      label: '2 Daytime Emmys',
      raw: 'Won 2 Daytime Emmys. 5 wins & 12 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: true,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: '4 Primetime Emmy nominations',
      raw: 'Nominated for 4 Primetime Emmys. 2 wins & 10 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: true,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: '1 BAFTA Film Award',
      raw: 'Won 1 BAFTA Film Award. 2 wins & 5 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: true,
        highly_awarded: false,
      },
    },
    {
      label: '3 BAFTA TV Awards',
      raw: 'Won 3 BAFTA TV Awards. 12 wins & 24 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: true,
        highly_awarded: false,
      },
    },
    {
      label: '2 BAFTA Television nominations',
      raw: 'Nominated for 2 BAFTA Television Awards. 1 win & 4 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: true,
        highly_awarded: false,
      },
    },
    {
      label: '2 Golden Globes + Another wins',
      raw: 'Won 2 Golden Globes. Another 12 wins & 30 nominations.',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: true,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: '3 Golden Globe nominations',
      raw: 'Nominated for 3 Golden Globes. 4 wins & 9 nominations total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: true,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: 'Another 25 wins & 40 nominations',
      raw: 'Another 25 wins & 40 nominations',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: true,
      },
    },
    {
      label: '2 wins & 2 nominations',
      raw: '2 wins & 2 nominations',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: '1 win total',
      raw: '1 win total',
      expectedMatches: {
        any_award: true,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: '3 nominations total (0 wins)',
      raw: '3 nominations total',
      expectedMatches: {
        any_award: false,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: 'N/A',
      raw: 'N/A',
      expectedMatches: {
        any_award: false,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: 'empty string',
      raw: '',
      expectedMatches: {
        any_award: false,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
    {
      label: 'undefined',
      raw: undefined,
      expectedMatches: {
        any_award: false,
        oscar_winner: false,
        oscar_nominated: false,
        golden_globe: false,
        emmy: false,
        bafta: false,
        highly_awarded: false,
      },
    },
  ];

  it.each(awardCorpus)(
    'matches all 7 award filters accurately for "$label"',
    ({ raw, expectedMatches }) => {
      const summary = parseAwardsSummary(raw);
      for (const [filter, expected] of Object.entries(expectedMatches) as Array<
        [MediaAwardFilter, boolean]
      >) {
        expect(matchesAwardFilter(raw, summary, filter)).toBe(expected);
      }
    },
  );

  it('ranks sort="awards" prestige accurately: Oscars > Emmys/BAFTAs > Golden Globes > total wins > no awards', async () => {
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/catalog/movie/')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt5000001',
              name: 'No Awards',
              year: 2020,
              imdbRating: '9.0',
              awards: 'N/A',
            },
            {
              id: 'tt5000002',
              name: 'Minor Wins',
              year: 2020,
              imdbRating: '7.0',
              awards: '5 wins & 4 nominations total',
            },
            {
              id: 'tt5000003',
              name: 'Golden Globe Winner',
              year: 2020,
              imdbRating: '7.5',
              awards: 'Won 1 Golden Globe. 2 wins & 4 nominations total',
            },
            {
              id: 'tt5000004',
              name: 'BAFTA Winner',
              year: 2020,
              imdbRating: '7.5',
              awards: 'Won 1 BAFTA Film Award. 2 wins & 4 nominations total',
            },
            {
              id: 'tt5000005',
              name: 'Oscar Winner',
              year: 2020,
              imdbRating: '7.5',
              awards: 'Won 1 Oscar. 2 wins & 4 nominations total',
            },
          ],
        });
      }
      return jsonResponse({ metas: [] });
    };

    const res = await discoverMedia({
      type: 'movie',
      sort: 'awards',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(res.items.map((i) => i.title)).toEqual([
      'Oscar Winner',
      'BAFTA Winner',
      'Golden Globe Winner',
      'Minor Wins',
      'No Awards',
    ]);
    expect(
      computeAwardScore(undefined, 'Won 1 Oscar. 2 wins & 4 nominations total'),
    ).toBeGreaterThan(
      computeAwardScore(
        undefined,
        'Won 1 BAFTA Film Award. 2 wins & 4 nominations total',
      ),
    );
  });
});

// ============================================================================
// 5. NUMERIC & RANGE FILTERS EXHAUSTIVE MATRIX
// ============================================================================
describe('5. Numeric & Range Filters Exhaustive Matrix', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  const numericCorpus = [
    {
      id: 'tt6000001',
      name: 'Classic 1994',
      year: 1994,
      imdbRating: '8.9',
      runtime: '90 min',
    },
    {
      id: 'tt6000002',
      name: 'Turn 1999',
      year: 1999,
      imdbRating: '8.0',
      runtime: '120 min',
    },
    {
      id: 'tt6000003',
      name: 'Mid 2012',
      year: 2012,
      imdbRating: '7.9',
      runtime: '150 min',
    },
    {
      id: 'tt6000004',
      name: 'Recent 2019',
      year: 2019,
      imdbRating: '8.5',
      runtime: '105 min',
    },
    {
      id: 'tt6000005',
      name: 'Modern 2024',
      year: 2024,
      imdbRating: '7.0',
      runtime: '185 min',
    },
    {
      id: 'tt6000006',
      name: 'Missing Metadata',
      // No year, no imdbRating, no runtime
    },
  ];

  const makeNumericMock = (requestedUrls?: string[]): HttpFetch => async (
    input,
  ) => {
    const url = typeof input === 'string' ? input : input.toString();
    requestedUrls?.push(url);
    if (url.includes('/catalog/movie/year/genre=1999')) {
      return jsonResponse({ metas: [numericCorpus[1]] });
    }
    if (url.includes('/catalog/movie/')) {
      return jsonResponse({ metas: numericCorpus });
    }
    return jsonResponse({ metas: [] });
  };

  it('handles yearFrom only, yearTo only, decade ranges, exact single year catalog, and inverted year bounds', async () => {
    const urls: string[] = [];
    const mockFetch = makeNumericMock(urls);

    const fromOnly = await discoverMedia({
      type: 'movie',
      yearFrom: 2015,
      sort: 'oldest',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(fromOnly.items.map((i) => i.title)).toEqual([
      'Recent 2019',
      'Modern 2024',
    ]);

    const toOnly = await discoverMedia({
      type: 'movie',
      yearTo: 1999,
      sort: 'oldest',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(toOnly.items.map((i) => i.title)).toEqual([
      'Classic 1994',
      'Turn 1999',
    ]);

    const decade90s = await discoverMedia({
      type: 'movie',
      yearFrom: 1990,
      yearTo: 1999,
      sort: 'oldest',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(decade90s.items.map((i) => i.title)).toEqual([
      'Classic 1994',
      'Turn 1999',
    ]);

    const exactYear = await discoverMedia({
      type: 'movie',
      yearFrom: 1999,
      yearTo: 1999,
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(urls.some((u) => u.includes('/catalog/movie/year/genre=1999'))).toBe(
      true,
    );
    expect(exactYear.items.map((i) => i.title)).toEqual(['Turn 1999']);

    // Inverted bounds: yearFrom: 2020, yearTo: 2010 -> auto-swaps to 2010-2020
    const invertedYears = await discoverMedia({
      type: 'movie',
      yearFrom: 2020,
      yearTo: 2010,
      sort: 'oldest',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(invertedYears.items.map((i) => i.title)).toEqual([
      'Mid 2012',
      'Recent 2019',
    ]);
  });

  it('enforces minRating exact boundary (8.0 included, 7.9 excluded, undefined excluded)', async () => {
    const res = await discoverMedia({
      type: 'movie',
      minRating: 8.0,
      sort: 'rating',
      page: 1,
      httpFetch: makeNumericMock(),
      timeoutMs: 2000,
    });
    expect(res.items.map((i) => i.title)).toEqual([
      'Classic 1994',
      'Recent 2019',
      'Turn 1999',
    ]);
    expect(res.items.map((i) => i.title)).not.toContain('Mid 2012');
    expect(res.items.map((i) => i.title)).not.toContain('Missing Metadata');
  });

  it('handles minRuntime only, maxRuntime only, range 90-120, and inverted runtime bounds (150-90)', async () => {
    const mockFetch = makeNumericMock();

    const minOnly = await discoverMedia({
      type: 'movie',
      minRuntime: 150,
      sort: 'runtime_asc',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(minOnly.items.map((i) => i.title)).toEqual([
      'Mid 2012',
      'Modern 2024',
    ]);

    const maxOnly = await discoverMedia({
      type: 'movie',
      maxRuntime: 105,
      sort: 'runtime_asc',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(maxOnly.items.map((i) => i.title)).toEqual([
      'Classic 1994',
      'Recent 2019',
    ]);

    const range = await discoverMedia({
      type: 'movie',
      minRuntime: 90,
      maxRuntime: 120,
      sort: 'runtime_asc',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(range.items.map((i) => i.title)).toEqual([
      'Classic 1994',
      'Recent 2019',
      'Turn 1999',
    ]);

    // Inverted bounds: minRuntime: 150, maxRuntime: 90 -> auto-swaps to 90-150
    const invertedRt = await discoverMedia({
      type: 'movie',
      minRuntime: 150,
      maxRuntime: 90,
      sort: 'runtime_asc',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(invertedRt.items.map((i) => i.title)).toEqual([
      'Classic 1994',
      'Recent 2019',
      'Turn 1999',
      'Mid 2012',
    ]);
  });
});

// ============================================================================
// 6. COUNTRY FILTER EXHAUSTIVE MATRIX
// ============================================================================
describe('6. Country Filter Exhaustive Matrix', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  const countryCorpus = [
    { id: 'tt7000001', name: 'US Standard', country: 'United States' },
    { id: 'tt7000002', name: 'US Legacy USA', country: 'USA' },
    { id: 'tt7000003', name: 'US Legacy Dotted', country: 'U.S.A.' },
    {
      id: 'tt7000004',
      name: 'Multi Co-Prod',
      country: 'United Kingdom, United States, Canada',
    },
    { id: 'tt7000005', name: 'UK Short', country: 'UK' },
    { id: 'tt7000006', name: 'Korea Standard', country: 'South Korea' },
    { id: 'tt7000007', name: 'Korea Republic', country: 'Republic of Korea' },
    { id: 'tt7000008', name: 'Brazil Film', country: 'Brazil' },
    { id: 'tt7000009', name: 'Mexico Film', country: 'Mexico' },
    { id: 'tt7000010', name: 'France Film', country: 'France' },
    { id: 'tt7000011', name: 'Japan Film', country: 'Japan' },
    { id: 'tt7000012', name: 'West Germany Film', country: 'West Germany' },
    { id: 'tt7000013', name: 'Soviet Film', country: 'Soviet Union' },
  ];

  const mockFetch: HttpFetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/catalog/movie/')) {
      return jsonResponse({ metas: countryCorpus });
    }
    return jsonResponse({ metas: [] });
  };

  it.each<{ country: string; expected: string[] }>([
    {
      country: 'United States',
      expected: [
        'US Standard',
        'US Legacy USA',
        'US Legacy Dotted',
        'Multi Co-Prod',
      ],
    },
    {
      country: 'United Kingdom',
      expected: ['Multi Co-Prod', 'UK Short'],
    },
    {
      country: 'South Korea',
      expected: ['Korea Standard', 'Korea Republic'],
    },
    { country: 'Brazil', expected: ['Brazil Film'] },
    { country: 'Brasil', expected: ['Brazil Film'] },
    { country: 'Méx', expected: ['Mexico Film'] },
    { country: 'France', expected: ['France Film'] },
    { country: 'Japan', expected: ['Japan Film'] },
    { country: 'Germany', expected: ['West Germany Film'] },
    { country: 'Russia', expected: ['Soviet Film'] },
  ])(
    'country="$country" matches $expected',
    async ({ country, expected }) => {
      const res = await discoverMedia({
        type: 'movie',
        country,
        sort: 'popular',
        page: 1,
        httpFetch: mockFetch,
        timeoutMs: 2000,
      });
      expect(res.items.map((i) => i.title)).toEqual(expected);
    },
  );
});

// ============================================================================
// 7. ALL 8 SORT MODES (including missing metadata sorting last, never NaN)
// ============================================================================
describe('7. All 8 Sort Modes', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  const sortCorpus = [
    {
      id: 'tt8000001',
      name: 'Charlie',
      year: 2010,
      imdbRating: '8.5',
      runtime: '120 min',
      awards: 'Won 1 Golden Globe. 5 wins & 10 nominations total',
    },
    {
      id: 'tt8000002',
      name: 'Alpha',
      year: 2023,
      imdbRating: '7.2',
      runtime: '95 min',
      awards: 'Won 3 Oscars. 40 wins & 60 nominations total',
    },
    {
      id: 'tt8000003',
      name: 'Bravo',
      year: 1995,
      imdbRating: '9.1',
      runtime: '170 min',
      awards: '10 wins & 12 nominations total',
    },
    {
      id: 'tt8000004',
      name: 'Delta Missing',
      // Missing year, rating, runtime, awards
    },
  ];

  const mockFetch: HttpFetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/catalog/movie/')) {
      return jsonResponse({ metas: sortCorpus });
    }
    return jsonResponse({ metas: [] });
  };

  it.each<{ sort: MediaDiscoverSort; expectedOrder: string[] }>([
    {
      sort: 'popular',
      expectedOrder: ['Charlie', 'Alpha', 'Bravo', 'Delta Missing'],
    },
    {
      sort: 'rating',
      expectedOrder: ['Bravo', 'Charlie', 'Alpha', 'Delta Missing'],
    },
    {
      sort: 'newest',
      expectedOrder: ['Alpha', 'Charlie', 'Bravo', 'Delta Missing'],
    },
    {
      sort: 'oldest',
      expectedOrder: ['Bravo', 'Charlie', 'Alpha', 'Delta Missing'],
    },
    {
      sort: 'title',
      expectedOrder: ['Alpha', 'Bravo', 'Charlie', 'Delta Missing'],
    },
    {
      sort: 'awards',
      expectedOrder: ['Alpha', 'Charlie', 'Bravo', 'Delta Missing'],
    },
    {
      sort: 'runtime_asc',
      expectedOrder: ['Alpha', 'Charlie', 'Bravo', 'Delta Missing'],
    },
    {
      sort: 'runtime_desc',
      expectedOrder: ['Bravo', 'Charlie', 'Alpha', 'Delta Missing'],
    },
  ])('sort="$sort" orders items deterministically with missing values last', async ({ sort, expectedOrder }) => {
    const res = await discoverMedia({
      type: 'movie',
      sort,
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(res.items.map((i) => i.title)).toEqual(expectedOrder);
  });
});

// ============================================================================
// 8. COMBINED MULTI-FILTER STRESS TESTS
// ============================================================================
describe('8. Combined Multi-Filter Stress Tests', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  it('combines people + genres + excludeGenres + award + yearFrom/To + minRating + minRuntime/maxRuntime + country + sort simultaneously', async () => {
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/catalog/movie/top/search=')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt9100001',
              name: 'Perfect Match',
              year: 2019,
              imdbRating: '8.5',
              runtime: '132 min',
              genres: ['Drama', 'Thriller'],
              director: ['Bong Joon Ho'],
              cast: ['Song Kang-ho'],
              country: 'South Korea',
              awards: 'Won 4 Oscars. 309 wins & 261 nominations total',
            },
            {
              id: 'tt9100002',
              name: 'Wrong Genre Excluded',
              year: 2019,
              imdbRating: '8.6',
              runtime: '130 min',
              genres: ['Drama', 'Thriller', 'Horror'],
              director: ['Bong Joon Ho'],
              cast: ['Song Kang-ho'],
              country: 'South Korea',
              awards: 'Won 2 Oscars. 50 wins & 80 nominations total',
            },
            {
              id: 'tt9100003',
              name: 'Too Short',
              year: 2018,
              imdbRating: '8.8',
              runtime: '95 min',
              genres: ['Drama', 'Thriller'],
              director: ['Bong Joon Ho'],
              cast: ['Song Kang-ho'],
              country: 'South Korea',
              awards: 'Won 1 Oscar. 20 wins & 30 nominations total',
            },
            {
              id: 'tt9100004',
              name: 'Wrong Country',
              year: 2017,
              imdbRating: '8.4',
              runtime: '125 min',
              genres: ['Drama', 'Thriller'],
              director: ['Bong Joon Ho'],
              cast: ['Song Kang-ho'],
              country: 'United States',
              awards: 'Won 1 Oscar. 20 wins & 30 nominations total',
            },
            {
              id: 'tt9100005',
              name: 'No Oscar Win',
              year: 2016,
              imdbRating: '8.3',
              runtime: '130 min',
              genres: ['Drama', 'Thriller'],
              director: ['Bong Joon Ho'],
              cast: ['Song Kang-ho'],
              country: 'South Korea',
              awards: 'Nominated for 2 Oscars. 15 wins & 30 nominations total',
            },
          ],
        });
      }
      return jsonResponse({ metas: [] });
    };

    const res = await discoverMedia({
      type: 'movie',
      people: ['Bong Joon Ho', 'Song Kang-ho'],
      personRole: 'any',
      genres: ['Drama', 'Thriller'],
      excludeGenres: ['Horror'],
      award: 'oscar_winner',
      yearFrom: 2015,
      yearTo: 2022,
      minRating: 8.0,
      minRuntime: 110,
      maxRuntime: 150,
      country: 'South Korea',
      sort: 'awards',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(res.items.map((i) => i.title)).toEqual(['Perfect Match']);
  });

  it('combines text query + metadata filters with stub hydration and accent-insensitive title relevance (amelie -> Amélie)', async () => {
    const hydratedUrls: string[] = [];
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('v3.sg.media-imdb.com/suggestion')) {
        return jsonResponse({
          d: [
            {
              id: 'tt0211915',
              l: 'Amélie',
              qid: 'movie',
              y: 2001,
              i: { imageUrl: 'https://m.media-amazon.com/amelie.jpg' },
            },
          ],
        });
      }
      if (url.includes('/catalog/movie/top/search=')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt9200002',
              name: 'Amelie Documentary',
              year: 2010,
              // Stub without genres/rating/awards/country
            },
            {
              id: 'tt0211915',
              name: 'Amélie',
              year: 2001,
              // Stub without genres/rating/awards/country
            },
          ],
        });
      }
      if (url.includes('/meta/movie/tt0211915.json')) {
        hydratedUrls.push(url);
        return jsonResponse({
          meta: {
            id: 'tt0211915',
            name: 'Amélie',
            year: 2001,
            imdbRating: '8.3',
            runtime: '122 min',
            genres: ['Comedy', 'Romance'],
            country: 'France',
            awards: 'Nominated for 5 Oscars. 59 wins & 74 nominations total',
          },
        });
      }
      if (url.includes('/meta/movie/tt9200002.json')) {
        hydratedUrls.push(url);
        return jsonResponse({
          meta: {
            id: 'tt9200002',
            name: 'Amelie Documentary',
            year: 2010,
            imdbRating: '6.2',
            runtime: '60 min',
            genres: ['Documentary'],
            country: 'Germany',
            awards: 'N/A',
          },
        });
      }
      return jsonResponse({ metas: [] });
    };

    const res = await discoverMedia({
      type: 'movie',
      query: 'amelie',
      genres: ['Romance'],
      minRating: 8.0,
      award: 'oscar_nominated',
      country: 'France',
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(hydratedUrls.length).toBeGreaterThanOrEqual(2);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.title).toBe('Amélie');
    expect(res.items[0]?.posterUrl).toBe('https://m.media-amazon.com/amelie.jpg');
  });
});

// ============================================================================
// 9. DETERMINISTIC BILINGUAL AI FILTER PARSER STRESS MATRIX
// ============================================================================
describe('9. Deterministic Bilingual AI Filter Parser Stress Matrix', () => {
  it.each<{
    query: string;
    expected: Partial<ReturnType<typeof parseDeterministicFilters>>;
  }>([
    {
      query: 'séries longas',
      expected: { mediaType: 'series', minRuntime: 140 },
    },
    {
      query: 'filmes mais premiados',
      expected: { mediaType: 'movie', sort: 'awards' },
    },
    {
      query: 'filmes épicos',
      expected: { mediaType: 'movie', minRuntime: 140 },
    },
    {
      query: 'filmes da índia',
      expected: { mediaType: 'movie', country: 'India' },
    },
    {
      query: 'comedy without horror 2010s',
      expected: {
        genres: ['Comedy'],
        excludeGenres: ['Horror'],
        yearFrom: 2010,
        yearTo: 2019,
      },
    },
    {
      query: 'movies 2+ hours',
      expected: {
        mediaType: 'movie',
        minRuntime: 120,
        minRating: undefined,
      },
    },
    {
      query:
        'filmes do Christopher Nolan ganhadores do oscar anos 2010 até 2h30',
      expected: {
        mediaType: 'movie',
        person: 'Christopher Nolan',
        award: 'oscar_winner',
        yearFrom: 2010,
        yearTo: 2019,
        maxRuntime: 150,
      },
    },
    {
      query: 'séries coreanas nota 8.5+ com emmy sem terror',
      expected: {
        mediaType: 'series',
        country: 'South Korea',
        minRating: 8.5,
        award: 'emmy',
        excludeGenres: ['Horror'],
      },
    },
    {
      query: 'comédia romântica curta',
      expected: {
        genres: ['Comedy', 'Romance'],
        maxRuntime: 100,
      },
    },
    {
      query: 'filmes escritos por Charlie Kaufman',
      expected: {
        mediaType: 'movie',
        person: 'Charlie Kaufman',
        personRole: 'writer',
      },
    },
    {
      query: 'classic japanese animation',
      expected: {
        yearTo: 1999,
        country: 'Japan',
        genres: ['Animation'],
      },
    },
    {
      query: 'british drama bafta between 2000 and 2015',
      expected: {
        country: 'United Kingdom',
        genres: ['Drama'],
        award: 'bafta',
        yearFrom: 2000,
        yearTo: 2015,
      },
    },
    {
      query: 'filmes brasileiros bem avaliados',
      expected: {
        mediaType: 'movie',
        country: 'Brazil',
        minRating: 7.5,
        sort: 'rating',
      },
    },
    {
      query: 'shortest documentaries without war',
      expected: {
        genres: ['Documentary'],
        excludeGenres: ['War'],
        sort: 'runtime_asc',
      },
    },
    {
      query: 'filmes estrelados por Kirsten Dunst anos 90',
      expected: {
        mediaType: 'movie',
        person: 'Kirsten Dunst',
        personRole: 'cast',
        yearFrom: 1990,
        yearTo: 1999,
      },
    },
    {
      query: 'filmes do Brasil com globo de ouro',
      expected: {
        mediaType: 'movie',
        country: 'Brazil',
        award: 'golden_globe',
      },
    },
  ])('parses "$query"', ({ query, expected }) => {
    const parsed = parseDeterministicFilters(query);
    for (const [key, value] of Object.entries(expected)) {
      expect(parsed[key as keyof typeof parsed]).toEqual(value);
    }
  });
});
