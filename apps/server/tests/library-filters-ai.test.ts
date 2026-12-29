import { describe, expect, it, beforeEach } from 'vitest';
import {
  buildAiFilterChips,
  computeAwardScore,
  matchesAwardFilter,
  parseAwardsSummary,
  parseDeterministicFilters,
} from '@watchbook/shared';
import { createCoreApp } from '../src/coreApp.js';
import { createDbClient } from '../src/db/client.js';
import { initSchema } from '../src/db/schema.js';
import { clearAiFilterCache, parseAiFilters } from '../src/providers/aiFilter.js';
import { clearDiscoverCache, discoverMedia } from '../src/providers/discover.js';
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

describe('Shared Awards Parser, Filter & Score', () => {
  it('parses Oscars won/nominated, Golden Globes, Primetime Emmys, BAFTA, and "Another X wins & Y nominations"', () => {
    const oscarWin = parseAwardsSummary(
      'Won 4 Oscars. 309 wins & 261 nominations total',
    );
    expect(oscarWin).toEqual({
      oscarWins: 4,
      oscarNominations: 0,
      emmyWins: 0,
      emmyNominations: 0,
      goldenGlobeWins: 0,
      goldenGlobeNominations: 0,
      baftaWins: 0,
      baftaNominations: 0,
      totalWins: 309,
      totalNominations: 261,
      highlight: '4 Oscars',
    });

    const oscarNom = parseAwardsSummary(
      'Nominated for 7 Oscars. 21 wins & 43 nominations total',
    );
    expect(oscarNom?.oscarWins).toBe(0);
    expect(oscarNom?.oscarNominations).toBe(7);
    expect(oscarNom?.highlight).toBe('7 Oscar noms');

    const emmy = parseAwardsSummary(
      'Won 16 Primetime Emmys. 172 wins & 269 nominations total',
    );
    expect(emmy?.emmyWins).toBe(16);
    expect(emmy?.highlight).toBe('16 Emmys');

    const goldenGlobeAnother = parseAwardsSummary(
      'Won 2 Golden Globes. Another 12 wins & 30 nominations.',
    );
    expect(goldenGlobeAnother?.goldenGlobeWins).toBe(2);
    expect(goldenGlobeAnother?.totalWins).toBe(14);
    expect(goldenGlobeAnother?.totalNominations).toBe(30);
    expect(goldenGlobeAnother?.highlight).toBe('2 Golden Globes');

    const bafta = parseAwardsSummary(
      'Won 1 BAFTA Film Award. 2 wins & 5 nominations total',
    );
    expect(bafta?.baftaWins).toBe(1);
    expect(bafta?.totalWins).toBe(2);
    expect(bafta?.totalNominations).toBe(5);
    expect(bafta?.highlight).toBe('1 BAFTA');

    const anotherOscar = parseAwardsSummary(
      'Won 4 Oscars. Another 153 wins & 221 nominations total',
    );
    expect(anotherOscar?.totalWins).toBe(157);
    expect(anotherOscar?.totalNominations).toBe(221);

    expect(parseAwardsSummary('N/A')).toBeUndefined();
    expect(parseAwardsSummary('')).toBeUndefined();
    expect(parseAwardsSummary('   ')).toBeUndefined();
    expect(parseAwardsSummary(null)).toBeUndefined();
    expect(parseAwardsSummary(undefined)).toBeUndefined();
  });

  it('matches award filters and ranks computeAwardScore accurately', () => {
    const oscarWinnerRaw = 'Won 3 Oscars. 98 wins & 145 nominations total';
    const oscarNomRaw = 'Nominated for 5 Oscars. 10 wins & 20 nominations total';
    const emmyRaw = 'Won 12 Primetime Emmys. 50 wins & 80 nominations total';
    const ggRaw = 'Nominated for 2 Golden Globes. 5 wins & 12 nominations total';
    const baftaRaw = 'Won 1 BAFTA Film Award. 2 wins & 5 nominations total';

    expect(matchesAwardFilter(oscarWinnerRaw, undefined, 'oscar_winner')).toBe(true);
    expect(matchesAwardFilter(oscarWinnerRaw, undefined, 'oscar_nominated')).toBe(true);
    expect(matchesAwardFilter(oscarWinnerRaw, undefined, 'highly_awarded')).toBe(true);

    expect(matchesAwardFilter(oscarNomRaw, undefined, 'oscar_winner')).toBe(false);
    expect(matchesAwardFilter(oscarNomRaw, undefined, 'oscar_nominated')).toBe(true);

    expect(matchesAwardFilter(emmyRaw, undefined, 'emmy')).toBe(true);
    expect(matchesAwardFilter(emmyRaw, undefined, 'highly_awarded')).toBe(true);

    expect(matchesAwardFilter(ggRaw, undefined, 'golden_globe')).toBe(true);
    expect(matchesAwardFilter(ggRaw, undefined, 'highly_awarded')).toBe(false);

    expect(matchesAwardFilter(baftaRaw, undefined, 'bafta')).toBe(true);
    expect(matchesAwardFilter(baftaRaw, undefined, 'any_award')).toBe(true);

    expect(matchesAwardFilter('N/A', undefined, 'any_award')).toBe(false);
    expect(matchesAwardFilter('', undefined, 'oscar_winner')).toBe(false);

    expect(computeAwardScore(undefined, 'N/A')).toBe(0);
    expect(computeAwardScore(undefined, oscarWinnerRaw)).toBeGreaterThan(
      computeAwardScore(undefined, oscarNomRaw),
    );
    expect(computeAwardScore(undefined, emmyRaw)).toBeGreaterThan(
      computeAwardScore(undefined, baftaRaw),
    );
    expect(computeAwardScore(undefined, baftaRaw)).toBeGreaterThan(0);
  });
});

