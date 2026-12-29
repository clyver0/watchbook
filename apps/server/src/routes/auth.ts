import type { DbClient } from '../db/types.js';
import {
  LoginRequestSchema,
  RegisterRequestSchema,
} from '@watchbook/shared';
import { Hono } from 'hono';
import { signAuthToken } from '../auth/jwt.js';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import type { Clock } from '../clock.js';
import { getUserTeams, mapUserRow } from '../db/helpers.js';
import { parseJsonBody } from './validation.js';

export function createAuthRoutes(deps: {
  db: DbClient;
  clock: Clock;
  jwtSecret: string;
}): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(deps.db, deps.jwtSecret);

  router.post('/register', async (c) => {
    const parsed = await parseJsonBody(c, RegisterRequestSchema);
    if (parsed.error) return parsed.error;

    const email = parsed.data.email.trim().toLowerCase();
    const displayName = parsed.data.displayName.trim();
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
    const createdAt = deps.clock.nowIso();

    try {
      await deps.db.execute({
        sql: `INSERT INTO users (id, email, display_name, password_hash, created_at)
              VALUES (?, ?, ?, ?, ?)`,
        args: [userId, email, displayName, passwordHash, createdAt],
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

    const user = {
      id: userId,
      email,
      displayName,
      createdAt,
    };
    const token = await signAuthToken({ userId, email }, deps.jwtSecret);
    return c.json({ token, user, teams: [] }, 201);
  });

  router.post('/login', async (c) => {
    const parsed = await parseJsonBody(c, LoginRequestSchema);
    if (parsed.error) return parsed.error;

    const email = parsed.data.email.trim().toLowerCase();
    const res = await deps.db.execute({
      sql: `SELECT id, email, display_name, password_hash, created_at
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

    const user = mapUserRow(row);
    const teams = await getUserTeams(deps.db, user.id);
    const token = await signAuthToken(
      { userId: user.id, email: user.email },
      deps.jwtSecret,
    );

    return c.json({ token, user, teams });
  });

  router.get('/me', requireAuth, async (c) => {
    const user = c.get('user');
    const teams = await getUserTeams(deps.db, user.id);
    return c.json({ user, teams });
  });

  return router;
}
