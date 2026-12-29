import type {
  AiFilterChip,
  AiParsedFilters,
  MediaAwardFilter,
  MediaDiscoverSort,
  MediaPersonRole,
  MediaSearchType,
} from './types.js';

export const ALLOWED_DISCOVER_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Biography',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Sport',
  'Thriller',
  'War',
  'Western',
  'Reality-TV',
  'Talk-Show',
  'Game-Show',
] as const;

type GenreAlias = { pattern: RegExp; genres: string[] };

const GENRE_ALIASES: GenreAlias[] = [
  { pattern: /\b(?:comedia romantica|comédias? românticas?|rom-?com|romantic comedy)\b/gi, genres: ['Comedy', 'Romance'] },
  { pattern: /\b(?:ficcao cientifica|ficção científica|sci-?fi|sci fi|science fiction)\b/gi, genres: ['Sci-Fi'] },
  { pattern: /\b(?:acao|ação|action)\b/gi, genres: ['Action'] },
  { pattern: /\b(?:aventura|adventure)\b/gi, genres: ['Adventure'] },
  { pattern: /\b(?:animacao|animação|desenho|anime|animation)\b/gi, genres: ['Animation'] },
  { pattern: /\b(?:biografia|biografico|biográfico|biography|biographies|biopics?)\b/gi, genres: ['Biography'] },
  { pattern: /\b(?:comedia|comédia|comédias|comedy|comedies)\b/gi, genres: ['Comedy'] },
  { pattern: /\b(?:crime|policial|policiais)\b/gi, genres: ['Crime'] },
  { pattern: /\b(?:documentario|documentarios|documentário|documentários|documentary|documentaries|docs?)\b/gi, genres: ['Documentary'] },
  { pattern: /\b(?:drama|dramas|dramatico|dramático)\b/gi, genres: ['Drama'] },
  { pattern: /\b(?:familia|família|infantil|family)\b/gi, genres: ['Family'] },
  { pattern: /\b(?:fantasia|fantasy)\b/gi, genres: ['Fantasy'] },
  { pattern: /\b(?:historia|história|historico|histórico|history|historical)\b/gi, genres: ['History'] },
  { pattern: /\b(?:terror|horror)\b/gi, genres: ['Horror'] },
  { pattern: /\b(?:misterio|mistério|mystery)\b/gi, genres: ['Mystery'] },
  { pattern: /\b(?:romance|romantico|romântico|romântica)\b/gi, genres: ['Romance'] },
  { pattern: /\b(?:esporte|esportes|sport|sports)\b/gi, genres: ['Sport'] },
  { pattern: /\b(?:suspense|thriller|thrillers)\b/gi, genres: ['Thriller'] },
  { pattern: /\b(?:guerra|war)\b/gi, genres: ['War'] },
  { pattern: /\b(?:faroeste|western)\b/gi, genres: ['Western'] },
  { pattern: /\b(?:reality-?tv|reality show|reality)\b/gi, genres: ['Reality-TV'] },
  { pattern: /\b(?:talk-?show)\b/gi, genres: ['Talk-Show'] },
  { pattern: /\b(?:game-?show)\b/gi, genres: ['Game-Show'] },
];