describe('Shared Deterministic AI Filter Parser & Chips', () => {
  it('parses PT-BR director + Oscar winner + decade + maxRuntime query', () => {
    const parsed = parseDeterministicFilters(
      'filmes dirigidos por Christopher Nolan vencedores do oscar anos 2010 até 2h30',
    );
    expect(parsed.mediaType).toBe('movie');
    expect(parsed.person).toBe('Christopher Nolan');
    expect(parsed.personRole).toBe('director');
    expect(parsed.award).toBe('oscar_winner');
    expect(parsed.yearFrom).toBe(2010);
    expect(parsed.yearTo).toBe(2019);
    expect(parsed.maxRuntime).toBe(150);

    const chipsPt = buildAiFilterChips(parsed, 'pt-BR');
    expect(chipsPt.map((c) => c.label)).toEqual(
      expect.arrayContaining([
        'Filmes',
        'Direção: Christopher Nolan',
        'Vencedor do Oscar',
        '2010–2019',
        '≤ 150m',
      ]),
    );
  });

  it('parses EN sci-fi series + minRating + excludeGenres + Emmy', () => {
    const parsed = parseDeterministicFilters(
      'sci-fi series rating 8.0+ without horror emmy',
    );
    expect(parsed.mediaType).toBe('series');
    expect(parsed.genres).toEqual(['Sci-Fi']);
    expect(parsed.excludeGenres).toEqual(['Horror']);
    expect(parsed.minRating).toBe(8);
    expect(parsed.award).toBe('emmy');

    const chipsEn = buildAiFilterChips(parsed, 'en');
    expect(chipsEn.map((c) => c.label)).toEqual(
      expect.arrayContaining([
        'Series',
        'Emmy',
        'Sci-Fi',
        'No Horror',
        'IMDb 8.0+',
      ]),
    );
  });

  it('parses Korean thriller + Golden Globe + residualQuery', () => {
    const parsed = parseDeterministicFilters(
      'korean thriller golden globe revenge',
    );
    expect(parsed.country).toBe('South Korea');
    expect(parsed.genres).toEqual(['Thriller']);
    expect(parsed.award).toBe('golden_globe');
    expect(parsed.residualQuery).toBe('revenge');
  });

  it('parses writer/cast roles and runtime shortcuts', () => {
    const writerParsed = parseDeterministicFilters(
      'series written by Vince Gilligan over 45 min',
    );
    expect(writerParsed.mediaType).toBe('series');
    expect(writerParsed.person).toBe('Vince Gilligan');
    expect(writerParsed.personRole).toBe('writer');
    expect(writerParsed.minRuntime).toBe(45);

    const castParsed = parseDeterministicFilters(
      'short movies starring Emma Stone',
    );
    expect(castParsed.mediaType).toBe('movie');
    expect(castParsed.person).toBe('Emma Stone');
    expect(castParsed.personRole).toBe('cast');
    expect(castParsed.maxRuntime).toBe(100);

    const epicParsed = parseDeterministicFilters('filmes longos mais antigos');
    expect(epicParsed.mediaType).toBe('movie');
    expect(epicParsed.minRuntime).toBe(140);
    expect(epicParsed.sort).toBe('oldest');
  });
});

