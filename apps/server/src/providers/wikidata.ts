import type { MediaSearchResult, MediaType } from '@watchbook/shared';
import { fetchJsonWithTimeout, type HttpFetch } from './http.js';
import { buildYoutubeSearchTrailerUrl } from './search.js';

const WIKIDATA_API_URL = 'https://www.wikidata.org/w/api.php';
const WIKIDATA_USER_AGENT = 'Watchbook/1.0 (+https://watchbook.app)';

const WIKIDATA_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_WIKIDATA_CACHE_ENTRIES = 150;
const MAX_CIRRUS_PAGES = 3; // 3 * 50 = 150 titles max per person
const CIRRUS_PAGE_SIZE = 50;
const ENTITY_BATCH_SIZE = 50;

// P31 (instance of) allowlist & denylist to prevent TV episodes, video games, plays, etc.
const SERIES_INSTANCE_QIDS = new Set([
  'Q5398426', // television series
  'Q1259759', // miniseries
  'Q581714', // animated series
  'Q15416', // television program
  'Q63952888', // anime television series
  'Q526877', // web series
  'Q117467246', // animated television series
]);

const MOVIE_INSTANCE_QIDS = new Set([
  'Q11424', // film
  'Q24869', // feature film
  'Q506240', // television film
  'Q202866', // animated film
  'Q93204', // documentary film
  'Q229390', // 3D film
  'Q24862', // short film
  'Q29168811', // animated feature film
  'Q24865', // silent film
]);

const EXCLUDED_INSTANCE_QIDS = new Set([
  'Q21191270', // television series episode
  'Q1983062', // episode
  'Q7889', // video game
  'Q193977', // music video
  'Q25379', // play
  'Q482994', // album
  'Q7725634', // literary work
  'Q134556', // single
  'Q208569', // studio album
  'Q196600', // media franchise
  'Q24856', // film series
]);

const FILM_OCCUPATION_QIDS = new Set([
  'Q33999', // actor
  'Q10800557', // film actor
  'Q10798782', // television actor
  'Q2405480', // voice actor
  'Q2526255', // film director
  'Q3455803', // director
  'Q28389', // screenwriter
  'Q3282637', // film producer
  'Q578109', // television producer
  'Q2059704', // television director
  'Q18814623', // showrunner
]);

export interface WikidataFilmographyEntry {
  item: MediaSearchResult;
  popularityRank: number; // 0 = most popular (from CirrusSearch incoming_links_desc)
}

interface WikidataCacheEntry {
  expiresAt: number;
  personName: string;
  entries: WikidataFilmographyEntry[];
}

interface WbSearchEntitiesResponse {
  search?: Array<{
    id?: string;
    label?: string;
    description?: string;
  }>;
}

interface WbClaimDatavalue {
  value?:
    | string
    | {
        id?: string;
        time?: string;
      };
}

interface WbClaim {
  rank?: string;
  mainsnak?: {
    datavalue?: WbClaimDatavalue;
  };
}

interface WbEntity {
  id?: string;
  labels?: Record<string, { value?: string }>;
  claims?: Record<string, WbClaim[]>;
  sitelinks?: Record<string, unknown>;
}

interface WbGetEntitiesResponse {
  entities?: Record<string, WbEntity>;
}

interface CirrusSearchResponse {
  query?: {
    search?: Array<{
      title?: string;
    }>;
  };
  continue?: {
    sroffset?: number;
  };
}

const wikidataPersonCache = new Map<string, WikidataCacheEntry>();

export function clearWikidataPersonCache(): void {
  wikidataPersonCache.clear();
}

function normalizePersonKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function extractEntityQids(claims: WbClaim[] | undefined): string[] {
  if (!Array.isArray(claims)) return [];
  const out: string[] = [];
  for (const claim of claims) {
    if (claim.rank === 'deprecated') continue;
    const val = claim.mainsnak?.datavalue?.value;
    if (val && typeof val === 'object' && typeof val.id === 'string') {
      out.push(val.id);
    }
  }
  return out;
}

