import type { DbClient } from '../db/types.js';
import {
  LoginRequestSchema,
  RegisterRequestSchema,
  type TeamSummary,
  type User,
} from '@watchbook/shared';
import { Hono } from 'hono';
import { signAuthToken } from '../auth/jwt.js';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import type { Clock } from '../clock.js';
import {
  getTeamSummary,
  getUserTeams,
  mapUserRow,
  setUserLastActiveTeam,
  withWriteTransaction,
} from '../db/helpers.js';
import { parseJsonBody } from './validation.js';

function resolveUserWithActiveTeam(user: User, teams: TeamSummary[]): User {
  const hasValidActive =
    Boolean(user.lastActiveTeamId) &&
    teams.some((t) => t.id === user.lastActiveTeamId);
  return {
    ...user,
    lastActiveTeamId: hasValidActive
      ? (user.lastActiveTeamId ?? null)
      : (teams[0]?.id ?? null),
  };
}

export function createAuthRoutes(deps: {
  db: DbClient;
  clock: Clock;
  jwtSecret: string;
  defaultCountry: string;
}): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(deps.db, deps.jwtSecret);

  router.post('/register', async (c) => {
    const parsed = await parseJsonBody(c, RegisterRequestSchema);
    if (parsed.error) return parsed.error;

    const email = parsed.data.email.trim().toLowerCase();
    const displayName = parsed.data.displayName.trim();
    const personalListName =
      parsed.data.personalListName?.trim() || 'Minha Lista';
    const preferredCountry =
      parsed.data.preferredCountry ?? deps.defaultCountry;
    const passwordHash = await hashPassword(parsed.data.password);

    const existing = await deps.db.execute({
      sql: `SELECT id FROM users WHERE email = ? LIMIT 1`,
      args: [email],
    });
    if (existing.rows.length > 0) {
      return c.json(
        { error: 'Email already registered', code: 'EMAIL_EXISTS' },
        409,
      );
    }

    const userId = crypto.randomUUID();
    const personalTeamId = crypto.randomUUID();
    const createdAt = deps.clock.nowIso();

    let personalTeam: TeamSummary | null = null;
    try {
      personalTeam = await withWriteTransaction(deps.db, async (tx) => {
        await tx.execute({
          sql: `INSERT INTO users (id, email, display_name, password_hash, created_at)
                VALUES (?, ?, ?, ?, ?)`,
          args: [userId, email, displayName, passwordHash, createdAt],
        });

        await tx.execute({
          sql: `INSERT INTO teams (id, name, kind, preferred_country, queue_version, created_by, created_at)
                VALUES (?, ?, 'personal', ?, 1, ?, ?)`,
          args: [
            personalTeamId,
            personalListName,
            preferredCountry,
            userId,
            createdAt,
          ],
        });

        await tx.execute({
          sql: `INSERT INTO team_members (team_id, user_id, role, joined_at)
                VALUES (?, ?, 'owner', ?)`,
          args: [personalTeamId, userId, createdAt],
        });

        await setUserLastActiveTeam(tx, userId, personalTeamId);

        return getTeamSummary(tx, personalTeamId);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('unique')) {
        return c.json(
          { error: 'Email already registered', code: 'EMAIL_EXISTS' },
          409,
        );
      }
      throw err;
    }

    const user: User = {
      id: userId,
      email,
      displayName,
      lastActiveTeamId: personalTeamId,
      createdAt,
    };
    const token = await signAuthToken({ userId, email }, deps.jwtSecret);
    return c.json(
      { token, user, teams: personalTeam ? [personalTeam] : [] },
      201,
    );
  });

  router.post('/login', async (c) => {
    const parsed = await parseJsonBody(c, LoginRequestSchema);
    if (parsed.error) return parsed.error;

    const email = parsed.data.email.trim().toLowerCase();
    const res = await deps.db.execute({
      sql: `SELECT id, email, display_name, password_hash, last_active_team_id, created_at
            FROM users WHERE email = ? LIMIT 1`,
      args: [email],
    });
    const row = res.rows[0];
    if (
      !row ||
      !(await verifyPassword(parsed.data.password, String(row.password_hash)))
    ) {
      return c.json(
        { error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' },
        401,
      );
    }

    const rawUser = mapUserRow(row);
    const teams = await getUserTeams(deps.db, rawUser.id);
    const user = resolveUserWithActiveTeam(rawUser, teams);
    const token = await signAuthToken(
      { userId: user.id, email: user.email },
      deps.jwtSecret,
    );

    return c.json({ token, user, teams });
  });

  router.get('/me', requireAuth, async (c) => {
    const rawUser = c.get('user');
    const teams = await getUserTeams(deps.db, rawUser.id);
    const user = resolveUserWithActiveTeam(rawUser, teams);
    return c.json({ user, teams });
  });

  return router;
}
