import type {
  ExternalIds,
  MediaRefreshInfo,
  MediaType,
  MovieProgress,
  NextEpisodeInfo,
  SchedulePrefs,
  SeriesProgress,
  TeamKind,
  TeamMember,
  TeamMemberRole,
  TeamSummary,
  User,
  WatchItem,
  WatchProvider,
  WatchStatus,
} from '@watchbook/shared';
import type {
  DbClient,
  DbExecutor,
  DbRow,
  DbTransaction,
  DbValue,
} from './types.js';

export type { DbClient, DbExecutor, DbRow, DbValue };

const writeQueues = new WeakMap<DbClient, Promise<void>>();

function isSqliteBusyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  const message = (err as { message?: unknown }).message;
  return (
    (typeof code === 'string' && code.startsWith('SQLITE_BUSY')) ||
    (typeof message === 'string' &&
      (message.includes('SQLITE_BUSY') ||
        message.toLowerCase().includes('database is locked')))
  );
}

export async function withWriteTransaction<T>(
  db: DbClient,
  fn: (tx: DbExecutor) => Promise<T>,
): Promise<T> {
  // Edge SQLite adapters like Cloudflare D1 do not support interactive async
  // transactions across JS awaits; run sequentially under the per-client queue
  // while relying on optimistic version checks (`queue_version` / `version`).
  if (typeof db.transaction !== 'function') {
    return fn(db);
  }

  const prev = writeQueues.get(db) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = prev.catch(() => {}).then(() => gate);
  writeQueues.set(db, queued);

  await prev.catch(() => {});
  try {
    const maxAttempts = 10;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let tx: DbTransaction | null = null;
      try {
        tx = await db.transaction('write');
        const result = await fn(tx);
        await tx.commit();
        return result;
      } catch (err) {
        if (tx) {
          try {
            await tx.rollback();
          } catch {
            // Ignore rollback errors if transaction is already closed
          }
        }
        if (isSqliteBusyError(err) && attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Unreachable write transaction state');
  } finally {
    release();
    if (writeQueues.get(db) === queued) {
      writeQueues.delete(db);
    }
  }
}

export function buildPrimaryId(
  externalIds: ExternalIds,
  title: string,
  year?: number | null,
): string {
  if (externalIds.imdbId) return externalIds.imdbId;
  if (externalIds.tvmazeId) return `tvmaze:${externalIds.tvmazeId}`;
  if (externalIds.tmdbId) return `tmdb:${externalIds.tmdbId}`;
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `title:${slug || 'unknown'}:${year ?? ''}`;
}

export function buildMediaCacheKey(
  mediaType: MediaType,
  externalIds: ExternalIds,
  title: string,
  year: number | undefined | null,
  country: string,
): string {
  const primaryId = buildPrimaryId(externalIds, title, year);
  return `${mediaType}:${primaryId}:${country.toUpperCase()}`;
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw.length === 0) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeTeamKind(raw: unknown): TeamKind {
  if (
    raw === 'personal' ||
    raw === 'couple' ||
    raw === 'friends' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return 'custom';
}

export function mapUserRow(row: DbRow): User {
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    lastActiveTeamId: row.last_active_team_id
      ? String(row.last_active_team_id)
      : null,
    createdAt: String(row.created_at),
  };
}

export interface MediaCacheRecord {
  cacheKey: string;
  mediaType: MediaType;
  primaryId: string;
  country: string;
  tvmazeId: number | null;
  nextEpisode?: NextEpisodeInfo;
  watchProviders: WatchProvider[];
  fallbackSearchUrl?: string;
  episodeSource?: string;
  providerSource: string;
  lastCheckedDate: string;
  lastCheckedAt: string;
  providersFetchedAt?: string;
  stale: boolean;
}

export function mapMediaCacheRow(row: DbRow): MediaCacheRecord {
  const nextEpisode = row.next_episode_json
    ? safeJsonParse<NextEpisodeInfo | undefined>(
        row.next_episode_json,
        undefined,
      )
    : undefined;
  const watchProviders = safeJsonParse<WatchProvider[]>(
    row.watch_providers_json,
    [],
  );

  return {
    cacheKey: String(row.cache_key),
    mediaType: String(row.media_type) as MediaType,
    primaryId: String(row.primary_id),
    country: String(row.country),
    tvmazeId: row.tvmaze_id !== null && row.tvmaze_id !== undefined ? Number(row.tvmaze_id) : null,
    ...(nextEpisode ? { nextEpisode } : {}),
    watchProviders,
    ...(row.fallback_search_url ? { fallbackSearchUrl: String(row.fallback_search_url) } : {}),
    ...(row.episode_source ? { episodeSource: String(row.episode_source) } : {}),
    providerSource: String(row.provider_source || 'none'),
    lastCheckedDate: String(row.last_checked_date),
    lastCheckedAt: String(row.last_checked_at),
    ...(row.providers_fetched_at ? { providersFetchedAt: String(row.providers_fetched_at) } : {}),
    stale: Boolean(row.stale),
  };
}

export function toMediaRefreshInfo(record: MediaCacheRecord): MediaRefreshInfo {
  return {
    cacheKey: record.cacheKey,
    lastCheckedDate: record.lastCheckedDate,
    lastCheckedAt: record.lastCheckedAt,
    ...(record.nextEpisode ? { nextEpisode: record.nextEpisode } : {}),
    watchProviders: record.watchProviders,
    ...(record.fallbackSearchUrl ? { fallbackSearchUrl: record.fallbackSearchUrl } : {}),
    providerSource: record.providerSource,
    ...(record.episodeSource ? { episodeSource: record.episodeSource } : {}),
    ...(record.stale ? { stale: true } : { stale: false }),
  };
}

export function mapWatchItemRow(
  row: DbRow,
  mediaCacheMap?: Map<string, MediaCacheRecord>,
  country?: string,
): WatchItem {
  const mediaType = String(row.media_type) as MediaType;
  const title = String(row.title);
  const year =
    row.year !== null && row.year !== undefined ? Number(row.year) : undefined;
  const externalIds = safeJsonParse<ExternalIds>(row.external_ids_json, {});
  const progress = row.progress_json
    ? safeJsonParse<MovieProgress | SeriesProgress | null>(
        row.progress_json,
        null,
      )
    : null;

  let mediaInfo: MediaRefreshInfo | undefined;
  if (mediaCacheMap && country) {
    const cacheKey = buildMediaCacheKey(
      mediaType,
      externalIds,
      title,
      year,
      country,
    );
    const cached = mediaCacheMap.get(cacheKey);
    if (cached) {
      mediaInfo = toMediaRefreshInfo(cached);
    }
  }

  return {
    id: String(row.id),
    teamId: String(row.team_id),
    mediaType,
    title,
    ...(year !== undefined ? { year } : {}),
    ...(row.poster_url ? { posterUrl: String(row.poster_url) } : {}),
    ...(row.overview ? { overview: String(row.overview) } : {}),
    externalIds,
    position:
      row.position !== null && row.position !== undefined
        ? Number(row.position)
        : null,
    status: String(row.status) as WatchStatus,
    ...(mediaType === 'movie' && progress
      ? { movieProgress: progress as MovieProgress }
      : {}),
    ...(mediaType === 'series' && progress
      ? { seriesProgress: progress as SeriesProgress }
      : {}),
    ...(row.notes !== null && row.notes !== undefined
      ? { notes: String(row.notes) }
      : {}),
    ...(row.rating !== null && row.rating !== undefined
      ? { rating: Number(row.rating) }
      : {}),
    ...(row.scheduled_date !== null && row.scheduled_date !== undefined
      ? { scheduledDate: String(row.scheduled_date) }
      : {}),
    version: Number(row.version),
    addedByUserId: String(row.added_by),
    updatedByUserId: String(row.updated_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    completedAt:
      row.completed_at !== null && row.completed_at !== undefined
        ? String(row.completed_at)
        : null,
    ...(mediaInfo ? { mediaInfo } : {}),
  };
}

export async function isTeamMember(
  db: DbExecutor,
  teamId: string,
  userId: string,
): Promise<boolean> {
  const res = await db.execute({
    sql: `SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ? LIMIT 1`,
    args: [teamId, userId],
  });
  return res.rows.length > 0;
}

export async function getTeamSummary(
  db: DbExecutor,
  teamId: string,
): Promise<TeamSummary | null> {
  const teamRes = await db.execute({
    sql: `SELECT id, name, kind, icon_url, preferred_country, queue_version, schedule_prefs_json FROM teams WHERE id = ? LIMIT 1`,
    args: [teamId],
  });
  const teamRow = teamRes.rows[0];
  if (!teamRow) return null;

  const schedulePrefs = teamRow.schedule_prefs_json
    ? safeJsonParse<SchedulePrefs | undefined>(
        teamRow.schedule_prefs_json,
        undefined,
      )
    : undefined;

  const membersRes = await db.execute({
    sql: `SELECT tm.user_id, u.display_name, u.email, tm.role, tm.joined_at
          FROM team_members tm
          INNER JOIN users u ON u.id = tm.user_id
          WHERE tm.team_id = ?
          ORDER BY tm.joined_at ASC`,
    args: [teamId],
  });

  const members: TeamMember[] = membersRes.rows.map((r) => ({
    userId: String(r.user_id),
    displayName: String(r.display_name),
    email: String(r.email),
    role: String(r.role) as TeamMemberRole,
    joinedAt: String(r.joined_at),
  }));

  const iconUrl =
    typeof teamRow.icon_url === 'string' && teamRow.icon_url.trim().length > 0
      ? teamRow.icon_url.trim()
      : undefined;

  return {
    id: String(teamRow.id),
    name: String(teamRow.name),
    kind: normalizeTeamKind(teamRow.kind),
    ...(iconUrl ? { iconUrl } : {}),
    preferredCountry: String(teamRow.preferred_country),
    queueVersion: Number(teamRow.queue_version),
    ...(schedulePrefs ? { schedulePrefs } : {}),
    members,
  };
}

export async function getUserTeams(
  db: DbExecutor,
  userId: string,
): Promise<TeamSummary[]> {
  const memberships = await db.execute({
    sql: `SELECT tm.team_id
          FROM team_members tm
          INNER JOIN teams t ON t.id = tm.team_id
          WHERE tm.user_id = ?
          ORDER BY CASE WHEN t.kind = 'personal' THEN 0 ELSE 1 END ASC, tm.joined_at ASC`,
    args: [userId],
  });

  const teams: TeamSummary[] = [];
  for (const row of memberships.rows) {
    const summary = await getTeamSummary(db, String(row.team_id));
    if (summary) teams.push(summary);
  }
  return teams;
}

export async function setUserLastActiveTeam(
  db: DbExecutor,
  userId: string,
  teamId: string | null,
): Promise<void> {
  await db.execute({
    sql: `UPDATE users SET last_active_team_id = ? WHERE id = ?`,
    args: [teamId, userId],
  });
}

export async function loadMediaCacheForItems(
  db: DbExecutor,
  rows: DbRow[],
  country: string,
): Promise<Map<string, MediaCacheRecord>> {
  const keys = new Set<string>();
  for (const row of rows) {
    const mediaType = String(row.media_type) as MediaType;
    const title = String(row.title);
    const year =
      row.year !== null && row.year !== undefined ? Number(row.year) : undefined;
    const externalIds = safeJsonParse<ExternalIds>(row.external_ids_json, {});
    keys.add(buildMediaCacheKey(mediaType, externalIds, title, year, country));
  }

  const map = new Map<string, MediaCacheRecord>();
  if (keys.size === 0) return map;

  const keyList = Array.from(keys);
  const placeholders = keyList.map(() => '?').join(', ');
  const cacheRes = await db.execute({
    sql: `SELECT * FROM media_cache WHERE cache_key IN (${placeholders})`,
    args: keyList as DbValue[],
  });

  for (const row of cacheRes.rows) {
    const record = mapMediaCacheRow(row);
    map.set(record.cacheKey, record);
  }
  return map;
}

export async function getHydratedWatchItems(
  db: DbExecutor,
  teamId: string,
  country: string,
): Promise<WatchItem[]> {
  const res = await db.execute({
    sql: `SELECT * FROM watch_items
          WHERE team_id = ?
          ORDER BY
            CASE WHEN status = 'completed' THEN 1 ELSE 0 END ASC,
            CASE WHEN status = 'completed' THEN NULL ELSE COALESCE(position, 2147483647) END ASC,
            CASE WHEN status = 'completed' THEN completed_at ELSE NULL END DESC,
            created_at ASC,
            id ASC`,
    args: [teamId],
  });

  const mediaMap = await loadMediaCacheForItems(db, res.rows, country);
  return res.rows.map((row) => mapWatchItemRow(row, mediaMap, country));
}