function extractFirstStringClaim(claims: WbClaim[] | undefined): string | undefined {
  if (!Array.isArray(claims)) return undefined;
  // Skip deprecated claims and prefer preferred-rank claim first
  const sorted = claims
    .filter((c) => c.rank !== 'deprecated')
    .sort((a, b) => {
      const aPref = a.rank === 'preferred' ? 1 : 0;
      const bPref = b.rank === 'preferred' ? 1 : 0;
      return bPref - aPref;
    });
  for (const claim of sorted) {
    const val = claim.mainsnak?.datavalue?.value;
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function extractEarliestYear(entity: WbEntity): number | undefined {
  const candidates: Array<{ year: number; preferred: boolean }> = [];
  for (const prop of ['P577', 'P580']) {
    const claims = entity.claims?.[prop];
    if (!Array.isArray(claims)) continue;
    for (const claim of claims) {
      if (claim.rank === 'deprecated') continue;
      const val = claim.mainsnak?.datavalue?.value;
      if (val && typeof val === 'object' && typeof val.time === 'string') {
        const match = /^[+-]?(\d{4})/.exec(val.time);
        if (match) {
          const year = Number.parseInt(match[1]!, 10);
          if (year >= 1880 && year <= 2100) {
            candidates.push({
              year,
              preferred: claim.rank === 'preferred',
            });
          }
        }
      }
    }
  }
  if (candidates.length === 0) return undefined;
  const preferred = candidates.filter((c) => c.preferred);
  const pool = preferred.length > 0 ? preferred : candidates;
  return Math.min(...pool.map((c) => c.year));
}

function wikidataHeaders(): Record<string, string> {
  return {
    Accept: 'application/json',
    'User-Agent': WIKIDATA_USER_AGENT,
    'Api-User-Agent': WIKIDATA_USER_AGENT,
  };
}

async function resolvePersonEntity(params: {
  person: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<{ qid: string; canonicalName: string } | null> {
  const searchUrl = `${WIKIDATA_API_URL}?action=wbsearchentities&search=${encodeURIComponent(
    params.person,
  )}&language=en&type=item&limit=5&format=json`;

  const searchData = await fetchJsonWithTimeout<WbSearchEntitiesResponse>(
    params.httpFetch,
    searchUrl,
    { headers: wikidataHeaders() },
    params.timeoutMs,
  );
  const candidates = (searchData?.search ?? [])
    .map((c) => c.id?.trim())
    .filter((id): id is string => Boolean(id && /^Q\d+$/.test(id)));

  if (candidates.length === 0) return null;

  // Verify which candidate is a human (P31=Q5) in film/TV (P345=nm* or film occupation P106)
  const entitiesUrl = `${WIKIDATA_API_URL}?action=wbgetentities&ids=${candidates.join(
    '|',
  )}&props=labels|claims|sitelinks&languages=en|mul&format=json`;

  const entitiesData = await fetchJsonWithTimeout<WbGetEntitiesResponse>(
    params.httpFetch,
    entitiesUrl,
    { headers: wikidataHeaders() },
    params.timeoutMs,
  );
  const entities = entitiesData?.entities ?? {};
  const wantedTokens = normalizePersonKey(params.person)
    .split(' ')
    .filter(Boolean);

  let best: { qid: string; canonicalName: string; score: number } | null = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const qid = candidates[i]!;
    const ent = entities[qid];
    if (!ent) continue;

    const instances = extractEntityQids(ent.claims?.P31);
    const isHuman = instances.includes('Q5');
    if (!isHuman) continue;

    const imdbId = extractFirstStringClaim(ent.claims?.P345);
    const hasImdbPersonId = Boolean(imdbId && imdbId.startsWith('nm'));
    const occupations = extractEntityQids(ent.claims?.P106);
    const hasFilmOccupation = occupations.some((occ) =>
      FILM_OCCUPATION_QIDS.has(occ),
    );
    const sitelinksCount = ent.sitelinks ? Object.keys(ent.sitelinks).length : 0;
    const label =
      ent.labels?.en?.value?.trim() ||
      ent.labels?.mul?.value?.trim() ||
      params.person;
    const foldedLabel = normalizePersonKey(label);
    const exactNameMatch =
      wantedTokens.length > 0 &&
      wantedTokens.every((tok) => foldedLabel.includes(tok));

    const score =
      (hasImdbPersonId ? 1000 : 0) +
      (hasFilmOccupation ? 400 : 0) +
      (exactNameMatch ? 200 : 0) +
      Math.min(200, sitelinksCount) -
      i * 15;

    if (!best || score > best.score) {
      best = { qid, canonicalName: label, score };
    }
  }

  return best ? { qid: best.qid, canonicalName: best.canonicalName } : null;
}

export async function fetchWikidataPersonFilmography(params: {
  person: string;
  mediaTypes: MediaType[];
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<WikidataFilmographyEntry[]> {
  const normKey = normalizePersonKey(params.person);
  if (!normKey) return [];

  const now = Date.now();
  let cached = wikidataPersonCache.get(normKey);
  if (cached && cached.expiresAt > now) {
    // Refresh LRU order
    wikidataPersonCache.delete(normKey);
    wikidataPersonCache.set(normKey, cached);
    const allowed = new Set(params.mediaTypes);
    return cached.entries.filter((e) => allowed.has(e.item.mediaType));
  }
  if (cached) {
    wikidataPersonCache.delete(normKey);
    cached = undefined;
  }

  const deadline = now + Math.max(4500, Math.min(params.timeoutMs * 2, 12000));
  const remainingTimeout = () => Math.max(1500, Math.min(params.timeoutMs, deadline - Date.now()));

  try {
    const resolved = await resolvePersonEntity({
      person: params.person,
      httpFetch: params.httpFetch,
      timeoutMs: remainingTimeout(),
    });
    if (!resolved) return [];

    const { qid, canonicalName } = resolved;
    const srsearch = `haswbstatement:P161=${qid}|P57=${qid}|P58=${qid}|P170=${qid}`;

    // Paginate CirrusSearch up to MAX_CIRRUS_PAGES (150 items), pre-sorted by incoming_links_desc
    const orderedQids: string[] = [];
    const seenQids = new Set<string>();
    let offset = 0;

    for (let page = 0; page < MAX_CIRRUS_PAGES; page += 1) {
      if (Date.now() >= deadline - 1000) break;
      const searchUrl = `${WIKIDATA_API_URL}?action=query&list=search&srsearch=${encodeURIComponent(
        srsearch,
      )}&srlimit=${CIRRUS_PAGE_SIZE}&sroffset=${offset}&srnamespace=0&srsort=incoming_links_desc&format=json`;

      let pageData: CirrusSearchResponse;
      try {
        pageData = await fetchJsonWithTimeout<CirrusSearchResponse>(
          params.httpFetch,
          searchUrl,
          { headers: wikidataHeaders() },
          remainingTimeout(),
        );
      } catch {
        // Preserve already-fetched pages on partial failure / 429
        break;
      }
      const hits = pageData?.query?.search ?? [];
      for (const hit of hits) {
        const hitQid = hit.title?.trim();
        if (hitQid && /^Q\d+$/.test(hitQid) && !seenQids.has(hitQid)) {
          seenQids.add(hitQid);
          orderedQids.push(hitQid);
        }
      }
      const nextOffset = pageData?.continue?.sroffset;
      if (typeof nextOffset !== 'number' || hits.length < CIRRUS_PAGE_SIZE) {
        break;
      }
      offset = nextOffset;
    }

    if (orderedQids.length === 0) return [];

    // Fetch entity details sequentially in batches of 50 to avoid Wikimedia 429 rate-limits
    const entitiesMap = new Map<string, WbEntity>();
    for (let i = 0; i < orderedQids.length; i += ENTITY_BATCH_SIZE) {
      if (Date.now() >= deadline - 500) break;
      const batch = orderedQids.slice(i, i + ENTITY_BATCH_SIZE);
      const entUrl = `${WIKIDATA_API_URL}?action=wbgetentities&ids=${batch.join(
        '|',
      )}&props=labels|claims&languages=en|mul&format=json`;

      try {
        const entData = await fetchJsonWithTimeout<WbGetEntitiesResponse>(
          params.httpFetch,
          entUrl,
          { headers: wikidataHeaders() },
          remainingTimeout(),
        );
        for (const [id, ent] of Object.entries(entData?.entities ?? {})) {
          entitiesMap.set(id, ent);
        }
      } catch {
        // Keep whatever batches succeeded so far
        break;
      }
    }

    const entries: WikidataFilmographyEntry[] = [];
    const seenImdb = new Set<string>();

    for (let rank = 0; rank < orderedQids.length; rank += 1) {
      const workQid = orderedQids[rank]!;
      const ent = entitiesMap.get(workQid);
      if (!ent) continue;

      const imdbId = extractFirstStringClaim(ent.claims?.P345);
      if (!imdbId || !/^tt\d+$/.test(imdbId)) continue;
      if (seenImdb.has(imdbId)) continue;

      const instances = extractEntityQids(ent.claims?.P31);
      const isSeries = instances.some((id) => SERIES_INSTANCE_QIDS.has(id));
      const isMovie = instances.some((id) => MOVIE_INSTANCE_QIDS.has(id));
      const isExcluded = instances.some((id) => EXCLUDED_INSTANCE_QIDS.has(id));

      if (isExcluded || (!isSeries && !isMovie)) continue;

      const title =
        ent.labels?.en?.value?.trim() || ent.labels?.mul?.value?.trim();
      if (!title) continue;

      const mediaType: MediaType = isSeries && !isMovie ? 'series' : 'movie';
      const year = extractEarliestYear(ent);

      const isCast = extractEntityQids(ent.claims?.P161).includes(qid);
      const isDirector = extractEntityQids(ent.claims?.P57).includes(qid);
      const isWriter =
        extractEntityQids(ent.claims?.P58).includes(qid) ||
        extractEntityQids(ent.claims?.P170).includes(qid);

      if (!isCast && !isDirector && !isWriter) continue;

      seenImdb.add(imdbId);
      const posterUrl = `https://images.metahub.space/poster/medium/${imdbId}/img`;

      entries.push({
        popularityRank: rank,
        item: {
          mediaType,
          title,
          ...(year !== undefined ? { year } : {}),
          posterUrl,
          trailerUrl: buildYoutubeSearchTrailerUrl(title, year),
          ...(isDirector ? { director: [canonicalName] } : {}),
          ...(isCast ? { cast: [canonicalName] } : {}),
          ...(isWriter ? { writer: [canonicalName] } : {}),
          externalIds: { imdbId },
          source: 'wikidata',
        },
      });
    }

    if (entries.length > 0) {
      if (wikidataPersonCache.size >= MAX_WIKIDATA_CACHE_ENTRIES) {
        const oldestKey = wikidataPersonCache.keys().next().value;
        if (oldestKey) wikidataPersonCache.delete(oldestKey);
      }
      wikidataPersonCache.set(normKey, {
        expiresAt: Date.now() + WIKIDATA_CACHE_TTL_MS,
        personName: canonicalName,
        entries,
      });
    }

    const allowed = new Set(params.mediaTypes);
    return entries.filter((e) => allowed.has(e.item.mediaType));
  } catch {
    return [];
  }
}