const COUNTRY_ALIASES: Array<{ pattern: RegExp; country: string }> = [
  { pattern: /\b(?:brasil|brasileiros?|brasileiras?|brazil|brazilian)\b/gi, country: 'Brazil' },
  { pattern: /\b(?:coreia do sul|coréia do sul|coreia|coréia|coreanos?|coreanas?|south korea|korean|k-drama)\b/gi, country: 'South Korea' },
  { pattern: /\b(?:japao|japão|japoneses?|japonesas?|japonês|japan|japanese)\b/gi, country: 'Japan' },
  { pattern: /\b(?:franca|frança|franceses?|francesas?|francês|france|french)\b/gi, country: 'France' },
  { pattern: /\b(?:espanha|espanhois|espanhóis|espanholas?|espanhol|spain|spanish)\b/gi, country: 'Spain' },
  { pattern: /\b(?:reino unido|britanicos?|britânicos?|britanicas?|britânicas?|ingleses?|uk|united kingdom|british)\b/gi, country: 'United Kingdom' },
  { pattern: /\b(?:estados unidos|eua|americanos?|americanas?|usa|united states)\b/gi, country: 'United States' },
  { pattern: /\b(?:italia|itália|italianos?|italianas?|italy|italian)\b/gi, country: 'Italy' },
  { pattern: /(?<![\p{L}\p{N}])(?:alemanha|alemaes|alemães|alemãs?|alemão|germany|german)(?![\p{L}\p{N}])/giu, country: 'Germany' },
  { pattern: /(?<![\p{L}\p{N}])(?:argentina|argentinos?|argentinas?|argentine)(?![\p{L}\p{N}])/giu, country: 'Argentina' },
  { pattern: /(?<![\p{L}\p{N}])(?:mexico|méxico|mexicanos?|mexicanas?|mexican)(?![\p{L}\p{N}])/giu, country: 'Mexico' },
  { pattern: /(?<![\p{L}\p{N}])(?:india|índia|indianos?|indianas?|indian|bollywood)(?![\p{L}\p{N}])/giu, country: 'India' },
  { pattern: /\b(?:canada|canadá|canadenses?|canadian)\b/gi, country: 'Canada' },
  { pattern: /\b(?:australia|austrália|australianos?|australianas?|australian)\b/gi, country: 'Australia' },
];

const STOPWORDS = new Set([
  'a', 'o', 'os', 'as', 'um', 'uma', 'uns', 'umas',
  'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
  'com', 'sem', 'por', 'para', 'pra', 'entre', 'ate', 'até', 'que', 'e', 'ou',
  'the', 'a', 'an', 'of', 'in', 'on', 'with', 'without', 'by', 'for', 'from', 'to', 'and', 'or', 'that', 'about', 'sobre',
  'filme', 'filmes', 'longa', 'longas', 'movie', 'movies', 'film', 'films',
  'serie', 'series', 'série', 'séries', 'minisserie', 'minissérie', 'seriado', 'seriados', 'show', 'shows', 'tv',
  'quero', 'ver', 'assistir', 'me', 'mostre', 'buscar', 'find', 'watch', 'good', 'bons', 'boas', 'bom', 'boa',
]);

function stripMatched(text: string, regex: RegExp): string {
  return text.replace(regex, ' ');
}

function addUnique(list: string[], items: string[]): void {
  for (const item of items) {
    if (!list.includes(item)) list.push(item);
  }
}

function parseDurationMinutes(raw: string): number | undefined {
  const hm = raw.match(/(\d)\s*h(?:oras?|ours?)?\s*(\d{1,2})?(?:\s*(?:m|min|mins|minutos))?/i);
  if (hm?.[1]) {
    const hours = Number.parseInt(hm[1], 10);
    const mins = hm[2] ? Number.parseInt(hm[2], 10) : 0;
    const total = hours * 60 + mins;
    if (total >= 10 && total <= 600) return total;
  }
  const mOnly = raw.match(/(\d{2,3})\s*(?:min|mins|minutos|minutes|m)\b/i);
  if (mOnly?.[1]) {
    const mins = Number.parseInt(mOnly[1], 10);
    if (mins >= 10 && mins <= 600) return mins;
  }
  return undefined;
}

function cleanPersonName(raw: string): string {
  return raw
    .replace(/(?<![\p{L}\p{N}])(?:que|com|sem|anos?|nota|imdb|rating|ganhou|ganhador|ganhadores|vencedor|indicado|oscar|emmy|bafta|globo|golden|ate|até|acima|abaixo|under|over|between|from|with|without|in|and|or)(?![\p{L}\p{N}]).*$/iu, '')
    .replace(/[.,;!?]+$/g, '')
    .trim();
}

/**
 * Tier 1 deterministic bilingual (PT-BR + EN) natural-language filter parser.
 * Zero latency, zero dependencies, runs identically in browser, Node, and Cloudflare Workers.
 */
