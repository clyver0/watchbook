import {
  AcceptInviteRequestSchema,
  CreateInviteRequestSchema,
  CreateTeamRequestSchema,
  MAX_TEAM_MEMBERS,
  SetActiveTeamRequestSchema,
  UpdateSchedulePrefsRequestSchema,
  UpdateTeamRequestSchema,
  type TeamSummary,
} from '@watchbook/shared';
import { Hono } from 'hono';
import {
  createRequireAuth,
  ensureTeamMember,
  type AppEnv,
} from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import {
  getTeamSummary,
  getUserTeams,
  isTeamMember,
  setUserLastActiveTeam,
  withWriteTransaction,
} from '../db/helpers.js';
import type { DbClient, DbValue } from '../db/types.js';
import type { SyncHub } from '../sync/hub.js';
import { parseJsonBody } from './validation.js';

function generateInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out.toUpperCase();
}

export function createTeamsRoutes(deps: {
  db: DbClient;
  clock: Clock;
  jwtSecret: string;
  defaultCountry: string;
  hub: SyncHub;
}): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(deps.db, deps.jwtSecret);

  router.use('*', requireAuth);

  router.get('/', async (c) => {
    const user = c.get('user');
    const teams = await getUserTeams(deps.db, user.id);
    return c.json({ teams });
  });

  router.get('/current', async (c) => {
    const user = c.get('user');
    const explicitTeamId =
      c.req.query('teamId')?.trim() || c.req.header('X-Team-Id')?.trim();

    if (explicitTeamId) {
      const forbidden = await ensureTeamMember(
        c,
        deps.db,
        explicitTeamId,
        user.id,
      );
      if (forbidden) return forbidden;

      const team = await getTeamSummary(deps.db, explicitTeamId);
      if (!team) {
        return c.json({ error: 'Team not found', code: 'NO_TEAM' }, 404);
      }
      return c.json({ team });
    }

    if (user.lastActiveTeamId) {
      const stillMember = await isTeamMember(
        deps.db,
        user.lastActiveTeamId,
        user.id,
      );
      if (stillMember) {
        const activeTeam = await getTeamSummary(deps.db, user.lastActiveTeamId);
        if (activeTeam) {
          return c.json({ team: activeTeam });
        }
      }
    }

    const latestRes = await deps.db.execute({
      sql: `SELECT tm.team_id
            FROM team_members tm
            INNER JOIN teams t ON t.id = tm.team_id
            WHERE tm.user_id = ?
            ORDER BY CASE WHEN t.kind = 'personal' THEN 0 ELSE 1 END ASC, tm.joined_at ASC
            LIMIT 1`,
      args: [user.id],
    });
    const latestRow = latestRes.rows[0];
    if (!latestRow) {
      return c.json({ error: 'No team found', code: 'NO_TEAM' }, 404);
    }

    const team = await getTeamSummary(deps.db, String(latestRow.team_id));
    if (!team) {
      return c.json({ error: 'No team found', code: 'NO_TEAM' }, 404);
    }

    return c.json({ team });
  });

  router.post('/', async (c) => {
    const user = c.get('user');
    const parsed = await parseJsonBody(c, CreateTeamRequestSchema);
    if (parsed.error) return parsed.error;

    const teamId = crypto.randomUUID();
    const nowIso = deps.clock.nowIso();
    const kind = parsed.data.kind ?? 'custom';
    const iconUrl = parsed.data.iconUrl ?? null;
    const preferredCountry =
      parsed.data.preferredCountry ?? deps.defaultCountry;

    const team = await withWriteTransaction(deps.db, async (tx) => {
      await tx.execute({
        sql: `INSERT INTO teams (id, name, kind, icon_url, preferred_country, queue_version, created_by, created_at)
              VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        args: [
          teamId,
          parsed.data.name,
          kind,
          iconUrl,
          preferredCountry,
          user.id,
          nowIso,
        ],
      });

      await tx.execute({
        sql: `INSERT INTO team_members (team_id, user_id, role, joined_at)
              VALUES (?, ?, 'owner', ?)`,
        args: [teamId, user.id, nowIso],
      });

      await setUserLastActiveTeam(tx, user.id, teamId);

      return getTeamSummary(tx, teamId);
    });

    return c.json({ team }, 201);
  });

  router.post('/invites', async (c) => {
    const user = c.get('user');
    const parsed = await parseJsonBody(c, CreateInviteRequestSchema);
    if (parsed.error) return parsed.error;

    const forbidden = await ensureTeamMember(
      c,
      deps.db,
      parsed.data.teamId,
      user.id,
    );
    if (forbidden) return forbidden;

    const countRes = await deps.db.execute({
      sql: `SELECT COUNT(*) AS member_count FROM team_members WHERE team_id = ?`,
      args: [parsed.data.teamId],
    });
    const currentMemberCount = Number(countRes.rows[0]?.member_count ?? 0);
    if (currentMemberCount >= MAX_TEAM_MEMBERS) {
      return c.json(
        {
          error: `Group has reached the maximum of ${MAX_TEAM_MEMBERS} members`,
          code: 'TEAM_FULL',
        },
        409,
      );
    }

    const expiresInHours = parsed.data.expiresInHours ?? 72;
    const nowMs = deps.clock.nowMs();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(
      nowMs + expiresInHours * 3600 * 1000,
    ).toISOString();
    const inviteId = crypto.randomUUID();
    const code = generateInviteCode();

    await deps.db.execute({
      sql: `INSERT INTO team_invites (id, team_id, code, created_by, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [
        inviteId,
        parsed.data.teamId,
        code,
        user.id,
        expiresAt,
        createdAt,
      ],
    });

    return c.json(
      {
        invite: {
          code,
          expiresAt,
          teamId: parsed.data.teamId,
        },
      },
      201,
    );
  });

  router.post('/invites/accept', async (c) => {
    const user = c.get('user');
    const parsed = await parseJsonBody(c, AcceptInviteRequestSchema);
    if (parsed.error) return parsed.error;

    const code = parsed.data.code.trim().toUpperCase();

    type AcceptOutcome =
      | { status: 200; team: TeamSummary; alreadyMember: boolean }
      | { status: 404 | 409 | 410; error: string; code: string };

    const outcome = await withWriteTransaction<AcceptOutcome>(
      deps.db,
      async (tx) => {
        const invRes = await tx.execute({
          sql: `SELECT * FROM team_invites WHERE UPPER(code) = ? LIMIT 1`,
          args: [code],
        });
        const invite = invRes.rows[0];
        if (!invite) {
          return {
            status: 404,
            error: 'Invite not found',
            code: 'INVITE_NOT_FOUND',
          };
        }

        const teamId = String(invite.team_id);
        const alreadyMember = await isTeamMember(tx, teamId, user.id);
        if (alreadyMember) {
          const team = await getTeamSummary(tx, teamId);
          if (!team) {
            return {
              status: 404,
              error: 'Team not found',
              code: 'TEAM_NOT_FOUND',
            };
          }
          await setUserLastActiveTeam(tx, user.id, teamId);
          return { status: 200, team, alreadyMember: true };
        }

        if (invite.revoked_at !== null && invite.revoked_at !== undefined) {
          return {
            status: 410,
            error: 'Invite has been revoked',
            code: 'INVITE_REVOKED',
          };
        }

        const expiresAtMs = Date.parse(String(invite.expires_at));
        if (Number.isNaN(expiresAtMs) || expiresAtMs <= deps.clock.nowMs()) {
          return {
            status: 410,
            error: 'Invite has expired',
            code: 'INVITE_EXPIRED',
          };
        }

        const memberCountRes = await tx.execute({
          sql: `SELECT COUNT(*) AS member_count FROM team_members WHERE team_id = ?`,
          args: [teamId],
        });
        const memberCount = Number(memberCountRes.rows[0]?.member_count ?? 0);
        if (memberCount >= MAX_TEAM_MEMBERS) {
          return {
            status: 409,
            error: `Group has reached the maximum of ${MAX_TEAM_MEMBERS} members`,
            code: 'TEAM_FULL',
          };
        }

        const nowIso = deps.clock.nowIso();
        await tx.execute({
          sql: `INSERT INTO team_members (team_id, user_id, role, joined_at)
                VALUES (?, ?, 'member', ?)`,
          args: [teamId, user.id, nowIso],
        });

        await tx.execute({
          sql: `UPDATE team_invites
                SET accepted_by = ?, accepted_at = ?
                WHERE id = ?`,
          args: [user.id, nowIso, String(invite.id)],
        });

        await setUserLastActiveTeam(tx, user.id, teamId);

        const team = await getTeamSummary(tx, teamId);
        if (!team) {
          return {
            status: 404,
            error: 'Team not found',
            code: 'TEAM_NOT_FOUND',
          };
        }

        return { status: 200, team, alreadyMember: false };
      },
    );

    if (outcome.status !== 200) {
      return c.json(
        { error: outcome.error, code: outcome.code },
        outcome.status,
      );
    }

    if (!outcome.alreadyMember) {
      deps.hub.emit({
        type: 'team_changed',
        teamId: outcome.team.id,
        queueVersion: outcome.team.queueVersion,
        actorId: user.id,
        timestamp: deps.clock.nowIso(),
      });
    }

    return c.json({
      team: outcome.team,
      ...(outcome.alreadyMember ? { alreadyMember: true } : {}),
    });
  });

  router.patch('/active', async (c) => {
    const user = c.get('user');
    const parsed = await parseJsonBody(c, SetActiveTeamRequestSchema);
    if (parsed.error) return parsed.error;

    const forbidden = await ensureTeamMember(
      c,
      deps.db,
      parsed.data.teamId,
      user.id,
    );
    if (forbidden) return forbidden;

    const countRes = await deps.db.execute({
      sql: `SELECT COUNT(*) AS member_count FROM team_members WHERE team_id = ?`,
      args: [parsed.data.teamId],
    });
    const currentMemberCount = Number(countRes.rows[0]?.member_count ?? 0);
    if (currentMemberCount >= MAX_TEAM_MEMBERS) {
      return c.json(
        {
          error: `Group has reached the maximum of ${MAX_TEAM_MEMBERS} members`,
          code: 'TEAM_FULL',
        },
        409,
      );
    }

    const team = await getTeamSummary(deps.db, parsed.data.teamId);
    if (!team) {
      return c.json({ error: 'Team not found', code: 'TEAM_NOT_FOUND' }, 404);
    }

    await setUserLastActiveTeam(deps.db, user.id, parsed.data.teamId);

    return c.json({ activeTeamId: parsed.data.teamId, team });
  });

  router.patch('/schedule', async (c) => {
    const user = c.get('user');
    const parsed = await parseJsonBody(c, UpdateSchedulePrefsRequestSchema);
    if (parsed.error) return parsed.error;

    const forbidden = await ensureTeamMember(
      c,
      deps.db,
      parsed.data.teamId,
      user.id,
    );
    if (forbidden) return forbidden;

    const countRes = await deps.db.execute({
      sql: `SELECT COUNT(*) AS member_count FROM team_members WHERE team_id = ?`,
      args: [parsed.data.teamId],
    });
    const currentMemberCount = Number(countRes.rows[0]?.member_count ?? 0);
    if (currentMemberCount >= MAX_TEAM_MEMBERS) {
      return c.json(
        {
          error: `Group has reached the maximum of ${MAX_TEAM_MEMBERS} members`,
          code: 'TEAM_FULL',
        },
        409,
      );
    }

    const team = await withWriteTransaction(deps.db, async (tx) => {
      await tx.execute({
        sql: `UPDATE teams SET schedule_prefs_json = ? WHERE id = ?`,
        args: [
          JSON.stringify(parsed.data.schedulePrefs),
          parsed.data.teamId,
        ],
      });
      return getTeamSummary(tx, parsed.data.teamId);
    });

    if (!team) {
      return c.json({ error: 'Team not found', code: 'TEAM_NOT_FOUND' }, 404);
    }

    deps.hub.emit({
      type: 'team_changed',
      teamId: team.id,
      queueVersion: team.queueVersion,
      actorId: user.id,
      timestamp: deps.clock.nowIso(),
    });

    return c.json({ team });
  });

  router.patch('/:teamId', async (c) => {
    const user = c.get('user');
    const teamId = c.req.param('teamId');
    const parsed = await parseJsonBody(c, UpdateTeamRequestSchema);
    if (parsed.error) return parsed.error;

    const { name, kind, iconUrl, preferredCountry } = parsed.data;
    if (
      name === undefined &&
      kind === undefined &&
      iconUrl === undefined &&
      preferredCountry === undefined
    ) {
      return c.json(
        {
          error: 'At least one field must be provided',
          code: 'VALIDATION_ERROR',
        },
        400,
      );
    }

    const forbidden = await ensureTeamMember(c, deps.db, teamId, user.id);
    if (forbidden) return forbidden;

    const updates: string[] = [];
    const args: DbValue[] = [];
    if (name !== undefined) {
      updates.push('name = ?');
      args.push(name);
    }
    if (kind !== undefined) {
      updates.push('kind = ?');
      args.push(kind);
    }
    if (iconUrl !== undefined) {
      updates.push('icon_url = ?');
      args.push(iconUrl);
    }
    if (preferredCountry !== undefined) {
      updates.push('preferred_country = ?');
      args.push(preferredCountry);
    }
    args.push(teamId);

    const team = await withWriteTransaction(deps.db, async (tx) => {
      await tx.execute({
        sql: `UPDATE teams SET ${updates.join(', ')} WHERE id = ?`,
        args,
      });
      return getTeamSummary(tx, teamId);
    });

    if (!team) {
      return c.json({ error: 'Team not found', code: 'TEAM_NOT_FOUND' }, 404);
    }

    deps.hub.emit({
      type: 'team_changed',
      teamId: team.id,
      queueVersion: team.queueVersion,
      actorId: user.id,
      timestamp: deps.clock.nowIso(),
    });

    return c.json({ team });
  });

  router.delete('/:teamId', async (c) => {
    const user = c.get('user');
    const teamId = c.req.param('teamId');

    const forbidden = await ensureTeamMember(c, deps.db, teamId, user.id);
    if (forbidden) return forbidden;

    type DeleteOutcome =
      | {
          status: 200;
          deletedTeamId: string;
          activeTeamId: string | null;
          notifyQueueVersion: number;
        }
      | { status: 400 | 403; error: string; code: string };

    const outcome = await withWriteTransaction<DeleteOutcome>(
      deps.db,
      async (tx) => {
        const membershipsRes = await tx.execute({
          sql: `SELECT tm.team_id, tm.role, t.kind, t.queue_version
                FROM team_members tm
                INNER JOIN teams t ON t.id = tm.team_id
                WHERE tm.user_id = ?
                ORDER BY CASE WHEN t.kind = 'personal' THEN 0 ELSE 1 END ASC, tm.joined_at ASC`,
          args: [user.id],
        });

        if (membershipsRes.rows.length <= 1) {
          return {
            status: 400,
            error: 'Cannot remove your only list',
            code: 'CANNOT_DELETE_LAST_LIST',
          };
        }

        const targetRow = membershipsRes.rows.find(
          (r) => String(r.team_id) === teamId,
        );
        if (!targetRow) {
          return { status: 403, error: 'Forbidden', code: 'FORBIDDEN' };
        }

        const userRes = await tx.execute({
          sql: `SELECT last_active_team_id FROM users WHERE id = ? LIMIT 1`,
          args: [user.id],
        });
        const currentActiveTeamId = userRes.rows[0]?.last_active_team_id
          ? String(userRes.rows[0].last_active_team_id)
          : null;

        const role = String(targetRow.role);
        const notifyQueueVersion = Number(targetRow.queue_version);

        if (role === 'owner') {
          await tx.execute({
            sql: `DELETE FROM teams WHERE id = ?`,
            args: [teamId],
          });
          await tx.execute({
            sql: `UPDATE users SET last_active_team_id = NULL WHERE last_active_team_id = ? AND id != ?`,
            args: [teamId, user.id],
          });
        } else {
          await tx.execute({
            sql: `DELETE FROM team_members WHERE team_id = ? AND user_id = ?`,
            args: [teamId, user.id],
          });
        }

        const remaining = membershipsRes.rows.filter(
          (r) => String(r.team_id) !== teamId,
        );

        let nextActiveTeamId = currentActiveTeamId;
        if (
          !currentActiveTeamId ||
          currentActiveTeamId === teamId ||
          !remaining.some((r) => String(r.team_id) === currentActiveTeamId)
        ) {
          nextActiveTeamId = remaining[0]
            ? String(remaining[0].team_id)
            : null;
          await setUserLastActiveTeam(tx, user.id, nextActiveTeamId);
        }

        return {
          status: 200,
          deletedTeamId: teamId,
          activeTeamId: nextActiveTeamId,
          notifyQueueVersion,
        };
      },
    );

    if (outcome.status !== 200) {
      return c.json(
        { error: outcome.error, code: outcome.code },
        outcome.status,
      );
    }

    deps.hub.emit({
      type: 'team_changed',
      teamId,
      queueVersion: outcome.notifyQueueVersion,
      actorId: user.id,
      timestamp: deps.clock.nowIso(),
    });

    return c.json({
      deletedTeamId: outcome.deletedTeamId,
      activeTeamId: outcome.activeTeamId,
    });
  });

  return router;
}
