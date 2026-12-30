import {
  AcceptInviteResponseSchema,
  SyncEventSchema,
  SyncTicketResponseSchema,
  VersionConflictResponseSchema,
} from '@watchbook/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addWatchItem,
  createFileContext,
  createInvite,
  createMemoryContext,
  createTeam,
  createTempDbFile,
  deleteWatchItem,
  FakeClock,
  getWatchlist,
  patchWatchItem,
  registerUser,
  reorderWatchlist,
  requestJson,
  type TestAppContext,
} from './helpers.js';

describe('Challenger Regressions — Concurrency, Edge Cases & Security Boundaries', () => {
  const contexts: TestAppContext[] = [];
  const cleanups: Array<() => void> = [];

  afterEach(async () => {
    while (contexts.length > 0) {
      await contexts.pop()?.close();
    }
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('handles concurrent item additions from two partners without duplicate positions or SQLITE_BUSY', async () => {
    const tmp = createTempDbFile();
    cleanups.push(tmp.cleanup);

    const clock = new FakeClock('2026-12-28T10:00:00.000Z');
    const ctx = await createFileContext(tmp.dbPath, { clock });
    contexts.push(ctx);

    const userA = await registerUser(ctx.app, {
      email: 'concurrentA@example.com',
      password: 'password-A',
      displayName: 'Partner A',
    });
    const userB = await registerUser(ctx.app, {
      email: 'concurrentB@example.com',
      password: 'password-B',
      displayName: 'Partner B',
    });

    const team = await createTeam(ctx.app, userA.token, {
      name: 'Concurrent Queue',
      preferredCountry: 'BR',
    });
    const invite = await createInvite(ctx.app, userA.token, { teamId: team.id });
    const joinRes = await requestJson(ctx.app, 'POST', '/api/teams/invites/accept', {
      token: userB.token,
      body: { code: invite.code },
    });
    expect(joinRes.status).toBe(200);

    // Fire 6 concurrent POST /api/watchlist calls across both partners
    const adds = await Promise.all([
      requestJson(ctx.app, 'POST', '/api/watchlist', {
        token: userA.token,
        body: { teamId: team.id, mediaType: 'movie', title: 'Concurrent Movie 1' },
      }),
      requestJson(ctx.app, 'POST', '/api/watchlist', {
        token: userB.token,
        body: { teamId: team.id, mediaType: 'series', title: 'Concurrent Series 2' },
      }),
      requestJson(ctx.app, 'POST', '/api/watchlist', {
        token: userA.token,
        body: { teamId: team.id, mediaType: 'movie', title: 'Concurrent Movie 3' },
      }),
      requestJson(ctx.app, 'POST', '/api/watchlist', {
        token: userB.token,
        body: { teamId: team.id, mediaType: 'series', title: 'Concurrent Series 4' },
      }),
      requestJson(ctx.app, 'POST', '/api/watchlist', {
        token: userA.token,
        body: { teamId: team.id, mediaType: 'movie', title: 'Concurrent Movie 5' },
      }),
      requestJson(ctx.app, 'POST', '/api/watchlist', {
        token: userB.token,
        body: { teamId: team.id, mediaType: 'series', title: 'Concurrent Series 6' },
      }),
    ]);

    for (const res of adds) {
      expect(res.status).toBe(201);
    }

    const list = await getWatchlist(ctx.app, userA.token, team.id);
    expect(list.items).toHaveLength(6);
    const positions = list.items.map((item) => item.position);
    expect(positions).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(positions).size).toBe(6);
  });

  it('enforces optimistic concurrency on concurrent reorders and concurrent item edits', async () => {
    const clock = new FakeClock('2026-12-28T11:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    const userA = await registerUser(ctx.app, {
      email: 'raceA@example.com',
      password: 'password-A',
      displayName: 'Race A',
    });
    const userB = await registerUser(ctx.app, {
      email: 'raceB@example.com',
      password: 'password-B',
      displayName: 'Race B',
    });

    const team = await createTeam(ctx.app, userA.token, {
      name: 'Race Team',
      preferredCountry: 'BR',
    });
    const invite = await createInvite(ctx.app, userA.token, { teamId: team.id });
    await requestJson(ctx.app, 'POST', '/api/teams/invites/accept', {
      token: userB.token,
      body: { code: invite.code },
    });

    const item1 = (
      await addWatchItem(ctx.app, userA.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Alpha',
      })
    ).item;
    const item2 = (
      await addWatchItem(ctx.app, userA.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Beta',
      })
    ).item;
    const item3 = (
      await addWatchItem(ctx.app, userA.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Gamma',
      })
    ).item;

    const snapshot = await getWatchlist(ctx.app, userA.token, team.id);

    // Concurrent reorders with the same expectedQueueVersion
    const [r1, r2] = await Promise.all([
      reorderWatchlist(ctx.app, userA.token, {
        teamId: team.id,
        itemId: item3.id,
        toPosition: 0,
        expectedQueueVersion: snapshot.queueVersion,
      }),
      reorderWatchlist(ctx.app, userB.token, {
        teamId: team.id,
        itemId: item2.id,
        toPosition: 0,
        expectedQueueVersion: snapshot.queueVersion,
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const conflictRes = r1.status === 409 ? r1 : r2;
    const conflictBody = VersionConflictResponseSchema.parse(conflictRes.data);
    expect(conflictBody.code).toBe('VERSION_CONFLICT');

    // Verify queue positions remain dense 0..2 without corruption
    const afterReorder = await getWatchlist(ctx.app, userA.token, team.id);
    expect(afterReorder.items.map((i) => i.position)).toEqual([0, 1, 2]);
    expect(new Set(afterReorder.items.map((i) => i.id)).size).toBe(3);

    // Concurrent item edits with the same expectedItemVersion
    const targetItem = afterReorder.items.find((i) => i.id === item1.id)!;
    const [e1, e2] = await Promise.all([
      patchWatchItem(ctx.app, userA.token, item1.id, {
        notes: 'Note from A',
        expectedItemVersion: targetItem.version,
      }),
      patchWatchItem(ctx.app, userB.token, item1.id, {
        notes: 'Note from B',
        expectedItemVersion: targetItem.version,
      }),
    ]);

    expect([e1.status, e2.status].sort((a, b) => a - b)).toEqual([200, 409]);
  });

  it('allows only one winner when two different users concurrently accept the same single-use invite', async () => {
    const clock = new FakeClock('2026-12-28T12:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    const owner = await registerUser(ctx.app, {
      email: 'owner@example.com',
      password: 'password-owner',
      displayName: 'Owner',
    });
    const contender1 = await registerUser(ctx.app, {
      email: 'contender1@example.com',
      password: 'password-c1',
      displayName: 'Contender 1',
    });
    const contender2 = await registerUser(ctx.app, {
      email: 'contender2@example.com',
      password: 'password-c2',
      displayName: 'Contender 2',
    });

    const team = await createTeam(ctx.app, owner.token, {
      name: 'Multi Member Team',
      preferredCountry: 'BR',
    });
    const invite = await createInvite(ctx.app, owner.token, { teamId: team.id });

    const [res1, res2] = await Promise.all([
      requestJson(ctx.app, 'POST', '/api/teams/invites/accept', {
        token: contender1.token,
        body: { code: invite.code },
      }),
      requestJson(ctx.app, 'POST', '/api/teams/invites/accept', {
        token: contender2.token,
        body: { code: invite.code },
      }),
    ]);

    expect([res1.status, res2.status]).toEqual([200, 200]);

    const currentTeam = await requestJson(
      ctx.app,
      'GET',
      `/api/teams/current?teamId=${team.id}`,
      { token: owner.token },
    );
    expect(currentTeam.status).toBe(200);
    expect((currentTeam.data as { team: { members: unknown[] } }).team.members).toHaveLength(3);

    // Fill up to 50 members total and verify 51st is rejected with 409 TEAM_FULL
    const nowIso = clock.nowIso();
    for (let i = 4; i <= 50; i += 1) {
      const uid = `filler-user-${i}`;
      await ctx.db.execute({
        sql: `INSERT INTO users (id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, 'hash', ?)`,
        args: [uid, `filler${i}@example.com`, `Filler ${i}`, nowIso],
      });
      await ctx.db.execute({
        sql: `INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
        args: [team.id, uid, nowIso],
      });
    }

    const user51 = await registerUser(ctx.app, {
      email: 'member51@example.com',
      password: 'password-51',
      displayName: 'Member 51',
    });
    const fullRes = await requestJson(ctx.app, 'POST', '/api/teams/invites/accept', {
      token: user51.token,
      body: { code: invite.code },
    });
    expect(fullRes.status).toBe(409);
    expect((fullRes.data as { code?: string }).code).toBe('TEAM_FULL');
  });

  it('validates boundary inputs, XSS/special strings, idempotent complete/reopen, and head deletion auto-advance', async () => {
    const clock = new FakeClock('2026-12-28T13:00:00.000Z');
    let upstreamCalledForSearch = false;
    const ctx = await createMemoryContext({
      clock,
      httpFetch: async (input) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url.includes('v3-cinemeta') || url.includes('tvmaze') || url.includes('imdb')) {
          upstreamCalledForSearch = true;
        }
        return new Response(JSON.stringify({ metas: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    contexts.push(ctx);

    const user = await registerUser(ctx.app, {
      email: 'edge@example.com',
      password: 'password-edge',
      displayName: 'Edge Tester',
    });
    const team = await createTeam(ctx.app, user.token, {
      name: 'Edge Queue',
      preferredCountry: 'BR',
    });

    // Empty & whitespace-only search query -> 200 [] without hitting upstream
    const emptySearch = await requestJson<{ query: string; results: unknown[] }>(
      ctx.app,
      'GET',
      '/api/media/search?q=',
      { token: user.token },
    );
    expect(emptySearch.status).toBe(200);
    expect(emptySearch.data.results).toEqual([]);

    const whitespaceSearch = await requestJson<{ query: string; results: unknown[] }>(
      ctx.app,
      'GET',
      '/api/media/search?q=%20%20%20',
      { token: user.token },
    );
    expect(whitespaceSearch.status).toBe(200);
    expect(whitespaceSearch.data.results).toEqual([]);
    expect(upstreamCalledForSearch).toBe(false);

    // Invalid media search type -> 400
    const badSearchType = await requestJson(
      ctx.app,
      'GET',
      '/api/media/search?q=matrix&type=podcast',
      { token: user.token },
    );
    expect(badSearchType.status).toBe(400);

    // Invalid clientToday format -> 400
    for (const badDate of ['2026/12/28', '28-12-2026', '2026-12-28T00:00:00Z', 'not-a-date']) {
      const badRefresh = await requestJson(
        ctx.app,
        'POST',
        '/api/watchlist/refresh-daily',
        {
          token: user.token,
          body: { teamId: team.id, clientToday: badDate },
        },
      );
      expect(badRefresh.status).toBe(400);
    }

    // XSS / SQL-like / Unicode / emoji strings in title & notes stored verbatim safely
    const weirdTitle = `<script>alert("xss")</script> ' OR 1=1 -- 🎬 日本語`;
    const weirdNotes = `<img src=x onerror=alert(1)> \n\t "quoted" & ampersand`;
    const item1 = (
      await addWatchItem(ctx.app, user.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: weirdTitle,
        notes: weirdNotes,
      })
    ).item;
    const item2 = (
      await addWatchItem(ctx.app, user.token, {
        teamId: team.id,
        mediaType: 'series',
        title: 'Second Up',
      })
    ).item;
    const item3 = (
      await addWatchItem(ctx.app, user.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Third Up',
      })
    ).item;

    expect(item1.title).toBe(weirdTitle);
    expect(item1.notes).toBe(weirdNotes);

    // Out-of-bounds toPosition (-1, activeCount, 999) -> 400
    for (const badPos of [-1, 3, 999]) {
      const badReorder = await reorderWatchlist(ctx.app, user.token, {
        teamId: team.id,
        itemId: item1.id,
        toPosition: badPos,
      });
      expect(badReorder.status).toBe(400);
    }

    // Reopening / patching an already active item preserves its queue position (does not jump to end)
    const patchActiveAsQueued = await patchWatchItem(
      ctx.app,
      user.token,
      item2.id,
      { status: 'queued', notes: 'Still at pos 1' },
    );
    expect(patchActiveAsQueued.status).toBe(200);
    const listAfterActivePatch = await getWatchlist(ctx.app, user.token, team.id);
    expect(
      listAfterActivePatch.items.map((i) => [i.id, i.position]),
    ).toEqual([
      [item1.id, 0],
      [item2.id, 1],
      [item3.id, 2],
    ]);

    // Deleting head item (position 0) auto-advances item2 -> position 0 and item3 -> position 1
    const delHead = await deleteWatchItem(ctx.app, user.token, item1.id);
    expect(delHead.status).toBe(200);
    const listAfterDeleteHead = await getWatchlist(ctx.app, user.token, team.id);
    expect(
      listAfterDeleteHead.items.map((i) => [i.id, i.position]),
    ).toEqual([
      [item2.id, 0],
      [item3.id, 1],
    ]);

    // Completing an item, then completing it again (already completed) preserves completedAt & null position
    const firstComplete = await patchWatchItem(
      ctx.app,
      user.token,
      item3.id,
      { status: 'completed', rating: 8 },
    );
    expect(firstComplete.status).toBe(200);
    const completedAtOriginal = (firstComplete.data as { item: { completedAt: string } })
      .item.completedAt;

    clock.advanceHours(5);
    const secondComplete = await patchWatchItem(
      ctx.app,
      user.token,
      item3.id,
      { status: 'completed', notes: 'Updated diary reflection', rating: 9 },
    );
    expect(secondComplete.status).toBe(200);
    const secondBody = secondComplete.data as {
      item: { position: number | null; completedAt: string; notes: string; rating: number };
    };
    expect(secondBody.item.position).toBeNull();
    expect(secondBody.item.completedAt).toBe(completedAtOriginal);
    expect(secondBody.item.notes).toBe('Updated diary reflection');
    expect(secondBody.item.rating).toBe(9);

    // Attempting to reorder a completed item -> 400
    const reorderCompleted = await reorderWatchlist(ctx.app, user.token, {
      teamId: team.id,
      itemId: item3.id,
      toPosition: 0,
    });
    expect(reorderCompleted.status).toBe(400);
  });

  it('enforces SSE single-use tickets, ticket expiration, and cross-team stream isolation', async () => {
    const clock = new FakeClock('2026-12-28T15:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    const userA = await registerUser(ctx.app, {
      email: 'sseA@example.com',
      password: 'password-A',
      displayName: 'SSE A',
    });
    const userB = await registerUser(ctx.app, {
      email: 'sseB@example.com',
      password: 'password-B',
      displayName: 'SSE B',
    });

    const teamA = await createTeam(ctx.app, userA.token, { name: 'Team A' });
    const teamB = await createTeam(ctx.app, userB.token, { name: 'Team B' });

    // Wrong-team SSE ticket attempt -> 403
    const wrongTeamTicket = await requestJson(ctx.app, 'POST', '/api/sync/ticket', {
      token: userA.token,
      body: { teamId: teamB.id },
    });
    expect(wrongTeamTicket.status).toBe(403);

    // Expired ticket -> 401
    const expTicketRes = await requestJson(ctx.app, 'POST', '/api/sync/ticket', {
      token: userA.token,
      body: { teamId: teamA.id },
    });
    expect(expTicketRes.status).toBe(200);
    const { ticket: expTicket } = SyncTicketResponseSchema.parse(expTicketRes.data);
    clock.advanceMs(31_000);
    const expiredStream = await ctx.app.request(
      `/api/sync/stream?ticket=${encodeURIComponent(expTicket)}`,
    );
    expect(expiredStream.status).toBe(401);

    // Valid ticket: first stream 200, second reuse 401
    const validTicketRes = await requestJson(ctx.app, 'POST', '/api/sync/ticket', {
      token: userA.token,
      body: { teamId: teamA.id },
    });
    expect(validTicketRes.status).toBe(200);
    const { ticket } = SyncTicketResponseSchema.parse(validTicketRes.data);

    const streamA = await ctx.app.request(
      `/api/sync/stream?ticket=${encodeURIComponent(ticket)}`,
    );
    expect(streamA.status).toBe(200);

    const reuseAttempt = await ctx.app.request(
      `/api/sync/stream?ticket=${encodeURIComponent(ticket)}`,
    );
    expect(reuseAttempt.status).toBe(401);

    // Stream isolation: Team B mutation must NOT appear on Team A's stream; Team A mutation MUST appear
    const reader = streamA.body!.getReader();
    const decoder = new TextDecoder();
    try {
      await addWatchItem(ctx.app, userB.token, {
        teamId: teamB.id,
        mediaType: 'movie',
        title: 'Team B Secret Movie',
      });

      const addedA = await addWatchItem(ctx.app, userA.token, {
        teamId: teamA.id,
        mediaType: 'movie',
        title: 'Team A Visible Movie',
      });

      let buffer = '';
      let receivedEvent: ReturnType<typeof SyncEventSchema.parse> | null = null;
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline && !receivedEvent) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          for (const line of frame.split(/\r?\n/)) {
            if (line.startsWith('data:')) {
              receivedEvent = SyncEventSchema.parse(
                JSON.parse(line.slice('data:'.length).trim()),
              );
            }
          }
        }
      }

      expect(receivedEvent).not.toBeNull();
      expect(receivedEvent!.teamId).toBe(teamA.id);
      expect(receivedEvent!.queueVersion).toBe(addedA.queueVersion);
    } finally {
      await reader.cancel();
    }
  });
});
