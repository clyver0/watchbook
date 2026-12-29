import type {
  ExternalIds,
  MediaType,
  MonetizationType,
  WatchProvider,
} from '@watchbook/shared';
import {
  fetchJsonWithTimeout,
  UpstreamHttpError,
  type HttpFetch,
} from './http.js';

const JUSTWATCH_GQL_URL = 'https://apis.justwatch.com/graphql';

const JUSTWATCH_QUERY = `
query GetSearchTitles(
  $searchTitlesFilter: TitleFilter!
  $country: Country!
  $language: Language!
  $first: Int!
) {
  popularTitles(
    country: $country
    filter: $searchTitlesFilter
    first: $first
  ) {
    edges {
      node {
        id
        objectType
        content(country: $country, language: $language) {
          title
          externalIds {
            imdbId
          }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          standardWebURL
          package {
            clearName
            shortName
            icon
          }
        }
      }
    }
  }
}
`;

interface JustWatchResponse {
  data?: {
    popularTitles?: {
      edges?: Array<{
        node?: {
          id?: string;
          objectType?: string;
          content?: {
            title?: string;
            externalIds?: {
              imdbId?: string | null;
            } | null;
          } | null;
          offers?: Array<{
            monetizationType?: string;
            standardWebURL?: string;
            package?: {
              clearName?: string;
              shortName?: string;
              icon?: string;
            } | null;
          }> | null;
        } | null;
      }> | null;
    } | null;
  };
}

interface WatchHubResponse {
  streams?: Array<{
    name?: string;
    title?: string;
    externalUrl?: string;
    url?: string;
  }>;
}

interface TmdbFindResponse {
  movie_results?: Array<{ id?: number }>;
  tv_results?: Array<{ id?: number }>;
}

interface TmdbProviderItem {
  provider_name?: string;
  logo_path?: string;
}

interface TmdbProvidersResponse {
  results?: Record<
    string,
    {
      link?: string;
      flatrate?: TmdbProviderItem[];
      free?: TmdbProviderItem[];
      ads?: TmdbProviderItem[];
      rent?: TmdbProviderItem[];
      buy?: TmdbProviderItem[];
    }
  >;
}

const VALID_MONETIZATION = new Set<MonetizationType>([
  'flatrate',
  'free',
  'ads',
  'rent',
  'buy',
]);

function normalizeMonetization(raw?: string): MonetizationType | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase() as MonetizationType;
  return VALID_MONETIZATION.has(lower) ? lower : null;
}

function normalizeJustWatchIcon(icon?: string): string | undefined {
  if (!icon) return undefined;
  const formatted = icon.replace('{profile}', 's100').replace('{format}', 'png');
  if (formatted.startsWith('http://') || formatted.startsWith('https://')) {
    return formatted;
  }
  if (formatted.startsWith('/')) {
    return `https://images.justwatch.com${formatted}`;
  }
  return undefined;
}

