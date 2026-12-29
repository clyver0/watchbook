import {
  isDailyRefreshNeeded,
  type ExternalIds,
  type MediaType,
  type NextEpisodeInfo,
  type WatchItem,
  type WatchProvider,
} from '@watchbook/shared';
import type { Clock } from '../clock.js';
import {
  buildMediaCacheKey,
  buildPrimaryId,
  getHydratedWatchItems,
  loadMediaCacheForItems,
  mapMediaCacheRow,
  mapWatchItemRow,
  safeJsonParse,
  type MediaCacheRecord,
} from '../db/helpers.js';
import type { DbClient, DbRow } from '../db/types.js';
import { fetchNextEpisodeInfo } from './episodes.js';
import type { HttpFetch } from './http.js';
import { resolveExternalIdsByTitle } from './search.js';
import {
  buildFallbackSearchUrl,
  fetchWatchProviders,
} from './watchProviders.js';

const TWELVE_HOURS_MS = 12 * 3600 * 1000;
const REFRESH_CONCURRENCY = 4;

export interface RefreshOptions {
  db: DbClient;
  teamId: string;
  country: string;
  clientToday: string;
  force?: boolean;
  clock: Clock;
  httpFetch: HttpFetch;
  timeoutMs: number;
  tmdbApiKey?: string;
}