export function parseDeterministicFilters(rawQuery: string): AiParsedFilters {
  let working = rawQuery.trim();
  const genres: string[] = [];
  const excludeGenres: string[] = [];
  let mediaType: MediaSearchType | undefined;
  let person: string | undefined;
  let personRole: MediaPersonRole | undefined;
  let award: MediaAwardFilter | undefined;
  let yearFrom: number | undefined;
  let yearTo: number | undefined;
  let minRating: number | undefined;
  let minRuntime: number | undefined;
  let maxRuntime: number | undefined;
  let country: string | undefined;
  let sort: MediaDiscoverSort | undefined;

  if (!working) {
    return { genres: [], excludeGenres: [], residualQuery: '' };
  }

  // 1. Negated genres first ("sem terror", "no horror", "without comedy")
  const negationRegex =
    /(?<![\p{L}\p{N}])(?:sem|menos|exceto|tirando|nao quero|não quero|no|without|not|excluding|except)\s+([a-zA-ZÀ-ÿ\-\s,]+?)(?=\s+(?:com|de|do|da|anos?|d[eé]cada|nota|imdb|rating|ate|até|acima|abaixo|under|over|with|by|from|in|award|oscar|emmy|bafta|globo|golden|dirigid|directed|starring|estrelad|mais|most|\d)|$)/giu;
  working = working.replace(negationRegex, (full, chunk: string) => {
    let remainingChunk = chunk;
    let matchedAny = false;
    for (const alias of GENRE_ALIASES) {
      if (alias.pattern.test(remainingChunk)) {
        alias.pattern.lastIndex = 0;
        addUnique(excludeGenres, alias.genres);
        remainingChunk = remainingChunk.replace(alias.pattern, ' ');
        matchedAny = true;
      }
      alias.pattern.lastIndex = 0;
    }
    return matchedAny ? ` ${remainingChunk} ` : full;
  });

  // 2. Media type (avoid stripping "longas?" so "séries longas" maps to series + minRuntime)
  if (/(?<![\p{L}\p{N}])(?:filmes?|longas?-metragens?|movies?|films?)(?![\p{L}\p{N}])/iu.test(working)) {
    mediaType = 'movie';
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:filmes?|longas?-metragens?|movies?|films?)(?![\p{L}\p{N}])/giu);
  } else if (/(?<![\p{L}\p{N}])(?:s[eé]ries?|miniss[eé]ries?|seriados?|tv\s+shows?|series)(?![\p{L}\p{N}])/iu.test(working)) {
    mediaType = 'series';
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:s[eé]ries?|miniss[eé]ries?|seriados?|tv\s+shows?|series)(?![\p{L}\p{N}])/giu);
  }

  // 2b. Sort phrases that overlap with award/runtime keywords (must run before generic award/runtime stripping)
  if (/(?<![\p{L}\p{N}])(?:mais\s+premiad[oa]s?|most\s+awarded)(?![\p{L}\p{N}])/iu.test(working)) {
    sort = 'awards';
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:mais\s+premiad[oa]s?|most\s+awarded)(?![\p{L}\p{N}])/giu);
  } else if (/(?<![\p{L}\p{N}])(?:mais\s+curt[oa]s?|shortest)(?![\p{L}\p{N}])/iu.test(working)) {
    sort = 'runtime_asc';
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:mais\s+curt[oa]s?|shortest)(?![\p{L}\p{N}])/giu);
  } else if (/(?<![\p{L}\p{N}])(?:mais\s+long[oa]s?|longest)(?![\p{L}\p{N}])/iu.test(working)) {
    sort = 'runtime_desc';
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:mais\s+long[oa]s?|longest)(?![\p{L}\p{N}])/giu);
  }

  // 3. Awards (order matters: specific winners before general nominations)
  const awardRules: Array<{ pattern: RegExp; value: MediaAwardFilter }> = [
    {
      pattern: /\b(?:ganh(?:ou|aram|adores?|ador)|vencedor(?:es)?|premiad[oa]s?\s+com)\s+(?:o\s+|do\s+|de\s+|um\s+)?oscars?\b|\boscars?\s+winners?\b|\bwon\s+(?:an?\s+)?oscars?\b/gi,
      value: 'oscar_winner',
    },
    {
      pattern: /\b(?:indicad[oa]s?\s+(?:ao|para\s+o)\s+oscar|oscar\s+nomin(?:ee|ated)|oscars?|academy\s+awards?)\b/gi,
      value: 'oscar_nominated',
    },
    {
      pattern: /\b(?:(?:ganh(?:ou|adores?)|indicad[oa]s?\s+(?:ao|para\s+o)|vencedor(?:es)?)\s+)?(?:globo\s+de\s+ouro|golden\s+globes?)\b/gi,
      value: 'golden_globe',
    },
    {
      pattern: /\b(?:(?:ganh(?:ou|adores?)|indicad[oa]s?\s+(?:ao|para\s+o)|vencedor(?:es)?)\s+)?(?:primetime\s+)?emmys?\b/gi,
      value: 'emmy',
    },
    {
      pattern: /\b(?:(?:ganh(?:ou|adores?)|indicad[oa]s?\s+(?:ao|para\s+o)|vencedor(?:es)?)\s+)?baftas?\b/gi,
      value: 'bafta',
    },
    {
      pattern: /\b(?:muito\s+premiad[oa]s?|altamente\s+premiad[oa]s?|highly\s+awarded|20\+\s+wins)\b/gi,
      value: 'highly_awarded',
    },
    {
      pattern: /\b(?:premiad[oa]s?|com\s+pr[eê]mios?|award[\s-]?winning|awarded)\b/gi,
      value: 'any_award',
    },
  ];
  for (const rule of awardRules) {
    if (rule.pattern.test(working)) {
      rule.pattern.lastIndex = 0;
      if (!award) award = rule.value;
      working = stripMatched(working, rule.pattern);
    }
    rule.pattern.lastIndex = 0;
  }

  // 4. Years & Decades
  const rangeMatch = working.match(
    /\b(?:entre|de|from|between)?\s*(19\d{2}|20\d{2})\s*(?:e|a|at[eé]|to|and|[-–])\s*(19\d{2}|20\d{2})\b/i,
  );
  if (rangeMatch?.[1] && rangeMatch?.[2]) {
    yearFrom = Number.parseInt(rangeMatch[1], 10);
    yearTo = Number.parseInt(rangeMatch[2], 10);
    working = working.replace(rangeMatch[0], ' ');
  } else {
    const decadePt = working.match(/\b(?:anos|d[eé]cada\s+de)\s*(19\d0|20\d0|[5-9]0)s?\b/i);
    const decadeEn = working.match(/\b(19\d0|20\d0|[5-9]0)s\b/i);
    const decadeMatch = decadePt ?? decadeEn;
    if (decadeMatch?.[1]) {
      const rawDecade = Number.parseInt(decadeMatch[1], 10);
      const start = rawDecade < 100 ? (rawDecade >= 30 ? 1900 + rawDecade : 2000 + rawDecade) : rawDecade;
      yearFrom = start;
      yearTo = start + 9;
      working = working.replace(decadeMatch[0], ' ');
    } else {
      const afterMatch = working.match(/\b(?:depois\s+de|ap[oó]s|a\s+partir\s+de|desde|after|since)\s*(19\d{2}|20\d{2})\b/i);
      if (afterMatch?.[1]) {
        yearFrom = Number.parseInt(afterMatch[1], 10);
        working = working.replace(afterMatch[0], ' ');
      }
      const beforeMatch = working.match(/\b(?:antes\s+de|at[eé]|before|until)\s*(19\d{2}|20\d{2})\b/i);
      if (beforeMatch?.[1]) {
        yearTo = Number.parseInt(beforeMatch[1], 10);
        working = working.replace(beforeMatch[0], ' ');
      }
    }
  }

  if (/\b(?:cl[aá]ssicos?|classics?)\b/i.test(working)) {
    yearTo = yearTo ?? 1999;
    working = stripMatched(working, /\b(?:cl[aá]ssicos?|classics?)\b/gi);
  }
  if (/\b(?:recentes?|lan[cç]amentos?|recent|latest)\b/i.test(working)) {
    const currentYear = new Date().getFullYear();
    yearFrom = yearFrom ?? currentYear - 3;
    working = stripMatched(working, /\b(?:recentes?|lan[cç]amentos?|recent|latest)\b/gi);
  }

  // 5. Runtime (min / max) — run before bare \d+ rating shorthands so "2+ hours" isn't misread as rating
  const maxRtMatch = working.match(
    /(?<![\p{L}\p{N}])(?:at[eé]|menos\s+de|no\s+m[aá]ximo|under|below|max|<=)\s*((?:\d\s*h(?:oras?|ours?)?\s*\d{0,2}\s*(?:m|min|mins|minutos)?)|(?:\d{2,3}\s*(?:min|mins|minutos|minutes|m)(?![\p{L}\p{N}])))/iu,
  );
  if (maxRtMatch?.[1]) {
    const mins = parseDurationMinutes(maxRtMatch[1]);
    if (mins) {
      maxRuntime = mins;
      working = working.replace(maxRtMatch[0], ' ');
    }
  }
  const minRtMatch = working.match(
    /(?<![\p{L}\p{N}])(?:(?:mais\s+de|acima\s+de|m[ií]nimo\s+de?|over|above|min|>=)\s*((?:\d\s*h(?:oras?|ours?)?\s*\d{0,2}\s*(?:m|min|mins|minutos)?)|(?:\d{2,3}\s*(?:min|mins|minutos|minutes|m)(?![\p{L}\p{N}])))|(\d\s*\+\s*(?:h(?:oras?|ours?)?|min|mins|minutos|minutes)))/iu,
  );
  if (minRtMatch?.[1] || minRtMatch?.[2]) {
    const rawDuration = (minRtMatch[1] ?? minRtMatch[2] ?? '').replace('+', '');
    const mins = parseDurationMinutes(rawDuration);
    if (mins) {
      minRuntime = mins;
      working = working.replace(minRtMatch[0], ' ');
    }
  }
  if (/(?<![\p{L}\p{N}])(?:curtos?|curtas?|short)(?![\p{L}\p{N}])/iu.test(working)) {
    maxRuntime = maxRuntime ?? 100;
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:curtos?|curtas?|short)(?![\p{L}\p{N}])/giu);
  } else if (/(?<![\p{L}\p{N}])(?:longos?|longas?|[eé]picos?|epic)(?![\p{L}\p{N}])/iu.test(working)) {
    minRuntime = minRuntime ?? 140;
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:longos?|longas?|[eé]picos?|epic)(?![\p{L}\p{N}])/giu);
  }

  // 6. Ratings
  const ratingMatch =
    working.match(/(?<![\p{L}\p{N}])(?:nota|imdb|rating|avalia[cç][aã]o)?\s*(?:acima\s+de|>=|m[ií]nima|min|at\s+least|over)?\s*(\d(?:[.,]\d)?)\s*\+(?!\s*(?:h|horas?|hours?|min|mins|minutos|minutes|wins?|pr[eê]mios?))/iu) ??
    working.match(/(?<![\p{L}\p{N}])(?:nota|imdb|rating|avalia[cç][aã]o)\s*(?:acima\s+de|>=|m[ií]nima|de|at\s+least|over)?\s*(\d(?:[.,]\d)?)(?![\p{L}\p{N}])/iu);
  if (ratingMatch?.[1]) {
    const val = Number.parseFloat(ratingMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val >= 1 && val <= 10) {
      minRating = val;
      working = working.replace(ratingMatch[0], ' ');
    }
  }
  if (/(?<![\p{L}\p{N}])(?:bem\s+avaliados?|aclamados?|top\s+rated|highest\s+rated|best\s+rated)(?![\p{L}\p{N}])/iu.test(working)) {
    minRating = minRating ?? 7.5;
    sort = sort ?? 'rating';
    working = stripMatched(working, /(?<![\p{L}\p{N}])(?:bem\s+avaliados?|aclamados?|top\s+rated|highest\s+rated|best\s+rated)(?![\p{L}\p{N}])/giu);
  }

  // 7. Country
  for (const alias of COUNTRY_ALIASES) {
    if (alias.pattern.test(working)) {
      alias.pattern.lastIndex = 0;
      country = alias.country;
      working = stripMatched(working, alias.pattern);
      break;
    }
    alias.pattern.lastIndex = 0;
  }

  // 8. Positive genres
  for (const alias of GENRE_ALIASES) {
    if (alias.pattern.test(working)) {
      alias.pattern.lastIndex = 0;
      const toAdd = alias.genres.filter((g) => !excludeGenres.includes(g));
      addUnique(genres, toAdd);
      working = stripMatched(working, alias.pattern);
    }
    alias.pattern.lastIndex = 0;
  }

  // 9. Sort hints
  if (/\b(?:mais\s+premiados?|most\s+awarded)\b/i.test(working)) {
    sort = 'awards';
    working = stripMatched(working, /\b(?:mais\s+premiados?|most\s+awarded)\b/gi);
  } else if (/\b(?:mais\s+curtos?|shortest)\b/i.test(working)) {
    sort = 'runtime_asc';
    working = stripMatched(working, /\b(?:mais\s+curtos?|shortest)\b/gi);
  } else if (/\b(?:mais\s+longos?|longest)\b/i.test(working)) {
    sort = 'runtime_desc';
    working = stripMatched(working, /\b(?:mais\s+longos?|longest)\b/gi);
  } else if (/\b(?:mais\s+novos?|mais\s+recentes?|newest)\b/i.test(working)) {
    sort = 'newest';
    working = stripMatched(working, /\b(?:mais\s+novos?|mais\s+recentes?|newest)\b/gi);
  } else if (/\b(?:mais\s+antigos?|oldest)\b/i.test(working)) {
    sort = 'oldest';
    working = stripMatched(working, /\b(?:mais\s+antigos?|oldest)\b/gi);
  } else if (/\b(?:melhores|melhor\s+avaliados?|best\s+rated)\b/i.test(working)) {
    sort = 'rating';
    working = stripMatched(working, /\b(?:melhores|melhor\s+avaliados?|best\s+rated)\b/gi);
  }

  // 10. People & Role extraction (run after stripping genres/awards/countries so proper names stand out)
  const personRules: Array<{ pattern: RegExp; role: MediaPersonRole }> = [
    {
      pattern: /\b(?:dirigid[oa]s?\s+por|dire[cç][aã]o\s+de|do\s+diretor|da\s+diretora|directed\s+by|director)\s+([a-zA-ZÀ-ÿ'.-]+(?:\s+[a-zA-ZÀ-ÿ'.-]+){0,2})/i,
      role: 'director',
    },
    {
      pattern: /\b(?:estrelad[oa]s?\s+por|com\s+o\s+ator|com\s+a\s+atriz|starring|featuring|with\s+actor|actor|actress)\s+([a-zA-ZÀ-ÿ'.-]+(?:\s+[a-zA-ZÀ-ÿ'.-]+){0,2})/i,
      role: 'cast',
    },
    {
      pattern: /\b(?:escrit[oa]s?\s+por|roteiro\s+de|criad[oa]s?\s+por|written\s+by|created\s+by|writer)\s+([a-zA-ZÀ-ÿ'.-]+(?:\s+[a-zA-ZÀ-ÿ'.-]+){0,2})/i,
      role: 'writer',
    },
    {
      pattern: /\b(?:do|da|de|by|with|com)\s+([A-ZÀ-Ý][a-zà-ÿ'.-]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ'.-]+){0,2})/,
      role: 'any',
    },
  ];

  for (const rule of personRules) {
    const match = working.match(rule.pattern);
    if (match?.[1]) {
      const candidate = cleanPersonName(match[1]);
      if (candidate.length >= 3 && !STOPWORDS.has(candidate.toLowerCase())) {
        person = candidate;
        personRole = rule.role;
        working = working.replace(match[0], ' ');
        break;
      }
    }
  }

  // 11. Compute clean residualQuery
  const residualTokens = working
    .replace(/[,;!?()]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOPWORDS.has(t.toLowerCase()));

  const residualQuery = residualTokens.join(' ').trim();

  return {
    mediaType,
    genres,
    excludeGenres,
    person,
    personRole: person ? (personRole ?? 'any') : undefined,
    award,
    yearFrom,
    yearTo,
    minRating,
    minRuntime,
    maxRuntime,
    country,
    sort,
    residualQuery,
  };
}