export function dedupeProviders(providers: WatchProvider[]): WatchProvider[] {
  const seen = new Set<string>();
  const out: WatchProvider[] = [];
  for (const provider of providers) {
    const key = `${provider.shortName.toLowerCase()}::${provider.monetizationType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(provider);
  }
  return out;
}

export function buildFallbackSearchUrl(title: string, country: string): string {
  return `https://www.justwatch.com/${country.toLowerCase()}/search?q=${encodeURIComponent(title)}`;
}

async function fetchFromJustWatch(params: {
  title: string;
  imdbId: string;
  country: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<{ matched: boolean; providers: WatchProvider[] }> {
  const body = JSON.stringify({
    operationName: 'GetSearchTitles',
    query: JUSTWATCH_QUERY,
    variables: {
      searchTitlesFilter: { searchQuery: params.title },
      country: params.country.toUpperCase(),
      language: 'en',
      first: 10,
    },
  });

  const res = await fetchJsonWithTimeout<JustWatchResponse>(
    params.httpFetch,
    JUSTWATCH_GQL_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body,
    },
    params.timeoutMs,
  );

  const edges = res?.data?.popularTitles?.edges ?? [];
  const matchedEdge = edges.find(
    (edge) => edge?.node?.content?.externalIds?.imdbId === params.imdbId,
  );

  if (!matchedEdge?.node) {
    return { matched: false, providers: [] };
  }

  const offers = Array.isArray(matchedEdge.node.offers)
    ? matchedEdge.node.offers
    : [];
  const mapped: WatchProvider[] = [];

  for (const offer of offers) {
    const monetizationType = normalizeMonetization(offer.monetizationType);
    const providerName = offer.package?.clearName?.trim();
    const shortName = offer.package?.shortName?.trim();
    if (!monetizationType || !providerName || !shortName) continue;

    const logoUrl = normalizeJustWatchIcon(offer.package?.icon);
    mapped.push({
      providerName,
      shortName,
      monetizationType,
      ...(logoUrl ? { logoUrl } : {}),
      ...(offer.standardWebURL ? { link: offer.standardWebURL } : {}),
      country: params.country.toUpperCase(),
    });
  }

  return { matched: true, providers: dedupeProviders(mapped) };
}

async function fetchFromWatchHub(params: {
  mediaType: MediaType;
  imdbId: string;
  country: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<WatchProvider[]> {
  const url = `https://watchhub.strem.io/stream/${params.mediaType}/${encodeURIComponent(params.imdbId)}.json`;
  const data = await fetchJsonWithTimeout<WatchHubResponse>(
    params.httpFetch,
    url,
    {},
    params.timeoutMs,
  );

  const streams = Array.isArray(data?.streams) ? data.streams : [];
  const mapped: WatchProvider[] = [];

  for (const stream of streams) {
    const rawName = (stream.name ?? '').trim();
    const rawTitle = (stream.title ?? '').trim();
    const link = stream.externalUrl ?? stream.url;
    if (!rawName && !rawTitle) continue;

    const providerName = (rawName || rawTitle.split('\n')[0] || 'Streaming').trim();
    const shortName = providerName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 12) || 'wh';

    const combined = `${rawName} ${rawTitle}`.toLowerCase();
    let monetizationType: MonetizationType = 'flatrate';
    if (combined.includes('free')) monetizationType = 'free';
    else if (combined.includes('ads')) monetizationType = 'ads';
    else if (combined.includes('rent')) monetizationType = 'rent';
    else if (combined.includes('buy')) monetizationType = 'buy';

    mapped.push({
      providerName,
      shortName,
      monetizationType,
      ...(link ? { link } : {}),
      country: params.country.toUpperCase(),
    });
  }

  return dedupeProviders(mapped);
}

async function fetchFromTmdbProviders(params: {
  mediaType: MediaType;
  imdbId?: string;
  tmdbId?: number;
  country: string;
  tmdbApiKey: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
}): Promise<WatchProvider[] | null> {
  let tmdbId = params.tmdbId;
  if (!tmdbId && params.imdbId) {
    const findUrl = `https://api.themoviedb.org/3/find/${encodeURIComponent(params.imdbId)}?external_source=imdb_id&api_key=${encodeURIComponent(params.tmdbApiKey)}`;
    const findRes = await fetchJsonWithTimeout<TmdbFindResponse>(
      params.httpFetch,
      findUrl,
      {},
      params.timeoutMs,
    );
    tmdbId =
      params.mediaType === 'movie'
        ? findRes?.movie_results?.[0]?.id
        : findRes?.tv_results?.[0]?.id;
  }

  if (!tmdbId) return null;

  const endpointType = params.mediaType === 'movie' ? 'movie' : 'tv';
  const url = `https://api.themoviedb.org/3/${endpointType}/${tmdbId}/watch/providers?api_key=${encodeURIComponent(params.tmdbApiKey)}`;
  const data = await fetchJsonWithTimeout<TmdbProvidersResponse>(
    params.httpFetch,
    url,
    {},
    params.timeoutMs,
  );

  const countryUpper = params.country.toUpperCase();
  const countryEntry = data?.results?.[countryUpper];
  if (!countryEntry) return [];

  const buckets: Array<[MonetizationType, TmdbProviderItem[] | undefined]> = [
    ['flatrate', countryEntry.flatrate],
    ['free', countryEntry.free],
    ['ads', countryEntry.ads],
    ['rent', countryEntry.rent],
    ['buy', countryEntry.buy],
  ];

  const mapped: WatchProvider[] = [];
  for (const [monetizationType, list] of buckets) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const providerName = item.provider_name?.trim();
      if (!providerName) continue;
      const shortName =
        providerName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
          .slice(0, 12) || 'tmdb';
      mapped.push({
        providerName,
        shortName,
        monetizationType,
        ...(item.logo_path
          ? { logoUrl: `https://image.tmdb.org/t/p/w92${item.logo_path}` }
          : {}),
        ...(countryEntry.link ? { link: countryEntry.link } : {}),
        country: countryUpper,
      });
    }
  }

  return dedupeProviders(mapped);
}

export interface WatchProvidersResult {
  watchProviders: WatchProvider[];
  providerSource: string;
  fallbackSearchUrl: string;
}

export async function fetchWatchProviders(params: {
  title: string;
  mediaType: MediaType;
  externalIds: ExternalIds;
  country: string;
  httpFetch: HttpFetch;
  timeoutMs: number;
  tmdbApiKey?: string;
}): Promise<WatchProvidersResult> {
  const countryUpper = params.country.toUpperCase();
  const fallbackSearchUrl = buildFallbackSearchUrl(params.title, countryUpper);
  const imdbId = params.externalIds.imdbId;

  if (!imdbId && !(params.tmdbApiKey && params.externalIds.tmdbId)) {
    return {
      watchProviders: [],
      providerSource: 'none',
      fallbackSearchUrl,
    };
  }

  let hadUpstreamError = false;

  if (imdbId) {
    try {
      const jw = await fetchFromJustWatch({
        title: params.title,
        imdbId,
        country: countryUpper,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      if (jw.matched) {
        return {
          watchProviders: jw.providers,
          providerSource: 'justwatch',
          fallbackSearchUrl,
        };
      }
    } catch (err) {
      if (!(err instanceof UpstreamHttpError && err.status === 404)) {
        hadUpstreamError = true;
      }
    }

    let watchHubAttempted = false;
    try {
      const wh = await fetchFromWatchHub({
        mediaType: params.mediaType,
        imdbId,
        country: countryUpper,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      watchHubAttempted = true;
      if (wh.length > 0 || (!hadUpstreamError && !params.tmdbApiKey)) {
        return {
          watchProviders: wh,
          providerSource: 'watchhub',
          fallbackSearchUrl,
        };
      }
    } catch (err) {
      if (!(err instanceof UpstreamHttpError && err.status === 404)) {
        hadUpstreamError = true;
      }
    }

    if (params.tmdbApiKey && (imdbId || params.externalIds.tmdbId)) {
      try {
        const tmdbProviders = await fetchFromTmdbProviders({
          mediaType: params.mediaType,
          imdbId,
          tmdbId: params.externalIds.tmdbId,
          country: countryUpper,
          tmdbApiKey: params.tmdbApiKey,
          httpFetch: params.httpFetch,
          timeoutMs: params.timeoutMs,
        });
        if (tmdbProviders !== null) {
          return {
            watchProviders: tmdbProviders,
            providerSource: 'tmdb',
            fallbackSearchUrl,
          };
        }
      } catch (err) {
        if (!(err instanceof UpstreamHttpError && err.status === 404)) {
          hadUpstreamError = true;
        }
      }
    }

    if (!hadUpstreamError) {
      return {
        watchProviders: [],
        providerSource: watchHubAttempted ? 'watchhub' : 'none',
        fallbackSearchUrl,
      };
    }
  } else if (params.tmdbApiKey && params.externalIds.tmdbId) {
    try {
      const tmdbProviders = await fetchFromTmdbProviders({
        mediaType: params.mediaType,
        tmdbId: params.externalIds.tmdbId,
        country: countryUpper,
        tmdbApiKey: params.tmdbApiKey,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
      });
      if (tmdbProviders !== null) {
        return {
          watchProviders: tmdbProviders,
          providerSource: 'tmdb',
          fallbackSearchUrl,
        };
      }
    } catch (err) {
      if (!(err instanceof UpstreamHttpError && err.status === 404)) {
        hadUpstreamError = true;
      }
    }
  }

  if (hadUpstreamError) {
    throw new Error('All upstream watch-provider lookups failed');
  }

  return {
    watchProviders: [],
    providerSource: 'none',
    fallbackSearchUrl,
  };
}