export interface RefreshSummary {
  refreshedCount: number;
  skippedCount: number;
  failedCount: number;
  items: WatchItem[];
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<Array<PromiseSettledResult<R>>> {
  const results: Array<PromiseSettledResult<R>> = new Array(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      try {
        const value = await worker(items[idx]!);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

async function upsertMediaCache(
  db: DbClient,
  record: MediaCacheRecord,
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO media_cache (
            cache_key,
            media_type,
            primary_id,
            country,
            tvmaze_id,
            next_episode_json,
            watch_providers_json,
            fallback_search_url,
            episode_source,
            provider_source,
            last_checked_date,
            last_checked_at,
            providers_fetched_at,
            stale
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(cache_key) DO UPDATE SET
            media_type = excluded.media_type,
            primary_id = excluded.primary_id,
            country = excluded.country,
            tvmaze_id = COALESCE(excluded.tvmaze_id, media_cache.tvmaze_id),
            next_episode_json = excluded.next_episode_json,
            watch_providers_json = excluded.watch_providers_json,
            fallback_search_url = excluded.fallback_search_url,
            episode_source = excluded.episode_source,
            provider_source = excluded.provider_source,
            last_checked_date = excluded.last_checked_date,
            last_checked_at = excluded.last_checked_at,
            providers_fetched_at = excluded.providers_fetched_at,
            stale = excluded.stale`,
    args: [
      record.cacheKey,
      record.mediaType,
      record.primaryId,
      record.country,
      record.tvmazeId,
      record.nextEpisode ? JSON.stringify(record.nextEpisode) : null,
      JSON.stringify(record.watchProviders),
      record.fallbackSearchUrl ?? null,
      record.episodeSource ?? null,
      record.providerSource,
      record.lastCheckedDate,
      record.lastCheckedAt,
      record.providersFetchedAt ?? null,
      record.stale ? 1 : 0,
    ],
  });
}

async function refreshSingleRow(
  row: DbRow,
  existingCacheMap: Map<string, MediaCacheRecord>,
  opts: {
    db: DbClient;
    country: string;
    clientToday: string;
    force: boolean;
    clock: Clock;
    httpFetch: HttpFetch;
    timeoutMs: number;
    tmdbApiKey?: string;
  },
): Promise<'refreshed' | 'skipped' | 'failed'> {
  const itemId = String(row.id);
  const mediaType = String(row.media_type) as MediaType;
  const title = String(row.title);
  const year =
    row.year !== null && row.year !== undefined ? Number(row.year) : undefined;
  let externalIds = safeJsonParse<ExternalIds>(row.external_ids_json, {});

  let cacheKey = buildMediaCacheKey(
    mediaType,
    externalIds,
    title,
    year,
    opts.country,
  );
  let cached = existingCacheMap.get(cacheKey);

  // Determine initial refresh need before external ID resolution
  const initialEpisodeNeeded =
    mediaType === 'series' &&
    (opts.force || isDailyRefreshNeeded(cached?.lastCheckedDate, opts.clientToday));

  const providersFetchedAtMs = cached?.providersFetchedAt
    ? Date.parse(cached.providersFetchedAt)
    : Number.NaN;
  const providersExpired =
    !cached?.providersFetchedAt ||
    Number.isNaN(providersFetchedAtMs) ||
    opts.clock.nowMs() - providersFetchedAtMs > TWELVE_HOURS_MS;

  const initialProvidersNeeded =
    opts.force ||
    isDailyRefreshNeeded(cached?.lastCheckedDate, opts.clientToday) ||
    providersExpired;

  if (!initialEpisodeNeeded && !initialProvidersNeeded) {
    return 'skipped';
  }

  let externalIdsChanged = false;

  // Attempt single-shot title+year resolution if imdbId is missing
  if (!externalIds.imdbId) {
    try {
      const resolved = await resolveExternalIdsByTitle({
        title,
        year,
        mediaType,
        httpFetch: opts.httpFetch,
        timeoutMs: opts.timeoutMs,
      });
      if (resolved) {
        externalIds = {
          ...externalIds,
          ...(resolved.imdbId ? { imdbId: resolved.imdbId } : {}),
          ...(resolved.tvmazeId ? { tvmazeId: resolved.tvmazeId } : {}),
        };
        externalIdsChanged = true;
      }
    } catch {
      // Best effort: proceed without imdbId and avoid throwing
    }
  }

  if (externalIdsChanged) {
    const newCacheKey = buildMediaCacheKey(
      mediaType,
      externalIds,
      title,
      year,
      opts.country,
    );
    if (newCacheKey !== cacheKey) {
      cacheKey = newCacheKey;
      const lookupRes = await opts.db.execute({
        sql: `SELECT * FROM media_cache WHERE cache_key = ? LIMIT 1`,
        args: [cacheKey],
      });
      if (lookupRes.rows[0]) {
        cached = mapMediaCacheRow(lookupRes.rows[0]);
      }
    }
  }

  const primaryId = buildPrimaryId(externalIds, title, year);
  const nowIso = opts.clock.nowIso();

  const episodePromise = initialEpisodeNeeded
    ? fetchNextEpisodeInfo({
        externalIds,
        cachedTvmazeId: cached?.tvmazeId,
        clientToday: opts.clientToday,
        httpFetch: opts.httpFetch,
        timeoutMs: opts.timeoutMs,
        tmdbApiKey: opts.tmdbApiKey,
      })
    : Promise.resolve(null);

  const providersPromise = initialProvidersNeeded
    ? fetchWatchProviders({
        title,
        mediaType,
        externalIds,
        country: opts.country,
        httpFetch: opts.httpFetch,
        timeoutMs: opts.timeoutMs,
        tmdbApiKey: opts.tmdbApiKey,
      })
    : Promise.resolve(null);

  const [episodeSettled, providersSettled] = await Promise.allSettled([
    episodePromise,
    providersPromise,
  ]);

  let nextEpisode: NextEpisodeInfo | undefined = cached?.nextEpisode;
  let episodeSource: string | undefined = cached?.episodeSource;
  let tvmazeId: number | null = cached?.tvmazeId ?? externalIds.tvmazeId ?? null;
  let episodeFailed = false;

  if (initialEpisodeNeeded) {
    if (episodeSettled.status === 'fulfilled' && episodeSettled.value) {
      nextEpisode = episodeSettled.value.nextEpisode;
      episodeSource = episodeSettled.value.episodeSource;
      if (episodeSettled.value.resolvedTvmazeId) {
        tvmazeId = episodeSettled.value.resolvedTvmazeId;
        if (!externalIds.tvmazeId) {
          externalIds = {
            ...externalIds,
            tvmazeId: episodeSettled.value.resolvedTvmazeId,
          };
          externalIdsChanged = true;
        }
      }
      if (episodeSettled.value.resolvedImdbId && !externalIds.imdbId) {
        externalIds = {
          ...externalIds,
          imdbId: episodeSettled.value.resolvedImdbId,
        };
        externalIdsChanged = true;
      }
    } else if (episodeSettled.status === 'rejected') {
      episodeFailed = true;
    }
  }

  let watchProviders: WatchProvider[] = cached?.watchProviders ?? [];
  let providerSource: string = cached?.providerSource ?? 'none';
  let fallbackSearchUrl: string =
    cached?.fallbackSearchUrl ?? buildFallbackSearchUrl(title, opts.country);
  let providersFetchedAt: string | undefined = cached?.providersFetchedAt;
  let providersFailed = false;

  if (initialProvidersNeeded) {
    if (providersSettled.status === 'fulfilled' && providersSettled.value) {
      watchProviders = providersSettled.value.watchProviders;
      providerSource = providersSettled.value.providerSource;
      fallbackSearchUrl = providersSettled.value.fallbackSearchUrl;
      providersFetchedAt = nowIso;
    } else if (providersSettled.status === 'rejected') {
      providersFailed = true;
    }
  }

  if (externalIdsChanged) {
    await opts.db.execute({
      sql: `UPDATE watch_items SET external_ids_json = ? WHERE id = ?`,
      args: [JSON.stringify(externalIds), itemId],
    });
    cacheKey = buildMediaCacheKey(
      mediaType,
      externalIds,
      title,
      year,
      opts.country,
    );
  }

  const stale = episodeFailed || providersFailed;
  const lastCheckedDate = stale
    ? (cached?.lastCheckedDate ?? '')
    : opts.clientToday;

  const updatedRecord: MediaCacheRecord = {
    cacheKey,
    mediaType,
    primaryId: buildPrimaryId(externalIds, title, year),
    country: opts.country,
    tvmazeId,
    ...(nextEpisode ? { nextEpisode } : {}),
    watchProviders,
    fallbackSearchUrl,
    ...(episodeSource ? { episodeSource } : {}),
    providerSource,
    lastCheckedDate,
    lastCheckedAt: nowIso,
    ...(providersFetchedAt ? { providersFetchedAt } : {}),
    stale,
  };

  await upsertMediaCache(opts.db, updatedRecord);
  return stale ? 'failed' : 'refreshed';
}

export async function refreshTeamWatchlistDaily(
  opts: RefreshOptions,
): Promise<RefreshSummary> {
  const country = opts.country.toUpperCase();
  const activeRes = await opts.db.execute({
    sql: `SELECT * FROM watch_items WHERE team_id = ? AND status != 'completed' ORDER BY position ASC`,
    args: [opts.teamId],
  });

  const existingCacheMap = await loadMediaCacheForItems(
    opts.db,
    activeRes.rows,
    country,
  );

  const settled = await runWithConcurrency(
    activeRes.rows,
    REFRESH_CONCURRENCY,
    (row) =>
      refreshSingleRow(row, existingCacheMap, {
        db: opts.db,
        country,
        clientToday: opts.clientToday,
        force: opts.force ?? false,
        clock: opts.clock,
        httpFetch: opts.httpFetch,
        timeoutMs: opts.timeoutMs,
        tmdbApiKey: opts.tmdbApiKey,
      }),
  );

  let refreshedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const res of settled) {
    if (res.status === 'fulfilled') {
      if (res.value === 'refreshed') refreshedCount++;
      else if (res.value === 'skipped') skippedCount++;
      else failedCount++;
    } else {
      failedCount++;
    }
  }

  const items = await getHydratedWatchItems(opts.db, opts.teamId, country);
  return {
    refreshedCount,
    skippedCount,
    failedCount,
    items,
  };
}

export async function enrichNewWatchItem(params: {
  db: DbClient;
  itemId: string;
  country: string;
  clientToday: string;
  clock: Clock;
  httpFetch: HttpFetch;
  timeoutMs: number;
  tmdbApiKey?: string;
}): Promise<WatchItem | null> {
  const country = params.country.toUpperCase();
  const itemRes = await params.db.execute({
    sql: `SELECT * FROM watch_items WHERE id = ? LIMIT 1`,
    args: [params.itemId],
  });
  const row = itemRes.rows[0];
  if (!row) return null;

  try {
    const cacheMap = await loadMediaCacheForItems(params.db, [row], country);
    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Initial enrichment timed out')),
        params.timeoutMs,
      );
      if (typeof timer.unref === 'function') timer.unref();
    });

    await Promise.race([
      refreshSingleRow(row, cacheMap, {
        db: params.db,
        country,
        clientToday: params.clientToday,
        force: false,
        clock: params.clock,
        httpFetch: params.httpFetch,
        timeoutMs: params.timeoutMs,
        tmdbApiKey: params.tmdbApiKey,
      }),
      timeoutPromise,
    ]);
  } catch {
    // Best-effort: never fail item creation if upstream fails
  }

  const updatedRes = await params.db.execute({
    sql: `SELECT * FROM watch_items WHERE id = ? LIMIT 1`,
    args: [params.itemId],
  });
  const updatedRow = updatedRes.rows[0];
  if (!updatedRow) return null;
  const updatedCacheMap = await loadMediaCacheForItems(
    params.db,
    [updatedRow],
    country,
  );
  return mapWatchItemRow(updatedRow, updatedCacheMap, country);
}