describe('searchMediaWithPeople', () => {
  it('extracts IMDb nm... people and does not let documentaries bury a director filmography', async () => {
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('v3.sg.media-imdb.com/suggestion')) {
        return jsonResponse({
          d: [
            {
              id: 'nm0634240',
              l: 'Christopher Nolan',
              s: 'Director, Writer, Producer',
              rank: 15,
              i: { imageUrl: 'https://m.media-amazon.com/nolan.jpg' },
            },
            {
              id: 'nm0000001',
              l: 'Jonathan Nolan',
              s: 'Writer, Producer',
              rank: 120,
            },
            {
              id: 'tt9000001',
              l: 'Christopher Nolan: The Documentary',
              qid: 'movie',
              y: 2023,
              i: { imageUrl: 'https://m.media-amazon.com/doc.jpg' },
            },
          ],
        });
      }
      if (url.includes('/catalog/movie/top/search=')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt9000001',
              name: 'Christopher Nolan: The Documentary',
              year: 2023,
              genres: ['Documentary'],
              poster: 'https://images.metahub.space/poster/medium/tt9000001/img',
            },
            {
              id: 'tt1375666',
              name: 'Inception',
              year: 2010,
              genres: ['Action', 'Sci-Fi'],
              director: ['Christopher Nolan'],
              poster: 'https://images.metahub.space/poster/medium/tt1375666/img',
            },
            {
              id: 'tt0816692',
              name: 'Interstellar',
              year: 2014,
              genres: ['Adventure', 'Drama', 'Sci-Fi'],
              director: ['Christopher Nolan'],
              poster: 'https://images.metahub.space/poster/medium/tt0816692/img',
            },
          ],
        });
      }
      return jsonResponse({ metas: [] });
    };

    const { results, people } = await searchMediaWithPeople({
      query: 'Christopher Nolan',
      type: 'movie',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(people).toHaveLength(2);
    expect(people[0]).toEqual({
      id: 'nm0634240',
      name: 'Christopher Nolan',
      knownFor: 'Director, Writer, Producer',
      imageUrl: 'https://m.media-amazon.com/nolan.jpg',
      source: 'imdb',
    });

    // Feature filmography (Inception, Interstellar) must rank ahead of the documentary about the director
    const titles = results.map((r) => r.title);
    expect(titles.indexOf('Inception')).toBeLessThan(
      titles.indexOf('Christopher Nolan: The Documentary'),
    );
    expect(titles.indexOf('Interstellar')).toBeLessThan(
      titles.indexOf('Christopher Nolan: The Documentary'),
    );
  });
});

