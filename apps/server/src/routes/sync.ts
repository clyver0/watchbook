import { SyncTicketRequestSchema } from '@watchbook/shared';
import { Hono } from 'hono';
import {
  createRequireAuth,
  ensureTeamMember,
  type AppEnv,
} from '../auth/middleware.js';
import type { DbClient } from '../db/types.js';
import type { SyncHub } from '../sync/hub.js';
import { parseJsonBody } from './validation.js';

export function createSyncRoutes(deps: {
  db: DbClient;
  jwtSecret: string;
  hub: SyncHub;
  enableSse?: boolean;
}): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(deps.db, deps.jwtSecret);
  const sseEnabled = deps.enableSse ?? true;

  router.post('/ticket', requireAuth, async (c) => {
    const user = c.get('user');
    const parsed = await parseJsonBody(c, SyncTicketRequestSchema);
    if (parsed.error) return parsed.error;

    const forbidden = await ensureTeamMember(
      c,
      deps.db,
      parsed.data.teamId,
      user.id,
    );
    if (forbidden) return forbidden;

    if (!sseEnabled) {
      return c.json(
        {
          error: 'SSE disabled on stateless edge; use polling sync',
          code: 'SSE_UNAVAILABLE',
        },
        501,
      );
    }

    const ticket = deps.hub.createTicket(user.id, parsed.data.teamId);
    return c.json(ticket);
  });

  router.get('/stream', async (c) => {
    if (!sseEnabled) {
      return c.json(
        {
          error: 'SSE disabled on stateless edge; use polling sync',
          code: 'SSE_UNAVAILABLE',
        },
        501,
      );
    }

    const ticket = c.req.query('ticket')?.trim();
    if (!ticket) {
      return c.json(
        { error: 'Missing sync ticket', code: 'INVALID_SYNC_TICKET' },
        401,
      );
    }

    const entry = deps.hub.consumeTicket(ticket);
    if (!entry) {
      return c.json(
        { error: 'Invalid or expired sync ticket', code: 'INVALID_SYNC_TICKET' },
        401,
      );
    }

    const stream = deps.hub.createSseStream(entry.teamId, c.req.raw.signal);
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  return router;
}
