import type { User } from '@watchbook/shared';
import type { Context, MiddlewareHandler } from 'hono';
import { isTeamMember, mapUserRow } from '../db/helpers.js';
import type { DbClient, DbRow } from '../db/types.js';
import { verifyAuthToken } from './jwt.js';

export interface AppVariables {
  user: User;
}

export type AppEnv = {
  Variables: AppVariables;
};

export function createRequireAuth(
  db: DbClient,
  jwtSecret: string,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }

    const verified = await verifyAuthToken(token, jwtSecret);
    if (!verified) {
      return c.json({ error: 'Invalid or expired token', code: 'UNAUTHORIZED' }, 401);
    }

    const userRes = await db.execute({
      sql: `SELECT id, email, display_name, last_active_team_id, created_at FROM users WHERE id = ? LIMIT 1`,
      args: [verified.userId],
    });
    const userRow = userRes.rows[0];
    if (!userRow) {
      return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }

    c.set('user', mapUserRow(userRow));
    await next();
  };
}

export async function ensureTeamMember(
  c: Context<AppEnv>,
  db: DbClient,
  teamId: string,
  userId: string,
): Promise<Response | null> {
  const member = await isTeamMember(db, teamId, userId);
  if (!member) {
    return c.json({ error: 'Forbidden', code: 'FORBIDDEN' }, 403);
  }
  return null;
}

export async function loadItemWithIdorCheck(
  c: Context<AppEnv>,
  db: DbClient,
  itemId: string,
  userId: string,
): Promise<{ row: DbRow; error?: never } | { row?: never; error: Response }> {
  const res = await db.execute({
    sql: `SELECT * FROM watch_items WHERE id = ? LIMIT 1`,
    args: [itemId],
  });
  const row = res.rows[0];
  if (!row) {
    return { error: c.json({ error: 'Watch item not found', code: 'NOT_FOUND' }, 404) };
  }

  const teamId = String(row.team_id);
  const member = await isTeamMember(db, teamId, userId);
  if (!member) {
    return { error: c.json({ error: 'Forbidden', code: 'FORBIDDEN' }, 403) };
  }

  return { row };
}