describe('discoverMedia advanced filters (People, Awards, ExcludeGenres, Runtime, Sorts)', () => {
  beforeEach(() => {
    clearDiscoverCache();
  });

  it('supports person + personRole (director, cast, writer, any), stub hydration, and optional TMDB credits boost', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);

      // Cinemeta search returns a stub without director/writer/cast -> must hydrate via /meta/
      if (url.includes('/catalog/movie/top/search=')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt1375666',
              name: 'Inception',
              year: 2010,
              genres: ['Action', 'Sci-Fi'],
              imdbRating: '8.8',
            },
            {
              id: 'tt0482571',
              name: 'The Prestige',
              year: 2006,
              genres: ['Drama', 'Mystery'],
              director: ['Christopher Nolan'],
              writer: ['Jonathan Nolan', 'Christopher Nolan'],
              cast: ['Christian Bale', 'Hugh Jackman'],
            },
          ],
        });
      }

      if (url.includes('/meta/movie/tt1375666.json')) {
        return jsonResponse({
          meta: {
            id: 'tt1375666',
            name: 'Inception',
            year: 2010,
            genres: ['Action', 'Sci-Fi'],
            imdbRating: '8.8',
            runtime: '148 min',
            director: ['Christopher Nolan'],
            writer: ['Christopher Nolan'],
            cast: ['Leonardo DiCaprio', 'Elliot Page'],
          },
        });
      }

      if (url.includes('api.themoviedb.org/3/search/person')) {
        return jsonResponse({
          results: [{ id: 525, name: 'Christopher Nolan', popularity: 50 }],
        });
      }

      if (url.includes('api.themoviedb.org/3/person/525/combined_credits')) {
        return jsonResponse({
          cast: [
            {
              id: 99901,
              media_type: 'movie',
              title: 'Cameo Film',
              release_date: '2015-05-01',
              popularity: 10,
            },
          ],
          crew: [
            {
              id: 872585,
              media_type: 'movie',
              title: 'Oppenheimer',
              release_date: '2023-07-19',
              popularity: 95,
              department: 'Directing',
              job: 'Director',
            },
            {
              id: 872586,
              media_type: 'movie',
              title: 'Man of Steel',
              release_date: '2013-06-14',
              popularity: 60,
              department: 'Writing',
              job: 'Screenplay',
            },
          ],
        });
      }

      return jsonResponse({ metas: [] });
    };

    // Director role: hydrates Inception stub + merges TMDB directed credit Oppenheimer
    const dirRes = await discoverMedia({
      type: 'movie',
      person: 'Christopher Nolan',
      personRole: 'director',
      sort: 'newest',
      page: 1,
      tmdbApiKey: 'test-tmdb-key',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });

    expect(requestedUrls.some((u) => u.includes('/meta/movie/tt1375666.json'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('/person/525/combined_credits'))).toBe(true);
    expect(dirRes.items.map((i) => i.title)).toEqual([
      'Oppenheimer',
      'Inception',
      'The Prestige',
    ]);

    // Writer role: Inception, The Prestige, Man of Steel
    const writerRes = await discoverMedia({
      type: 'movie',
      person: 'Christopher Nolan',
      personRole: 'writer',
      sort: 'newest',
      page: 1,
      tmdbApiKey: 'test-tmdb-key',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(writerRes.items.map((i) => i.title)).toEqual([
      'Man of Steel',
      'Inception',
      'The Prestige',
    ]);

    // Cast role: Cameo Film (from TMDB)
    const castRes = await discoverMedia({
      type: 'movie',
      person: 'Christopher Nolan',
      personRole: 'cast',
      sort: 'newest',
      page: 1,
      tmdbApiKey: 'test-tmdb-key',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(castRes.items.map((i) => i.title)).toEqual(['Cameo Film']);

    // Any role: all 5 titles
    const anyRes = await discoverMedia({
      type: 'movie',
      person: 'Christopher Nolan',
      personRole: 'any',
      sort: 'title',
      page: 1,
      tmdbApiKey: 'test-tmdb-key',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(anyRes.items).toHaveLength(5);
  });

  it('filters by awards, excludeGenres, minRuntime, and sorts by awards, runtime_asc, runtime_desc', async () => {
    const catalogMetas = [
      {
        id: 'tt1000001',
        name: 'Parasite',
        year: 2019,
        imdbRating: '8.5',
        runtime: '132 min',
        genres: ['Drama', 'Thriller'],
        awards: 'Won 4 Oscars. 309 wins & 261 nominations total',
      },
      {
        id: 'tt1000002',
        name: 'The Banshees of Inisherin',
        year: 2022,
        imdbRating: '7.7',
        runtime: '114 min',
        genres: ['Comedy', 'Drama'],
        awards: 'Nominated for 9 Oscars. 136 wins & 358 nominations total',
      },
      {
        id: 'tt1000003',
        name: 'Golden Globe Gem',
        year: 2021,
        imdbRating: '7.8',
        runtime: '95 min',
        genres: ['Comedy', 'Horror'],
        awards: 'Won 2 Golden Globes. Another 5 wins & 10 nominations.',
      },
      {
        id: 'tt1000004',
        name: 'BAFTA Classic',
        year: 2018,
        imdbRating: '7.6',
        runtime: '160 min',
        genres: ['Drama', 'History'],
        awards: 'Won 2 BAFTA Film Awards. 8 wins & 15 nominations total',
      },
      {
        id: 'tt1000005',
        name: 'Emmy Mini',
        year: 2020,
        imdbRating: '8.9',
        runtime: '60 min',
        genres: ['Drama'],
        awards: 'Won 11 Primetime Emmys. 45 wins & 70 nominations total',
      },
    ];

    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/catalog/movie/')) {
        return jsonResponse({ metas: catalogMetas });
      }
      return jsonResponse({ metas: [] });
    };

    const oscarWin = await discoverMedia({
      type: 'movie',
      award: 'oscar_winner',
      sort: 'awards',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(oscarWin.items.map((i) => i.title)).toEqual(['Parasite']);

    const oscarNom = await discoverMedia({
      type: 'movie',
      award: 'oscar_nominated',
      sort: 'awards',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(oscarNom.items.map((i) => i.title)).toEqual([
      'Parasite',
      'The Banshees of Inisherin',
    ]);

    const gg = await discoverMedia({
      type: 'movie',
      award: 'golden_globe',
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(gg.items.map((i) => i.title)).toEqual(['Golden Globe Gem']);

    const emmy = await discoverMedia({
      type: 'movie',
      award: 'emmy',
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(emmy.items.map((i) => i.title)).toEqual(['Emmy Mini']);

    const bafta = await discoverMedia({
      type: 'movie',
      award: 'bafta',
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(bafta.items.map((i) => i.title)).toEqual(['BAFTA Classic']);

    const highly = await discoverMedia({
      type: 'movie',
      award: 'highly_awarded',
      sort: 'awards',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(highly.items.map((i) => i.title)).toEqual([
      'Parasite',
      'The Banshees of Inisherin',
      'Emmy Mini',
    ]);

    // excludeGenres + minRuntime + runtime_asc / runtime_desc
    const asc = await discoverMedia({
      type: 'movie',
      excludeGenres: ['Horror'],
      minRuntime: 100,
      sort: 'runtime_asc',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(asc.items.map((i) => i.title)).toEqual([
      'The Banshees of Inisherin',
      'Parasite',
      'BAFTA Classic',
    ]);

    const desc = await discoverMedia({
      type: 'movie',
      excludeGenres: ['Horror'],
      minRuntime: 100,
      sort: 'runtime_desc',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(desc.items.map((i) => i.title)).toEqual([
      'BAFTA Classic',
      'Parasite',
      'The Banshees of Inisherin',
    ]);
  });
});

describe('parseAiFilters (Tier 1 & Tier 2 Hybrid AI)', () => {
  beforeEach(() => {
    clearAiFilterCache();
  });

  it('uses Tier 1 deterministic fallback when no LLM API key is configured', async () => {
    let fetchCalled = false;
    const mockFetch: HttpFetch = async () => {
      fetchCalled = true;
      return jsonResponse({});
    };

    const res = await parseAiFilters(
      { query: 'filmes de terror anos 90', locale: 'pt-BR', currentType: 'all' },
      { httpFetch: mockFetch },
    );

    expect(fetchCalled).toBe(false);
    expect(res.source).toBe('deterministic');
    expect(res.provider).toBeUndefined();
    expect(res.filters.mediaType).toBe('movie');
    expect(res.filters.genres).toEqual(['Horror']);
    expect(res.filters.yearFrom).toBe(1990);
    expect(res.filters.yearTo).toBe(1999);
    expect(res.chips.length).toBeGreaterThan(0);
  });

  it('parses mocked Gemini response and sanitizes unknown/overlapping genres', async () => {
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      expect(url).toContain('generativelanguage.googleapis.com');
      return jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: [
                    '```json',
                    JSON.stringify({
                      mediaType: 'movie',
                      genres: ['Sci-Fi', 'FakeGenre', 'Horror'],
                      excludeGenres: ['Horror', 'AnotherFake'],
                      person: 'Denis Villeneuve',
                      personRole: 'director',
                      award: 'oscar_nominated',
                      yearFrom: 2015,
                      yearTo: 2024,
                      minRating: 7.8,
                      maxRuntime: 180,
                      country: 'Canada',
                      sort: 'rating',
                      residualQuery: '',
                    }),
                    '```',
                  ].join('\n'),
                },
              ],
            },
          },
        ],
      });
    };

    const res = await parseAiFilters(
      { query: 'Villeneuve sci-fi not horror', locale: 'en', currentType: 'all' },
      { httpFetch: mockFetch, geminiApiKey: 'test-gemini-key' },
    );

    expect(res.source).toBe('llm');
    expect(res.provider).toBe('gemini');
    // Unknown genres dropped, overlapping 'Horror' kept in excludeGenres and removed from genres
    expect(res.filters.genres).toEqual(['Sci-Fi']);
    expect(res.filters.excludeGenres).toEqual(['Horror']);
    expect(res.filters.person).toBe('Denis Villeneuve');
    expect(res.filters.personRole).toBe('director');
    expect(res.filters.award).toBe('oscar_nominated');
    expect(res.filters.minRating).toBe(7.8);
  });

  it('parses mocked OpenAI response when openaiApiKey is configured', async () => {
    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      expect(url).toContain('api.openai.com/v1/chat/completions');
      return jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                mediaType: 'series',
                genres: ['Drama', 'Crime'],
                excludeGenres: [],
                person: 'Vince Gilligan',
                personRole: 'writer',
                award: 'emmy',
                minRating: 8.5,
                residualQuery: '',
              }),
            },
          },
        ],
      });
    };

    const res = await parseAiFilters(
      { query: 'emmy crime series by Vince Gilligan', locale: 'en', currentType: 'all' },
      { httpFetch: mockFetch, openaiApiKey: 'test-openai-key' },
    );

    expect(res.source).toBe('llm');
    expect(res.provider).toBe('openai');
    expect(res.filters.mediaType).toBe('series');
    expect(res.filters.genres).toEqual(['Drama', 'Crime']);
    expect(res.filters.person).toBe('Vince Gilligan');
    expect(res.filters.personRole).toBe('writer');
    expect(res.filters.award).toBe('emmy');
  });

  it('falls back gracefully to Tier 1 on HTTP 500, malformed JSON, and timeout', async () => {
    // HTTP 500
    const res500 = await parseAiFilters(
      { query: 'korean thriller golden globe', locale: 'en', currentType: 'all' },
      {
        httpFetch: async () => jsonResponse({ error: 'boom' }, 500),
        geminiApiKey: 'test-key',
      },
    );
    expect(res500.source).toBe('deterministic');
    expect(res500.filters.country).toBe('South Korea');
    expect(res500.filters.award).toBe('golden_globe');

    clearAiFilterCache();

    // Malformed JSON
    const resMalformed = await parseAiFilters(
      { query: 'short sci-fi movies', locale: 'en', currentType: 'all' },
      {
        httpFetch: async () =>
          jsonResponse({
            candidates: [{ content: { parts: [{ text: '{not valid json' }] } }],
          }),
        geminiApiKey: 'test-key',
      },
    );
    expect(resMalformed.source).toBe('deterministic');
    expect(resMalformed.filters.genres).toEqual(['Sci-Fi']);
    expect(resMalformed.filters.maxRuntime).toBe(100);

    clearAiFilterCache();

    // Timeout / Abort
    const resTimeout = await parseAiFilters(
      { query: 'oscar winner drama', locale: 'en', currentType: 'all' },
      {
        httpFetch: async (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new Error('Aborted'));
            });
          }),
        geminiApiKey: 'test-key',
        aiTimeoutMs: 25,
      },
    );
    expect(resTimeout.source).toBe('deterministic');
    expect(resTimeout.filters.award).toBe('oscar_winner');
    expect(resTimeout.filters.genres).toEqual(['Drama']);
  });
});

