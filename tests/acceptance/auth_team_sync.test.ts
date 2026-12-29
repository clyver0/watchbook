import {
  AcceptInviteResponseSchema,
  AuthMeResponseSchema,
  SyncEventSchema,
  SyncTicketResponseSchema,
  TeamResponseSchema,
  VersionConflictResponseSchema,
} from '@watchbook/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addWatchItem,
  createInvite,
  createMemoryContext,
  createTeam,
  deleteWatchItem,
  FakeClock,
  getWatchlist,
  loginUser,
  patchWatchItem,
  registerUser,
  reorderWatchlist,
  requestJson,
  type TestAppContext,
} from './helpers.js';

async function readNextSseDataEvent(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs = 3000,
): Promise<{ event?: string; data: unknown }> {
  const decoder = new TextDecoder();
  let buffer = '';

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        throw new Error('SSE stream closed before receiving event');
      }
      buffer += decoder.decode(value, { stream: true });

      // Split complete SSE frames separated by blank line (\n\n or \r\n\r\n)
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const lines = frame.split(/\r?\n/);
        let eventName: string | undefined;
        const dataLines: string[] = [];

        for (const line of lines) {
          if (!line || line.startsWith(':')) continue; // skip keepalive comments
          if (line.startsWith('event:')) {
            eventName = line.slice('event:'.length).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice('data:'.length).trim());
          }
        }

        if (dataLines.length > 0) {
          return {
            event: eventName,
            data: JSON.parse(dataLines.join('\n')) as unknown,
          };
        }
      }
    }
  })();

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms waiting for SSE event`)), timeoutMs);
  });

  return Promise.race([readPromise, timeoutPromise]);
}

describe('R2 Acceptance — Auth, Team Invites, IDOR Protection, Conflicts & SSE Sync', () => {
  const contexts: TestAppContext[] = [];

  afterEach(async () => {
    while (contexts.length > 0) {
      await contexts.pop()?.close();
    }
  });

  it('registers users without orphan solo teams, validates invite lifecycle & idempotency, and returns deterministic current team', async () => {
    const clock = new FakeClock('2026-12-28T10:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    // Register User A & User B -> zero orphan solo teams
    const userA = await registerUser(ctx.app, {
      email: 'userA@example.com',
      password: 'password-A',
      displayName: 'User A',
    });
    expect(userA.teams).toEqual([]);

    const meA = await requestJson(ctx.app, 'GET', '/api/auth/me', {
      token: userA.token,
    });
    expect(meA.status).toBe(200);
    expect(AuthMeResponseSchema.parse(meA.data).teams).toEqual([]);

    const noTeamRes = await requestJson<{ code?: string }>(
      ctx.app,
      'GET',
      '/api/teams/current',
      { token: userA.token },
    );
    expect(noTeamRes.status).toBe(404);
    expect(noTeamRes.data.code).toBe('NO_TEAM');

    // Duplicate email (case-insensitive) -> 409
    const dupEmail = await requestJson(ctx.app, 'POST', '/api/auth/register', {
      body: {
        email: 'USERA@example.com',
        password: 'password-dup',
        displayName: 'Dup',
      },
    });
    expect(dupEmail.status).toBe(409);

    const userB = await registerUser(ctx.app, {
      email: 'userB@example.com',
      password: 'password-B',
      displayName: 'User B',
    });
    expect(userB.teams).toEqual([]);

    const userC = await registerUser(ctx.app, {
      email: 'userC@example.com',
      password: 'password-C',
      displayName: 'User C',
    });

    // Wrong password login -> 401
    const badLogin = await requestJson(ctx.app, 'POST', '/api/auth/login', {
      body: { email: 'userB@example.com', password: 'wrong-password' },
    });
    expect(badLogin.status).toBe(401);

    // User B had an older personal team created earlier; joining User A's team later must still land on User A's team
    const olderTeamB = await createTeam(ctx.app, userB.token, {
      name: 'Old Solo Space',
      preferredCountry: 'BR',
    });

    clock.advanceHours(1);
    const teamA = await createTeam(ctx.app, userA.token, {
      name: 'Couple Watchbook',
      preferredCountry: 'BR',
    });
    expect(teamA.members).toHaveLength(1);
    expect(teamA.members[0]?.role).toBe('owner');

    // Invalid invite code -> 404 without mutating membership
    const invalidInvite = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: userB.token,
        body: { code: 'NONEXISTENT-CODE' },
      },
    );
    expect(invalidInvite.status).toBe(404);

    // Expired invite code -> 410 without mutating membership
    const shortInvite = await createInvite(ctx.app, userA.token, {
      teamId: teamA.id,
      expiresInHours: 1,
    });
    clock.advanceHours(2);
    const expiredAccept = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: userB.token,
        body: { code: shortInvite.code },
      },
    );
    expect(expiredAccept.status).toBe(410);

    // Revoked invite code -> 410 without mutating membership
    const revokedInvite = await createInvite(ctx.app, userA.token, {
      teamId: teamA.id,
      expiresInHours: 24,
    });
    await ctx.db.execute({
      sql: 'UPDATE team_invites SET revoked_at = ? WHERE code = ?',
      args: [clock.nowIso(), revokedInvite.code],
    });
    const revokedAccept = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: userB.token,
        body: { code: revokedInvite.code },
      },
    );
    expect(revokedAccept.status).toBe(410);

    // Valid invite acceptance by User B -> 200
    const validInvite = await createInvite(ctx.app, userA.token, {
      teamId: teamA.id,
      expiresInHours: 48,
    });
    clock.advanceMs(60_000);
    const acceptB = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: userB.token,
        body: { code: validInvite.code },
      },
    );
    expect(acceptB.status).toBe(200);
    const acceptedTeam = AcceptInviteResponseSchema.parse(acceptB.data);
    expect(acceptedTeam.team.id).toBe(teamA.id);
    expect(acceptedTeam.team.members.map((m) => m.userId).sort()).toEqual(
      [userA.user.id, userB.user.id].sort(),
    );

    // Duplicate accept by existing member (User B) -> idempotent 200
    const dupAcceptB = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: userB.token,
        body: { code: validInvite.code },
      },
    );
    expect(dupAcceptB.status).toBe(200);
    const dupParsed = AcceptInviteResponseSchema.parse(dupAcceptB.data);
    expect(dupParsed.alreadyMember).toBe(true);
    expect(dupParsed.team.members).toHaveLength(2);

    // Already-used invite code attempted by User C -> 409 without mutating membership
    const acceptUsedC = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: userC.token,
        body: { code: validInvite.code },
      },
    );
    expect(acceptUsedC.status).toBe(409);

    // Across fresh logins, GET /api/teams/current deterministically resolves User A's shared team for User B
    const freshLoginB = await loginUser(ctx.app, {
      email: 'userB@example.com',
      password: 'password-B',
    });
    expect(freshLoginB.teams[0]?.id).toBe(teamA.id);

    const currentB = await requestJson(ctx.app, 'GET', '/api/teams/current', {
      token: freshLoginB.token,
    });
    expect(currentB.status).toBe(200);
    expect(TeamResponseSchema.parse(currentB.data).team.id).toBe(teamA.id);

    // Explicit teamId query works for member's other team, and returns 403 if non-member
    const explicitOld = await requestJson(
      ctx.app,
      'GET',
      `/api/teams/current?teamId=${olderTeamB.id}`,
      { token: freshLoginB.token },
    );
    expect(explicitOld.status).toBe(200);
    expect(TeamResponseSchema.parse(explicitOld.data).team.id).toBe(olderTeamB.id);

    const explicitOutsider = await requestJson(
      ctx.app,
      'GET',
      `/api/teams/current?teamId=${teamA.id}`,
      { token: userC.token },
    );
    expect(explicitOutsider.status).toBe(403);
  });

  it('enforces auth & IDOR boundaries, two-user state sync, 409 conflict recovery, and SSE sync stream', async () => {
    const clock = new FakeClock('2026-12-28T14:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    const userA = await registerUser(ctx.app, {
      email: 'partner1@example.com',
      password: 'password-1',
      displayName: 'Partner 1',
    });
    const userB = await registerUser(ctx.app, {
      email: 'partner2@example.com',
      password: 'password-2',
      displayName: 'Partner 2',
    });
    const outsiderC = await registerUser(ctx.app, {
      email: 'outsider@example.com',
      password: 'password-3',
      displayName: 'Outsider',
    });

    const team = await createTeam(ctx.app, userA.token, {
      name: 'Shared Agenda',
      preferredCountry: 'BR',
    });
    const invite = await createInvite(ctx.app, userA.token, { teamId: team.id });
    const joinRes = await requestJson(ctx.app, 'POST', '/api/teams/invites/accept', {
      token: userB.token,
      body: { code: invite.code },
    });
    expect(joinRes.status).toBe(200);

    // Missing/invalid token -> 401
    const unauth = await requestJson(
      ctx.app,
      'GET',
      `/api/watchlist?teamId=${team.id}`,
    );
    expect(unauth.status).toBe(401);

    // User A adds two items
    const item1 = (
      await addWatchItem(ctx.app, userA.token, {
        teamId: team.id,
        mediaType: 'series',
        title: 'Severance',
        year: 2022,
        externalIds: { imdbId: 'tt11280740' },
      })
    ).item;
    const item2 = (
      await addWatchItem(ctx.app, userA.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Arrival',
        year: 2016,
        externalIds: { imdbId: 'tt2543164' },
      })
    ).item;

    // IDOR protection: Outsider C receives 403 across all team/item endpoints
    const outsiderWatchlist = await requestJson(
      ctx.app,
      'GET',
      `/api/watchlist?teamId=${team.id}`,
      { token: outsiderC.token },
    );
    expect(outsiderWatchlist.status).toBe(403);

    const outsiderAdd = await requestJson(ctx.app, 'POST', '/api/watchlist', {
      token: outsiderC.token,
      body: { teamId: team.id, mediaType: 'movie', title: 'Hijack' },
    });
    expect(outsiderAdd.status).toBe(403);

    const outsiderReorder = await reorderWatchlist(ctx.app, outsiderC.token, {
      teamId: team.id,
      itemId: item2.id,
      toPosition: 0,
    });
    expect(outsiderReorder.status).toBe(403);

    const outsiderPatch = await patchWatchItem(
      ctx.app,
      outsiderC.token,
      item1.id,
      { notes: 'Hacked note' },
    );
    expect(outsiderPatch.status).toBe(403);

    const outsiderDelete = await deleteWatchItem(
      ctx.app,
      outsiderC.token,
      item1.id,
    );
    expect(outsiderDelete.status).toBe(403);

    const outsiderTicket = await requestJson(
      ctx.app,
      'POST',
      '/api/sync/ticket',
      {
        token: outsiderC.token,
        body: { teamId: team.id },
      },
    );
    expect(outsiderTicket.status).toBe(403);

    const missingItemPatch = await patchWatchItem(
      ctx.app,
      userA.token,
      'nonexistent-item-id',
      { notes: 'Missing' },
    );
    expect(missingItemPatch.status).toBe(404);

    // User B sees User A's items + conditional polling check
    const listB1 = await getWatchlist(ctx.app, userB.token, team.id);
    expect(listB1.items.map((i) => [i.title, i.position])).toEqual([
      ['Severance', 0],
      ['Arrival', 1],
    ]);

    const unchangedRes = await getWatchlist(ctx.app, userB.token, team.id, {
      ifVersionAfter: listB1.queueVersion,
    });
    expect(unchangedRes.unchanged).toBe(true);
    expect(unchangedRes.items).toEqual([]);

    // User A reorders Arrival to position 0 (bumps queueVersion)
    const reorderA = await reorderWatchlist(ctx.app, userA.token, {
      teamId: team.id,
      itemId: item2.id,
      toPosition: 0,
      expectedQueueVersion: listB1.queueVersion,
    });
    expect(reorderA.status).toBe(200);

    // User B attempts reorder with STALE expectedQueueVersion -> 409 VERSION_CONFLICT with latest state
    const staleReorderB = await reorderWatchlist(ctx.app, userB.token, {
      teamId: team.id,
      itemId: item1.id,
      toPosition: 0,
      expectedQueueVersion: listB1.queueVersion,
    });
    expect(staleReorderB.status).toBe(409);
    const reorderConflict = VersionConflictResponseSchema.parse(
      staleReorderB.data,
    );
    expect(reorderConflict.code).toBe('VERSION_CONFLICT');
    expect(reorderConflict.queueVersion).toBeGreaterThan(listB1.queueVersion);
    expect(reorderConflict.items?.map((i) => i.title)).toEqual([
      'Arrival',
      'Severance',
    ]);

    // User A edits item1 (bumps item1.version), then User B sends stale expectedItemVersion -> 409 VERSION_CONFLICT
    const editA = await patchWatchItem(ctx.app, userA.token, item1.id, {
      notes: 'Partner 1 updated note',
      expectedItemVersion: item1.version,
    });
    expect(editA.status).toBe(200);

    const staleEditB = await patchWatchItem(ctx.app, userB.token, item1.id, {
      notes: 'Partner 2 stale overwrite',
      expectedItemVersion: item1.version,
    });
    expect(staleEditB.status).toBe(409);
    const itemConflict = VersionConflictResponseSchema.parse(staleEditB.data);
    expect(itemConflict.code).toBe('VERSION_CONFLICT');
    expect(itemConflict.item?.notes).toBe('Partner 1 updated note');

    // SSE ticket + stream verification
    const invalidStream = await ctx.app.request(
      '/api/sync/stream?ticket=invalid-ticket',
      { method: 'GET' },
    );
    expect(invalidStream.status).toBe(401);

    const ticketRes = await requestJson(ctx.app, 'POST', '/api/sync/ticket', {
      token: userB.token,
      body: { teamId: team.id },
    });
    expect(ticketRes.status).toBe(200);
    const { ticket } = SyncTicketResponseSchema.parse(ticketRes.data);

    const streamRes = await ctx.app.request(
      `/api/sync/stream?ticket=${encodeURIComponent(ticket)}`,
      { method: 'GET' },
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');
    expect(streamRes.body).toBeTruthy();

    // Ticket is single-use: reusing it must fail with 401
    const reusedStreamRes = await ctx.app.request(
      `/api/sync/stream?ticket=${encodeURIComponent(ticket)}`,
      { method: 'GET' },
    );
    expect(reusedStreamRes.status).toBe(401);

    const reader = streamRes.body!.getReader();
    try {
      // User A mutates watchlist -> User B receives watchlist_changed SSE event
      const addedByA = await addWatchItem(ctx.app, userA.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Past Lives',
        year: 2023,
      });

      const sseMsg = await readNextSseDataEvent(reader);
      const syncEvent = SyncEventSchema.parse(sseMsg.data);
      expect(syncEvent.type).toBe('watchlist_changed');
      expect(syncEvent.teamId).toBe(team.id);
      expect(syncEvent.actorId).toBe(userA.user.id);
      expect(syncEvent.queueVersion).toBe(addedByA.queueVersion);
    } finally {
      await reader.cancel();
    }
  });
});