export function hasStructuredFilterIntent(parsed: AiParsedFilters): boolean {
  return Boolean(
    parsed.mediaType ||
      parsed.genres.length > 0 ||
      parsed.excludeGenres.length > 0 ||
      parsed.person ||
      parsed.award ||
      parsed.yearFrom !== undefined ||
      parsed.yearTo !== undefined ||
      parsed.minRating !== undefined ||
      parsed.minRuntime !== undefined ||
      parsed.maxRuntime !== undefined ||
      parsed.country ||
      parsed.sort,
  );
}

const AWARD_LABELS: Record<MediaAwardFilter, { en: string; pt: string }> = {
  any_award: { en: 'Award Winner', pt: 'Premiado' },
  oscar_winner: { en: 'Oscar Winner', pt: 'Vencedor do Oscar' },
  oscar_nominated: { en: 'Oscar Nominee', pt: 'Indicado ao Oscar' },
  golden_globe: { en: 'Golden Globe', pt: 'Globo de Ouro' },
  emmy: { en: 'Emmy', pt: 'Emmy' },
  bafta: { en: 'BAFTA', pt: 'BAFTA' },
  highly_awarded: { en: '20+ Wins', pt: '20+ Prêmios' },
};

const ROLE_LABELS: Record<MediaPersonRole, { en: string; pt: string }> = {
  any: { en: 'Person', pt: 'Pessoa' },
  director: { en: 'Director', pt: 'Direção' },
  cast: { en: 'Cast', pt: 'Elenco' },
  writer: { en: 'Writer', pt: 'Roteiro' },
};