describe('HTTP Integration via createCoreApp (/api/media/discover & /api/media/ai-parse-filters)', () => {
  beforeEach(() => {
    clearDiscoverCache();
    clearAiFilterCache();
  });

  it('serves GET /api/media/discover with new query params and POST /api/media/ai-parse-filters', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);

    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('generativelanguage.googleapis.com')) {
        return jsonResponse({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      mediaType: 'movie',
                      genres: ['Drama'],
                      excludeGenres: ['Horror'],
                      award: 'oscar_winner',
                      minRuntime: 110,
                      sort: 'awards',
                      residualQuery: '',
                    }),
                  },
                ],
              },
            },
          ],
        });
      }
      if (url.includes('/catalog/movie/')) {
        return jsonResponse({
          metas: [
            {
              id: 'tt1000010',
              name: 'Moonlight',
              year: 2016,
              imdbRating: '7.4',
              runtime: '111 min',
              genres: ['Drama'],
              director: ['Barry Jenkins'],
              awards: 'Won 3 Oscars. 229 wins & 296 nominations total',
            },
            {
              id: 'tt1000011',
              name: 'Short Horror',
              year: 2020,
              imdbRating: '7.0',
              runtime: '85 min',
              genres: ['Drama', 'Horror'],
              director: ['Barry Jenkins'],
              awards: 'Won 1 Oscar. 5 wins & 10 nominations total',
            },
          ],
        });
      }
      return jsonResponse({ metas: [] });
    };

    const app = createCoreApp({
      db,
      httpFetch: mockFetch,
      config: {
        jwtSecret: 'test-secret-library-ai-123456',
        corsOrigins: ['http://localhost:5173'],
        defaultCountry: 'BR',
        geminiApiKey: 'test-gemini-key',
        providerTimeoutMs: 2000,
        addEnrichTimeoutMs: 2000,
        enableSse: false,
      },
    });

    const reg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'tester@example.com',
        password: 'password123',
        displayName: 'Tester',
      }),
    });
    expect(reg.status).toBe(201);
    const { token } = (await reg.json()) as { token: string };

    // Valid discover with person, personRole, award, excludeGenres, minRuntime, sort=awards
    const discRes = await app.request(
      '/api/media/discover?type=movie&person=Barry+Jenkins&personRole=director&award=oscar_winner&excludeGenres=Horror&minRuntime=100&sort=awards',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(discRes.status).toBe(200);
    const discBody = (await discRes.json()) as {
      items: Array<{ title: string }>;
    };
    expect(discBody.items.map((i) => i.title)).toEqual(['Moonlight']);

    // Validation errors on invalid award / personRole
    const badAward = await app.request(
      '/api/media/discover?award=not_real',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(badAward.status).toBe(400);

    const badRole = await app.request(
      '/api/media/discover?personRole=producer',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(badRole.status).toBe(400);

    // POST /api/media/ai-parse-filters -> Tier 2 Gemini
    const aiRes = await app.request('/api/media/ai-parse-filters', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: 'oscar winning drama over 110 min no horror',
        locale: 'en',
        currentType: 'movie',
      }),
    });
    expect(aiRes.status).toBe(200);
    const aiBody = (await aiRes.json()) as {
      source: string;
      provider?: string;
      filters: {
        award?: string;
        excludeGenres: string[];
        minRuntime?: number;
        sort?: string;
      };
    };
    expect(aiBody.source).toBe('llm');
    expect(aiBody.provider).toBe('gemini');
    expect(aiBody.filters.award).toBe('oscar_winner');
    expect(aiBody.filters.excludeGenres).toEqual(['Horror']);
    expect(aiBody.filters.minRuntime).toBe(110);
    expect(aiBody.filters.sort).toBe('awards');

    // Invalid body -> 400
    const badAi = await app.request('/api/media/ai-parse-filters', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: '' }),
    });
    expect(badAi.status).toBe(400);
  });

  it('searches people profiles with photos and filters by multiple people simultaneously (AND)', async () => {
    clearDiscoverCache();
    clearPeopleProfileCache();

    const mockFetch: HttpFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('v3.sg.media-imdb.com/suggestion')) {
        return jsonResponse({
          d: [
            {
              id: 'nm1500155',
              l: 'Robert Pattinson',
              s: 'Actor, The Batman (2022)',
              rank: 25,
              i: { imageUrl: 'https://m.media-amazon.com/images/pattinson.jpg' },
            },
            {
              id: 'nm0001598',
              l: 'Robert Patrick',
              s: 'Actor, Terminator 2 (1991)',
              rank: 150,
            },
          ],
        });
      }
      if (url.includes('search=Christopher%20Nolan')) {
        return jsonResponse({
          metas: [
            { id: 'tt6723592', type: 'movie', name: 'Tenet', releaseInfo: '2020' },
            { id: 'tt0816692', type: 'movie', name: 'Interstellar', releaseInfo: '2014' },
          ],
        });
      }
      if (url.includes('search=Robert%20Pattinson')) {
        return jsonResponse({
          metas: [
            { id: 'tt6723592', type: 'movie', name: 'Tenet', releaseInfo: '2020' },
            { id: 'tt1877830', type: 'movie', name: 'The Batman', releaseInfo: '2022' },
          ],
        });
      }
      if (url.includes('/meta/movie/tt6723592.json')) {
        return jsonResponse({
          meta: {
            id: 'tt6723592',
            type: 'movie',
            name: 'Tenet',
            releaseInfo: '2020',
            director: ['Christopher Nolan'],
            cast: ['John David Washington', 'Robert Pattinson'],
            genres: ['Action', 'Sci-Fi'],
            imdbRating: '7.3',
            runtime: '150 min',
          },
        });
      }
      if (url.includes('/meta/movie/tt0816692.json')) {
        return jsonResponse({
          meta: {
            id: 'tt0816692',
            type: 'movie',
            name: 'Interstellar',
            releaseInfo: '2014',
            director: ['Christopher Nolan'],
            cast: ['Matthew McConaughey', 'Anne Hathaway'],
            genres: ['Sci-Fi', 'Drama'],
            imdbRating: '8.7',
          },
        });
      }
      if (url.includes('/meta/movie/tt1877830.json')) {
        return jsonResponse({
          meta: {
            id: 'tt1877830',
            type: 'movie',
            name: 'The Batman',
            releaseInfo: '2022',
            director: ['Matt Reeves'],
            cast: ['Robert Pattinson', 'Zoë Kravitz'],
            genres: ['Action', 'Crime'],
            imdbRating: '7.8',
          },
        });
      }
      return jsonResponse({ metas: [] });
    };

    const profiles = await searchPeopleProfiles({
      query: 'Robert P',
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(profiles).toHaveLength(2);
    expect(profiles[0]?.name).toBe('Robert Pattinson');
    expect(profiles[0]?.imageUrl).toBe(
      'https://m.media-amazon.com/images/pattinson.jpg',
    );

    const collab = await discoverMedia({
      type: 'movie',
      people: ['Christopher Nolan', 'Robert Pattinson'],
      sort: 'popular',
      page: 1,
      httpFetch: mockFetch,
      timeoutMs: 2000,
    });
    expect(collab.items.map((i) => i.title)).toEqual(['Tenet']);
  });
});
