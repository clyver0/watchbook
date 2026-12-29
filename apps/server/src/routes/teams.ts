import {
  AcceptInviteRequestSchema,
  CreateInviteRequestSchema,
  CreateTeamRequestSchema,
  UpdateSchedulePrefsRequestSchema,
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
  withWriteTransaction,
} from '../db/helpers.js';
import type { DbClient } from '../db/types.js';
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

    const latestRes = await deps.db.execute({
      sql: `SELECT team_id FROM team_members WHERE user_id = ? ORDER BY joined_at DESC LIMIT 1`,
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
    const preferredCountry =
      parsed.data.preferredCountry ?? deps.defaultCountry;

    const team = await withWriteTransaction(deps.db, async (tx) => {
      await tx.execute({
        sql: `INSERT INTO teams (id, name, preferred_country, queue_version, created_by, created_at)
              VALUES (?, ?, ?, 1, ?, ?)`,
        args: [teamId, parsed.data.name, preferredCountry, user.id, nowIso],
      });

      await tx.execute({
        sql: `INSERT INTO team_members (team_id, user_id, role, joined_at)
              VALUES (?, ?, 'owner', ?)`,
        args: [teamId, user.id, nowIso],
      });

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

        if (
          invite.accepted_by !== null &&
          invite.accepted_by !== undefined &&
          String(invite.accepted_by) !== user.id
        ) {
          return {
            status: 409,
            error: 'Invite was already accepted by another user',
            code: 'INVITE_ALREADY_USED',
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

  return router;
}