export function buildAiFilterChips(
  filters: AiParsedFilters,
  locale: 'pt-BR' | 'en' = 'pt-BR',
): AiFilterChip[] {
  const isPt = locale === 'pt-BR';
  const chips: AiFilterChip[] = [];

  if (filters.mediaType && filters.mediaType !== 'all') {
    chips.push({
      id: `type:${filters.mediaType}`,
      field: 'mediaType',
      label:
        filters.mediaType === 'movie'
          ? isPt ? 'Filmes' : 'Movies'
          : isPt ? 'Séries' : 'Series',
      value: filters.mediaType,
    });
  }
  if (filters.person) {
    const roleLabel = ROLE_LABELS[filters.personRole ?? 'any'][isPt ? 'pt' : 'en'];
    chips.push({
      id: `person:${filters.person}`,
      field: 'person',
      label: `${roleLabel}: ${filters.person}`,
      value: filters.person,
    });
  }
  if (filters.award) {
    chips.push({
      id: `award:${filters.award}`,
      field: 'award',
      label: AWARD_LABELS[filters.award][isPt ? 'pt' : 'en'],
      value: filters.award,
    });
  }
  for (const genre of filters.genres) {
    chips.push({
      id: `genre:${genre}`,
      field: 'genres',
      label: genre,
      value: genre,
    });
  }
  for (const genre of filters.excludeGenres) {
    chips.push({
      id: `excludeGenre:${genre}`,
      field: 'excludeGenres',
      label: `${isPt ? 'Sem' : 'No'} ${genre}`,
      value: genre,
    });
  }
  if (filters.yearFrom !== undefined || filters.yearTo !== undefined) {
    chips.push({
      id: 'year',
      field: 'year',
      label: `${filters.yearFrom ?? '…'}–${filters.yearTo ?? '…'}`,
      value: `${filters.yearFrom ?? ''}-${filters.yearTo ?? ''}`,
    });
  }
  if (filters.minRating !== undefined) {
    chips.push({
      id: 'minRating',
      field: 'minRating',
      label: `IMDb ${filters.minRating.toFixed(1)}+`,
      value: String(filters.minRating),
    });
  }
  if (filters.minRuntime !== undefined || filters.maxRuntime !== undefined) {
    const label =
      filters.minRuntime !== undefined && filters.maxRuntime !== undefined
        ? `${filters.minRuntime}–${filters.maxRuntime}m`
        : filters.maxRuntime !== undefined
          ? `≤ ${filters.maxRuntime}m`
          : `≥ ${filters.minRuntime}m`;
    chips.push({
      id: 'runtime',
      field: 'runtime',
      label,
      value: `${filters.minRuntime ?? ''}-${filters.maxRuntime ?? ''}`,
    });
  }
  if (filters.country) {
    chips.push({
      id: `country:${filters.country}`,
      field: 'country',
      label: filters.country,
      value: filters.country,
    });
  }
  if (filters.sort) {
    chips.push({
      id: `sort:${filters.sort}`,
      field: 'sort',
      label: `${isPt ? 'Ordenar' : 'Sort'}: ${filters.sort}`,
      value: filters.sort,
    });
  }
  return chips;
}
