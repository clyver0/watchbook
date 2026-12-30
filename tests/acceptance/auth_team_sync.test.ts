import {
  AcceptInviteResponseSchema,
  AuthMeResponseSchema,
  DeleteTeamResponseSchema,
  SetActiveTeamResponseSchema,
  SyncEventSchema,
  SyncTicketResponseSchema,
  TeamResponseSchema,
  TeamsListResponseSchema,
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

  it('registers users with an auto-created personal list, validates invite lifecycle & idempotency, and remembers last active team', async () => {
    const clock = new FakeClock('2026-12-28T10:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    // Register User A -> auto-creates personal list and sets lastActiveTeamId
    const userA = await registerUser(ctx.app, {
      email: 'userA@example.com',
      password: 'password-A',
      displayName: 'User A',
      personalListName: 'My Personal Queue',
    });
    expect(userA.teams).toHaveLength(1);
    const personalTeamA = userA.teams[0]!;
    expect(personalTeamA.kind).toBe('personal');
    expect(personalTeamA.name).toBe('My Personal Queue');
    expect(personalTeamA.members).toHaveLength(1);
    expect(personalTeamA.members[0]?.role).toBe('owner');
    expect(userA.user.lastActiveTeamId).toBe(personalTeamA.id);

    const meA = await requestJson(ctx.app, 'GET', '/api/auth/me', {
      token: userA.token,
    });
    expect(meA.status).toBe(200);
    const parsedMeA = AuthMeResponseSchema.parse(meA.data);
    expect(parsedMeA.teams).toHaveLength(1);
    expect(parsedMeA.teams[0]?.id).toBe(personalTeamA.id);
    expect(parsedMeA.user.lastActiveTeamId).toBe(personalTeamA.id);

    // First GET /api/teams/current returns the auto-created personal list immediately
    const initialCurrentA = await requestJson(
      ctx.app,
      'GET',
      '/api/teams/current',
      { token: userA.token },
    );
    expect(initialCurrentA.status).toBe(200);
    const parsedCurrentA = TeamResponseSchema.parse(initialCurrentA.data);
    expect(parsedCurrentA.team.id).toBe(personalTeamA.id);
    expect(parsedCurrentA.team.kind).toBe('personal');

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
    expect(userB.teams).toHaveLength(1);
    expect(userB.teams[0]?.kind).toBe('personal');
    expect(userB.user.lastActiveTeamId).toBe(userB.teams[0]?.id);

    const userC = await registerUser(ctx.app, {
      email: 'userC@example.com',
      password: 'password-C',
      displayName: 'User C',
    });
    expect(userC.teams).toHaveLength(1);
    expect(userC.teams[0]?.kind).toBe('personal');

    // Wrong password login -> 401
    const badLogin = await requestJson(ctx.app, 'POST', '/api/auth/login', {
      body: { email: 'userB@example.com', password: 'wrong-password' },
    });
    expect(badLogin.status).toBe(401);

    // User B creates an older custom list; joining User A's couple list later must switch lastActiveTeamId to User A's list
    const olderTeamB = await createTeam(ctx.app, userB.token, {
      name: 'Old Solo Space',
      kind: 'custom',
      preferredCountry: 'BR',
    });
    const currentBAfterCreate = await requestJson(
      ctx.app,
      'GET',
      '/api/teams/current',
      { token: userB.token },
    );
    expect(currentBAfterCreate.status).toBe(200);
    expect(TeamResponseSchema.parse(currentBAfterCreate.data).team.id).toBe(
      olderTeamB.id,
    );

    clock.advanceHours(1);
    const teamA = await createTeam(ctx.app, userA.token, {
      name: 'Couple Watchbook',
      kind: 'couple',
      preferredCountry: 'BR',
    });
    expect(teamA.kind).toBe('couple');
    expect(teamA.members).toHaveLength(1);
    expect(teamA.members[0]?.role).toBe('owner');

    // Creating a new team sets it as User A's active team
    const currentAAfterCreate = await requestJson(
      ctx.app,
      'GET',
      '/api/teams/current',
      { token: userA.token },
    );
    expect(currentAAfterCreate.status).toBe(200);
    expect(TeamResponseSchema.parse(currentAAfterCreate.data).team.id).toBe(
      teamA.id,
    );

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

    // Valid invite acceptance by User B -> 200 and remembers teamA as last active list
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

    // Reusable invite code accepted by User C -> 200 (groups support up to 50 members)
    const acceptUsedC = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: userC.token,
        body: { code: validInvite.code },
      },
    );
    expect(acceptUsedC.status).toBe(200);
    expect(AcceptInviteResponseSchema.parse(acceptUsedC.data).team.members).toHaveLength(3);

    // Across fresh logins, User B's personal list stays first in teams[], while lastActiveTeamId & GET /api/teams/current resolve teamA
    const freshLoginB = await loginUser(ctx.app, {
      email: 'userB@example.com',
      password: 'password-B',
    });
    expect(freshLoginB.teams[0]?.kind).toBe('personal');
    expect(freshLoginB.user.lastActiveTeamId).toBe(teamA.id);
    expect(freshLoginB.teams.map((t) => t.id)).toContain(teamA.id);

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
    expect(TeamResponseSchema.parse(explicitOld.data).team.id).toBe(
      olderTeamB.id,
    );

    const explicitOutsider = await requestJson(
      ctx.app,
      'GET',
      `/api/teams/current?teamId=${olderTeamB.id}`,
      { token: userC.token },
    );
    expect(explicitOutsider.status).toBe(403);
  });

  it('supports switching active list, persisting last active list across login, renaming/retyping lists, and leaving or deleting lists', async () => {
    const clock = new FakeClock('2026-12-28T11:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    const owner = await registerUser(ctx.app, {
      email: 'multi-owner@example.com',
      password: 'password-owner',
      displayName: 'Leo',
      personalListName: 'My List',
    });
    const personalOwner = owner.teams[0]!;
    expect(personalOwner.kind).toBe('personal');

    const member = await registerUser(ctx.app, {
      email: 'multi-member@example.com',
      password: 'password-member',
      displayName: 'Lívia',
      personalListName: 'Lívia List',
    });
    const personalMember = member.teams[0]!;

    const outsider = await registerUser(ctx.app, {
      email: 'multi-outsider@example.com',
      password: 'password-outsider',
      displayName: 'Outsider',
    });

    // Owner creates Couple and Friends lists
    clock.advanceMs(10_000);
    const coupleList = await createTeam(ctx.app, owner.token, {
      name: 'Leo & Lívia',
      kind: 'couple',
      preferredCountry: 'BR',
    });
    clock.advanceMs(10_000);
    const friendsList = await createTeam(ctx.app, owner.token, {
      name: 'Movie Night',
      kind: 'friends',
      preferredCountry: 'BR',
    });

    // Active list is currently friendsList (most recently created)
    const curr1 = await requestJson(ctx.app, 'GET', '/api/teams/current', {
      token: owner.token,
    });
    expect(TeamResponseSchema.parse(curr1.data).team.id).toBe(friendsList.id);

    // Switch active list via PATCH /api/teams/active to coupleList
    const switchToCouple = await requestJson(
      ctx.app,
      'PATCH',
      '/api/teams/active',
      {
        token: owner.token,
        body: { teamId: coupleList.id },
      },
    );
    expect(switchToCouple.status).toBe(200);
    const switchParsed = SetActiveTeamResponseSchema.parse(switchToCouple.data);
    expect(switchParsed.activeTeamId).toBe(coupleList.id);
    expect(switchParsed.team.id).toBe(coupleList.id);

    // Outsider cannot switch active list to owner's coupleList -> 403
    const outsiderSwitch = await requestJson(
      ctx.app,
      'PATCH',
      '/api/teams/active',
      {
        token: outsider.token,
        body: { teamId: coupleList.id },
      },
    );
    expect(outsiderSwitch.status).toBe(403);

    // Fresh login persists lastActiveTeamId === coupleList.id and GET /api/teams/current resumes coupleList
    const reloginOwner = await loginUser(ctx.app, {
      email: 'multi-owner@example.com',
      password: 'password-owner',
    });
    expect(reloginOwner.user.lastActiveTeamId).toBe(coupleList.id);
    expect(reloginOwner.teams.map((t) => [t.name, t.kind])).toEqual([
      ['My List', 'personal'],
      ['Leo & Lívia', 'couple'],
      ['Movie Night', 'friends'],
    ]);

    const currAfterLogin = await requestJson(
      ctx.app,
      'GET',
      '/api/teams/current',
      { token: reloginOwner.token },
    );
    expect(currAfterLogin.status).toBe(200);
    expect(TeamResponseSchema.parse(currAfterLogin.data).team.id).toBe(
      coupleList.id,
    );

    // Rename & change list kind via PATCH /api/teams/:teamId
    const emptyPatch = await requestJson(
      ctx.app,
      'PATCH',
      `/api/teams/${friendsList.id}`,
      {
        token: owner.token,
        body: {},
      },
    );
    expect(emptyPatch.status).toBe(400);

    const outsiderPatch = await requestJson(
      ctx.app,
      'PATCH',
      `/api/teams/${friendsList.id}`,
      {
        token: outsider.token,
        body: { name: 'Hacked Name' },
      },
    );
    expect(outsiderPatch.status).toBe(403);

    const renameRes = await requestJson(
      ctx.app,
      'PATCH',
      `/api/teams/${friendsList.id}`,
      {
        token: owner.token,
        body: { name: 'Sci-Fi Classics', kind: 'custom' },
      },
    );
    expect(renameRes.status).toBe(200);
    const renamedTeam = TeamResponseSchema.parse(renameRes.data).team;
    expect(renamedTeam.name).toBe('Sci-Fi Classics');
    expect(renamedTeam.kind).toBe('custom');

    // Invite member to coupleList; member joins -> member's active list becomes coupleList
    const invite = await createInvite(ctx.app, owner.token, {
      teamId: coupleList.id,
    });
    const joinRes = await requestJson(
      ctx.app,
      'POST',
      '/api/teams/invites/accept',
      {
        token: member.token,
        body: { code: invite.code },
      },
    );
    expect(joinRes.status).toBe(200);

    // Member (non-owner) leaves coupleList via DELETE /api/teams/:teamId -> falls back to personal list; coupleList remains for owner
    const leaveRes = await requestJson(
      ctx.app,
      'DELETE',
      `/api/teams/${coupleList.id}`,
      { token: member.token },
    );
    expect(leaveRes.status).toBe(200);
    const leaveParsed = DeleteTeamResponseSchema.parse(leaveRes.data);
    expect(leaveParsed.deletedTeamId).toBe(coupleList.id);
    expect(leaveParsed.activeTeamId).toBe(personalMember.id);

    const memberCurrentAfterLeave = await requestJson(
      ctx.app,
      'GET',
      '/api/teams/current',
      { token: member.token },
    );
    expect(memberCurrentAfterLeave.status).toBe(200);
    expect(TeamResponseSchema.parse(memberCurrentAfterLeave.data).team.id).toBe(
      personalMember.id,
    );

    // Member cannot delete their ONLY remaining list -> 400 CANNOT_DELETE_LAST_LIST
    const deleteLastRes = await requestJson<{ code?: string }>(
      ctx.app,
      'DELETE',
      `/api/teams/${personalMember.id}`,
      { token: member.token },
    );
    expect(deleteLastRes.status).toBe(400);
    expect(deleteLastRes.data.code).toBe('CANNOT_DELETE_LAST_LIST');

    // Couple list still exists for owner with only owner left
    const ownerCoupleStillExists = await requestJson(
      ctx.app,
      'GET',
      `/api/teams/current?teamId=${coupleList.id}`,
      { token: owner.token },
    );
    expect(ownerCoupleStillExists.status).toBe(200);
    expect(
      TeamResponseSchema.parse(ownerCoupleStillExists.data).team.members,
    ).toHaveLength(1);

    // Outsider cannot delete owner's list -> 403
    const outsiderDelete = await requestJson(
      ctx.app,
      'DELETE',
      `/api/teams/${friendsList.id}`,
      { token: outsider.token },
    );
    expect(outsiderDelete.status).toBe(403);

    // Switch owner to friendsList, then owner deletes it -> active list falls back to personalOwner
    await requestJson(ctx.app, 'PATCH', '/api/teams/active', {
      token: owner.token,
      body: { teamId: friendsList.id },
    });
    const deleteFriendsRes = await requestJson(
      ctx.app,
      'DELETE',
      `/api/teams/${friendsList.id}`,
      { token: owner.token },
    );
    expect(deleteFriendsRes.status).toBe(200);
    const deleteFriendsParsed = DeleteTeamResponseSchema.parse(
      deleteFriendsRes.data,
    );
    expect(deleteFriendsParsed.deletedTeamId).toBe(friendsList.id);
    expect(deleteFriendsParsed.activeTeamId).toBe(personalOwner.id);

    const ownerTeamsAfter = await requestJson(ctx.app, 'GET', '/api/teams', {
      token: owner.token,
    });
    expect(ownerTeamsAfter.status).toBe(200);
    const remainingIds = TeamsListResponseSchema.parse(
      ownerTeamsAfter.data,
    ).teams.map((t) => t.id);
    expect(remainingIds).toEqual([personalOwner.id, coupleList.id]);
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
