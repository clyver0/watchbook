import {
  AddWatchItemRequestSchema,
  compactActivePositions,
  CountryCodeSchema,
  RefreshDailyRequestSchema,
  reorderActiveItems,
  ReorderWatchlistRequestSchema,
  UpdateWatchItemRequestSchema,
  type ExternalIds,
  type WatchItem,
  type WatchStatus,
} from '@watchbook/shared';
import { Hono, type Context } from 'hono';
import {
  createRequireAuth,
  ensureTeamMember,
  loadItemWithIdorCheck,
  type AppEnv,
} from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import {
  getHydratedWatchItems,
  loadMediaCacheForItems,
  mapWatchItemRow,
  safeJsonParse,
  withWriteTransaction,
} from '../db/helpers.js';
import type { DbClient, DbValue } from '../db/types.js';
import type { HttpFetch } from '../providers/http.js';
import {
  enrichNewWatchItem,
  refreshTeamWatchlistDaily,
} from '../providers/refresh.js';
import type { SyncHub } from '../sync/hub.js';
import { parseJsonBody } from './validation.js';

function parseOptionalCountryQuery(
  c: Context<AppEnv>,
): { country?: string; error?: Response } {
  const rawCountry = c.req.query('country');
  if (rawCountry === undefined || rawCountry.trim() === '') {
    return {};
  }
  const parsed = CountryCodeSchema.safeParse(rawCountry);
  if (!parsed.success) {
    return {
      error: c.json(
        { error: 'Invalid country code', code: 'VALIDATION_ERROR' },
        400,
      ),
    };
  }
  return { country: parsed.data };
}

export function createWatchlistRoutes(deps: {
  db: DbClient;
  clock: Clock;
  jwtSecret: string;
  defaultCountry: string;
  httpFetch: HttpFetch;
  providerTimeoutMs: number;
  addEnrichTimeoutMs: number;
  tmdbApiKey?: string;
  hub: SyncHub;
}): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(deps.db, deps.jwtSecret);

  router.use('*', requireAuth);

  // 1. GET /api/watchlist
  router.get('/', async (c) => {
    const user = c.get('user');
    const teamId =
      c.req.query('teamId')?.trim() || c.req.header('X-Team-Id')?.trim();

    if (!teamId) {
      return c.json(
        { error: 'teamId query parameter is required', code: 'VALIDATION_ERROR' },
        400,
      );
    }

    const forbidden = await ensureTeamMember(c, deps.db, teamId, user.id);
    if (forbidden) return forbidden;

    const teamRes = await deps.db.execute({
      sql: `SELECT preferred_country, queue_version FROM teams WHERE id = ? LIMIT 1`,
      args: [teamId],
    });
    const teamRow = teamRes.rows[0];
    if (!teamRow) {
      return c.json({ error: 'Team not found', code: 'NOT_FOUND' }, 404);
    }

    const countryQuery = parseOptionalCountryQuery(c);
    if (countryQuery.error) return countryQuery.error;
    const country =
      countryQuery.country ??
      String(teamRow.preferred_country || deps.defaultCountry);

    const queueVersion = Number(teamRow.queue_version);
    const ifVersionAfterRaw = c.req.query('ifVersionAfter');
    if (ifVersionAfterRaw !== undefined && ifVersionAfterRaw.trim() !== '') {
      const ifVersionAfter = Number(ifVersionAfterRaw);
      if (Number.isInteger(ifVersionAfter) && queueVersion <= ifVersionAfter) {
        return c.json({
          teamId,
          country,
          queueVersion,
          unchanged: true,
          items: [],
        });
      }
    }

    const items = await getHydratedWatchItems(deps.db, teamId, country);
    return c.json({
      teamId,
      country,
      queueVersion,
      unchanged: false,
      items,
    });
  });

  // 2. POST /api/watchlist
  router.post('/', async (c) => {
    const user = c.get('user');
    const countryQuery = parseOptionalCountryQuery(c);
    if (countryQuery.error) return countryQuery.error;

    const parsed = await parseJsonBody(c, AddWatchItemRequestSchema);
    if (parsed.error) return parsed.error;

    const body = parsed.data;
    const forbidden = await ensureTeamMember(
      c,
      deps.db,
      body.teamId,
      user.id,
    );
    if (forbidden) return forbidden;

    const itemId = crypto.randomUUID();
    const nowIso = deps.clock.nowIso();

    const txResult = await withWriteTransaction(deps.db, async (tx) => {
      const teamRes = await tx.execute({
        sql: `SELECT preferred_country, queue_version FROM teams WHERE id = ? LIMIT 1`,
        args: [body.teamId],
      });
      const teamRow = teamRes.rows[0];
      if (!teamRow) {
        return null;
      }

      const initialStatus: WatchStatus = body.status ?? 'queued';
      const isCompleted = initialStatus === 'completed';
      let nextPos: number | null = null;

      if (!isCompleted) {
        if (body.placeAtTop) {
          await tx.execute({
            sql: `UPDATE watch_items
                  SET position = position + 1
                  WHERE team_id = ? AND status != 'completed' AND position IS NOT NULL`,
            args: [body.teamId],
          });
          nextPos = 0;
        } else {
          const maxRes = await tx.execute({
            sql: `SELECT COALESCE(MAX(position), -1) AS max_pos
                  FROM watch_items
                  WHERE team_id = ? AND status != 'completed'`,
            args: [body.teamId],
          });
          nextPos = Number(maxRes.rows[0]?.max_pos ?? -1) + 1;
        }
      }

      const initialProgressJson =
        body.mediaType === 'movie' && body.movieProgress
          ? JSON.stringify(body.movieProgress)
          : body.mediaType === 'series' && body.seriesProgress
            ? JSON.stringify(body.seriesProgress)
            : null;
      const initialScheduledDate = isCompleted
        ? null
        : (body.scheduledDate ?? null);
      const initialCompletedAt = isCompleted ? nowIso : null;

      await tx.execute({
        sql: `INSERT INTO watch_items (
                id, team_id, media_type, title, year, poster_url, overview,
                external_ids_json, position, status, progress_json, notes, rating,
                scheduled_date, version, added_by, updated_by, created_at, updated_at, completed_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, ?, ?, ?)`,
        args: [
          itemId,
          body.teamId,
          body.mediaType,
          body.title,
          body.year ?? null,
          body.posterUrl ?? null,
          body.overview ?? null,
          JSON.stringify(body.externalIds ?? {}),
          nextPos,
          initialStatus,
          initialProgressJson,
          body.notes ?? null,
          initialScheduledDate,
          user.id,
          user.id,
          nowIso,
          nowIso,
          initialCompletedAt,
        ],
      });

      const nextQueueVersion = Number(teamRow.queue_version) + 1;
      await tx.execute({
        sql: `UPDATE teams SET queue_version = ? WHERE id = ?`,
        args: [nextQueueVersion, body.teamId],
      });

      const itemRes = await tx.execute({
        sql: `SELECT * FROM watch_items WHERE id = ? LIMIT 1`,
        args: [itemId],
      });

      return {
        row: itemRes.rows[0]!,
        queueVersion: nextQueueVersion,
        teamCountry: String(teamRow.preferred_country || deps.defaultCountry),
      };
    });

    if (!txResult) {
      return c.json({ error: 'Team not found', code: 'NOT_FOUND' }, 404);
    }

    const country =
      body.country ?? countryQuery.country ?? txResult.teamCountry;
    const clientToday = body.clientToday ?? deps.clock.todayIso();

    const enrichedItem = await enrichNewWatchItem({
      db: deps.db,
      itemId,
      country,
      clientToday,
      clock: deps.clock,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.addEnrichTimeoutMs,
      tmdbApiKey: deps.tmdbApiKey,
    });

    deps.hub.emit({
      type: 'watchlist_changed',
      teamId: body.teamId,
      queueVersion: txResult.queueVersion,
      actorId: user.id,
      timestamp: deps.clock.nowIso(),
    });

    return c.json(
      {
        item: enrichedItem ?? mapWatchItemRow(txResult.row),
        queueVersion: txResult.queueVersion,
      },
      201,
    );
  });

  // 3. PATCH /api/watchlist/reorder (MUST be registered BEFORE PATCH /api/watchlist/:id)
  router.patch('/reorder', async (c) => {
    const user = c.get('user');
    const countryQuery = parseOptionalCountryQuery(c);
    if (countryQuery.error) return countryQuery.error;

    const parsed = await parseJsonBody(c, ReorderWatchlistRequestSchema);
    if (parsed.error) return parsed.error;

    const body = parsed.data;
    const forbidden = await ensureTeamMember(
      c,
      deps.db,
      body.teamId,
      user.id,
    );
    if (forbidden) return forbidden;

    const nowIso = deps.clock.nowIso();

    type ReorderOutcome =
      | { status: 200; items: WatchItem[]; queueVersion: number }
      | {
          status: 409;
          queueVersion: number;
          items: WatchItem[];
        }
      | { status: 400 | 404; error: string; code: string };

    const outcome = await withWriteTransaction<ReorderOutcome>(
      deps.db,
      async (tx) => {
        const teamRes = await tx.execute({
          sql: `SELECT preferred_country, queue_version FROM teams WHERE id = ? LIMIT 1`,
          args: [body.teamId],
        });
        const teamRow = teamRes.rows[0];
        if (!teamRow) {
          return { status: 404, error: 'Team not found', code: 'NOT_FOUND' };
        }

        const currentQueueVersion = Number(teamRow.queue_version);
        const country =
          countryQuery.country ??
          String(teamRow.preferred_country || deps.defaultCountry);

        const allRes = await tx.execute({
          sql: `SELECT * FROM watch_items WHERE team_id = ?`,
          args: [body.teamId],
        });
        const mediaMap = await loadMediaCacheForItems(tx, allRes.rows, country);
        const hydrated = allRes.rows.map((r) =>
          mapWatchItemRow(r, mediaMap, country),
        );

        if (
          body.expectedQueueVersion !== undefined &&
          body.expectedQueueVersion !== currentQueueVersion
        ) {
          const orderedConflict = await getHydratedWatchItems(
            tx,
            body.teamId,
            country,
          );
          return {
            status: 409,
            queueVersion: currentQueueVersion,
            items: orderedConflict,
          };
        }

        const target = hydrated.find((item) => item.id === body.itemId);
        if (!target) {
          return {
            status: 404,
            error: 'Watch item not found in team',
            code: 'NOT_FOUND',
          };
        }
        if (target.status === 'completed') {
          return {
            status: 400,
            error: 'Cannot reorder a completed item',
            code: 'INVALID_REORDER',
          };
        }

        const activeCount = hydrated.filter(
          (item) => item.status !== 'completed',
        ).length;
        if (
          !Number.isInteger(body.toPosition) ||
          body.toPosition < 0 ||
          body.toPosition >= activeCount
        ) {
          return {
            status: 400,
            error: `Target position out of bounds (0..${Math.max(0, activeCount - 1)})`,
            code: 'INVALID_POSITION',
          };
        }

        const prevPositions = new Map<string, number | null>();
        for (const item of hydrated) {
          prevPositions.set(item.id, item.position);
        }

        const reordered = reorderActiveItems(
          hydrated,
          body.itemId,
          body.toPosition,
        );

        for (const item of reordered) {
          if (prevPositions.get(item.id) !== item.position) {
            await tx.execute({
              sql: `UPDATE watch_items
                    SET position = ?, updated_by = ?, updated_at = ?
                    WHERE id = ?`,
              args: [item.position, user.id, nowIso, item.id],
            });
          }
        }

        const nextQueueVersion = currentQueueVersion + 1;
        await tx.execute({
          sql: `UPDATE teams SET queue_version = ? WHERE id = ?`,
          args: [nextQueueVersion, body.teamId],
        });

        const finalItems = await getHydratedWatchItems(tx, body.teamId, country);
        return {
          status: 200,
          items: finalItems,
          queueVersion: nextQueueVersion,
        };
      },
    );

    if (outcome.status === 409) {
      return c.json(
        {
          code: 'VERSION_CONFLICT',
          message: 'Queue was updated by another change',
          queueVersion: outcome.queueVersion,
          items: outcome.items,
        },
        409,
      );
    }

    if (outcome.status !== 200) {
      return c.json(
        { error: outcome.error, code: outcome.code },
        outcome.status,
      );
    }

    deps.hub.emit({
      type: 'watchlist_changed',
      teamId: body.teamId,
      queueVersion: outcome.queueVersion,
      actorId: user.id,
      timestamp: deps.clock.nowIso(),
    });

    return c.json({
      items: outcome.items,
      queueVersion: outcome.queueVersion,
    });
  });

  // 4. POST /api/watchlist/refresh-daily
  router.post('/refresh-daily', async (c) => {
    const user = c.get('user');
    const parsed = await parseJsonBody(c, RefreshDailyRequestSchema);
    if (parsed.error) return parsed.error;

    const body = parsed.data;
    const forbidden = await ensureTeamMember(
      c,
      deps.db,
      body.teamId,
      user.id,
    );
    if (forbidden) return forbidden;

    const teamRes = await deps.db.execute({
      sql: `SELECT preferred_country, queue_version FROM teams WHERE id = ? LIMIT 1`,
      args: [body.teamId],
    });
    const teamRow = teamRes.rows[0];
    if (!teamRow) {
      return c.json({ error: 'Team not found', code: 'NOT_FOUND' }, 404);
    }

    const country =
      body.country ?? String(teamRow.preferred_country || deps.defaultCountry);

    const summary = await refreshTeamWatchlistDaily({
      db: deps.db,
      teamId: body.teamId,
      country,
      clientToday: body.clientToday,
      force: body.force,
      clock: deps.clock,
      httpFetch: deps.httpFetch,
      timeoutMs: deps.providerTimeoutMs,
      tmdbApiKey: deps.tmdbApiKey,
    });

    if (summary.refreshedCount > 0 || summary.failedCount > 0) {
      const bumpedVersion = await withWriteTransaction(deps.db, async (tx) => {
        const res = await tx.execute({
          sql: `SELECT queue_version FROM teams WHERE id = ? LIMIT 1`,
          args: [body.teamId],
        });
        const nextV = Number(res.rows[0]?.queue_version ?? 1) + 1;
        await tx.execute({
          sql: `UPDATE teams SET queue_version = ? WHERE id = ?`,
          args: [nextV, body.teamId],
        });
        return nextV;
      });

      deps.hub.emit({
        type: 'media_refreshed',
        teamId: body.teamId,
        queueVersion: bumpedVersion,
        actorId: user.id,
        timestamp: deps.clock.nowIso(),
      });
    }

    return c.json(summary);
  });

  // 5. PATCH /api/watchlist/:id
  router.patch('/:id', async (c) => {
    const user = c.get('user');
    const itemId = c.req.param('id');
    const countryQuery = parseOptionalCountryQuery(c);
    if (countryQuery.error) return countryQuery.error;

    const parsed = await parseJsonBody(c, UpdateWatchItemRequestSchema);
    if (parsed.error) return parsed.error;

    const idor = await loadItemWithIdorCheck(c, deps.db, itemId, user.id);
    if (idor.error) return idor.error;

    const body = parsed.data;
    const nowIso = deps.clock.nowIso();

    type PatchOutcome =
      | {
          status: 200;
          teamId: string;
          item: WatchItem;
          items: WatchItem[];
          queueVersion: number;
        }
      | {
          status: 409;
          queueVersion: number;
          item: WatchItem;
          items: WatchItem[];
        }
      | { status: 404; error: string; code: string };

    const outcome = await withWriteTransaction<PatchOutcome>(
      deps.db,
      async (tx) => {
        const itemRes = await tx.execute({
          sql: `SELECT * FROM watch_items WHERE id = ? LIMIT 1`,
          args: [itemId],
        });
        const currentRow = itemRes.rows[0];
        if (!currentRow) {
          return {
            status: 404,
            error: 'Watch item not found',
            code: 'NOT_FOUND',
          };
        }

        const teamId = String(currentRow.team_id);
        const teamRes = await tx.execute({
          sql: `SELECT preferred_country, queue_version FROM teams WHERE id = ? LIMIT 1`,
          args: [teamId],
        });
        const teamRow = teamRes.rows[0];
        if (!teamRow) {
          return { status: 404, error: 'Team not found', code: 'NOT_FOUND' };
        }

        const country =
          countryQuery.country ??
          String(teamRow.preferred_country || deps.defaultCountry);
        const currentQueueVersion = Number(teamRow.queue_version);
        const currentVersion = Number(currentRow.version);

        if (
          body.expectedItemVersion !== undefined &&
          body.expectedItemVersion !== currentVersion
        ) {
          const items = await getHydratedWatchItems(tx, teamId, country);
          const latestItem =
            items.find((x) => x.id === itemId) ?? mapWatchItemRow(currentRow);
          return {
            status: 409,
            queueVersion: currentQueueVersion,
            item: latestItem,
            items,
          };
        }

        const currentStatus = String(currentRow.status) as WatchStatus;
        const currentMediaType = String(currentRow.media_type);
        const currentExternalIds = safeJsonParse<ExternalIds>(
          currentRow.external_ids_json,
          {},
        );

        const nextTitle = body.title ?? String(currentRow.title);
        const nextYear =
          body.year !== undefined
            ? body.year
            : currentRow.year !== null && currentRow.year !== undefined
              ? Number(currentRow.year)
              : null;
        const nextOverview =
          body.overview !== undefined
            ? body.overview
            : currentRow.overview !== null && currentRow.overview !== undefined
              ? String(currentRow.overview)
              : null;
        const nextPosterUrl =
          body.posterUrl !== undefined
            ? body.posterUrl
            : currentRow.poster_url !== null &&
                currentRow.poster_url !== undefined
              ? String(currentRow.poster_url)
              : null;
        const nextExternalIds = body.externalIds
          ? { ...currentExternalIds, ...body.externalIds }
          : currentExternalIds;

        let nextProgressJson: string | null =
          currentRow.progress_json !== null &&
          currentRow.progress_json !== undefined
            ? String(currentRow.progress_json)
            : null;
        if (currentMediaType === 'movie' && body.movieProgress !== undefined) {
          nextProgressJson =
            body.movieProgress === null
              ? null
              : JSON.stringify(body.movieProgress);
        } else if (
          currentMediaType === 'series' &&
          body.seriesProgress !== undefined
        ) {
          nextProgressJson =
            body.seriesProgress === null
              ? null
              : JSON.stringify(body.seriesProgress);
        }

        const nextNotes =
          body.notes !== undefined
            ? body.notes
            : currentRow.notes !== null && currentRow.notes !== undefined
              ? String(currentRow.notes)
              : null;
        const nextRating =
          body.rating !== undefined
            ? body.rating
            : currentRow.rating !== null && currentRow.rating !== undefined
              ? Number(currentRow.rating)
              : null;

        const nextStatus: WatchStatus = body.status ?? currentStatus;
        let nextScheduledDate: string | null =
          body.scheduledDate !== undefined
            ? body.scheduledDate
            : currentRow.scheduled_date !== null &&
                currentRow.scheduled_date !== undefined
              ? String(currentRow.scheduled_date)
              : null;
        if (nextStatus === 'completed') {
          nextScheduledDate = null;
        }
        let nextCompletedAt: string | null =
          currentRow.completed_at !== null &&
          currentRow.completed_at !== undefined
            ? String(currentRow.completed_at)
            : null;
        let candidatePosition: number | null =
          currentRow.position !== null && currentRow.position !== undefined
            ? Number(currentRow.position)
            : null;

        if (currentStatus !== 'completed' && nextStatus === 'completed') {
          nextCompletedAt = nowIso;
          candidatePosition = null;
        } else if (currentStatus === 'completed' && nextStatus !== 'completed') {
          nextCompletedAt = null;
          const maxRes = await tx.execute({
            sql: `SELECT COALESCE(MAX(position), -1) AS max_pos
                  FROM watch_items
                  WHERE team_id = ? AND status != 'completed'`,
            args: [teamId],
          });
          candidatePosition = Number(maxRes.rows[0]?.max_pos ?? -1) + 1;
        }

        const nextVersion = currentVersion + 1;

        await tx.execute({
          sql: `UPDATE watch_items
                SET title = ?,
                    year = ?,
                    overview = ?,
                    poster_url = ?,
                    external_ids_json = ?,
                    position = ?,
                    status = ?,
                    progress_json = ?,
                    notes = ?,
                    rating = ?,
                    scheduled_date = ?,
                    version = ?,
                    updated_by = ?,
                    updated_at = ?,
                    completed_at = ?
                WHERE id = ?`,
          args: [
            nextTitle,
            nextYear,
            nextOverview,
            nextPosterUrl,
            JSON.stringify(nextExternalIds),
            candidatePosition,
            nextStatus,
            nextProgressJson,
            nextNotes,
            nextRating,
            nextScheduledDate,
            nextVersion,
            user.id,
            nowIso,
            nextCompletedAt,
            itemId,
          ] as DbValue[],
        });

        // Re-compact all active positions for this team
        const allRes = await tx.execute({
          sql: `SELECT id, status, position, created_at FROM watch_items WHERE team_id = ?`,
          args: [teamId],
        });
        const positionables = allRes.rows.map((r) => ({
          id: String(r.id),
          status: String(r.status) as WatchStatus,
          position:
            r.position !== null && r.position !== undefined
              ? Number(r.position)
              : null,
          createdAt: String(r.created_at),
        }));
        const prevPosMap = new Map(
          positionables.map((p) => [p.id, p.position]),
        );
        const compacted = compactActivePositions(positionables);
        for (const entry of compacted) {
          if (prevPosMap.get(entry.id) !== entry.position) {
            await tx.execute({
              sql: `UPDATE watch_items SET position = ? WHERE id = ?`,
              args: [entry.position, entry.id],
            });
          }
        }

        const nextQueueVersion = currentQueueVersion + 1;
        await tx.execute({
          sql: `UPDATE teams SET queue_version = ? WHERE id = ?`,
          args: [nextQueueVersion, teamId],
        });

        const items = await getHydratedWatchItems(tx, teamId, country);
        const updatedItem = items.find((x) => x.id === itemId)!;

        return {
          status: 200,
          teamId,
          item: updatedItem,
          items,
          queueVersion: nextQueueVersion,
        };
      },
    );

    if (outcome.status === 409) {
      return c.json(
        {
          code: 'VERSION_CONFLICT',
          message: 'Watch item was updated concurrently',
          queueVersion: outcome.queueVersion,
          item: outcome.item,
          items: outcome.items,
        },
        409,
      );
    }

    if (outcome.status !== 200) {
      return c.json(
        { error: outcome.error, code: outcome.code },
        outcome.status,
      );
    }

    deps.hub.emit({
      type: 'watchlist_changed',
      teamId: outcome.teamId,
      queueVersion: outcome.queueVersion,
      actorId: user.id,
      timestamp: deps.clock.nowIso(),
    });

    return c.json({
      item: outcome.item,
      items: outcome.items,
      queueVersion: outcome.queueVersion,
    });
  });

  // 6. DELETE /api/watchlist/:id
  router.delete('/:id', async (c) => {
    const user = c.get('user');
    const itemId = c.req.param('id');
    const countryQuery = parseOptionalCountryQuery(c);
    if (countryQuery.error) return countryQuery.error;

    const idor = await loadItemWithIdorCheck(c, deps.db, itemId, user.id);
    if (idor.error) return idor.error;

    const result = await withWriteTransaction(deps.db, async (tx) => {
      const itemRes = await tx.execute({
        sql: `SELECT team_id FROM watch_items WHERE id = ? LIMIT 1`,
        args: [itemId],
      });
      const row = itemRes.rows[0];
      if (!row) return null;

      const teamId = String(row.team_id);
      const teamRes = await tx.execute({
        sql: `SELECT preferred_country, queue_version FROM teams WHERE id = ? LIMIT 1`,
        args: [teamId],
      });
      const teamRow = teamRes.rows[0];
      if (!teamRow) return null;

      await tx.execute({
        sql: `DELETE FROM watch_items WHERE id = ?`,
        args: [itemId],
      });

      const remainingRes = await tx.execute({
        sql: `SELECT id, status, position, created_at FROM watch_items WHERE team_id = ?`,
        args: [teamId],
      });
      const positionables = remainingRes.rows.map((r) => ({
        id: String(r.id),
        status: String(r.status) as WatchStatus,
        position:
          r.position !== null && r.position !== undefined
            ? Number(r.position)
            : null,
        createdAt: String(r.created_at),
      }));
      const prevPosMap = new Map(positionables.map((p) => [p.id, p.position]));
      const compacted = compactActivePositions(positionables);
      for (const entry of compacted) {
        if (prevPosMap.get(entry.id) !== entry.position) {
          await tx.execute({
            sql: `UPDATE watch_items SET position = ? WHERE id = ?`,
            args: [entry.position, entry.id],
          });
        }
      }

      const nextQueueVersion = Number(teamRow.queue_version) + 1;
      await tx.execute({
        sql: `UPDATE teams SET queue_version = ? WHERE id = ?`,
        args: [nextQueueVersion, teamId],
      });

      const country =
        countryQuery.country ??
        String(teamRow.preferred_country || deps.defaultCountry);
      const items = await getHydratedWatchItems(tx, teamId, country);

      return {
        teamId,
        items,
        queueVersion: nextQueueVersion,
      };
    });

    if (!result) {
      return c.json({ error: 'Watch item not found', code: 'NOT_FOUND' }, 404);
    }

    deps.hub.emit({
      type: 'watchlist_changed',
      teamId: result.teamId,
      queueVersion: result.queueVersion,
      actorId: user.id,
      timestamp: deps.clock.nowIso(),
    });

    return c.json({
      deletedId: itemId,
      items: result.items,
      queueVersion: result.queueVersion,
    });
  });

  return router;
}
