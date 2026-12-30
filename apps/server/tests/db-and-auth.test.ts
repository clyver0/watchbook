import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Clock } from '../src/clock.js';
import { createDbClient, resolveFileDbPath } from '../src/db/client.js';
import { initSchema } from '../src/db/schema.js';

function createFakeClock(initialIso = '2026-12-28T10:00:00.000Z'): {
  clock: Clock;
  advanceMs: (ms: number) => void;
} {
  let now = Date.parse(initialIso);
  return {
    clock: {
      nowMs: () => now,
      nowIso: () => new Date(now).toISOString(),
      todayIso: () => new Date(now).toISOString().slice(0, 10),
    },
    advanceMs: (ms: number) => {
      now += ms;
    },
  };
}

const tempDirs: string[] = [];

afterEach(async () => {
  if (tempDirs.length > 0) {
    await new Promise((r) => setTimeout(r, 30));
  }
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 25,
      });
    } catch {
      // ignore Windows SQLite handle release delay in temp cleanup
    }
  }
});

describe('DB client, health, CORS, auth & teams', () => {
  it('resolves file: URLs, creates parent directories recursively, and enforces foreign_keys', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'watchbook-db-'));
    tempDirs.push(tmpRoot);
    const dbFile = path.join(tmpRoot, 'nested', 'dir', 'watchbook.db');
    const dbUrl = `file:${dbFile}`;

    expect(resolveFileDbPath('file:./data/watchbook.db')).toBe('./data/watchbook.db');
    expect(resolveFileDbPath('file:/data/watchbook.db')).toBe('/data/watchbook.db');
    expect(resolveFileDbPath(':memory:')).toBeNull();

    const db = createDbClient(dbUrl);
    await initSchema(db);

    expect(fs.existsSync(path.dirname(dbFile))).toBe(true);
    const fk = await db.execute('PRAGMA foreign_keys;');
    expect(Number(fk.rows[0]?.foreign_keys)).toBe(1);

    db.close();
  });

  it('serves /health, /api/health and enforces CORS origins', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const app = createApp({
      db,
      config: { corsOrigins: ['https://watchbook.example.com'], serveStatic: false },
    });

    const h1 = await app.request('/health');
    expect(h1.status).toBe(200);
    expect(await h1.json()).toEqual({ ok: true });

    const h2 = await app.request('/api/health');
    expect(h2.status).toBe(200);
    expect(await h2.json()).toEqual({ ok: true });

    for (const origin of [
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
      'https://watchbook.example.com',
    ]) {
      const preflight = await app.request('/api/health', {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers': 'Authorization, Content-Type, X-Team-Id',
        },
      });
      expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    }

    const blocked = await app.request('/api/health', {
      method: 'GET',
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(blocked.headers.get('Access-Control-Allow-Origin')).toBeNull();

    db.close();
  });

  it('handles register, login, me, team creation, invite accept, and edge cases', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const { clock, advanceMs } = createFakeClock('2026-12-28T10:00:00.000Z');
    const app = createApp({ db, clock, config: { serveStatic: false } });

    // Unauthenticated /api/auth/me -> 401
    const unauth = await app.request('/api/auth/me');
    expect(unauth.status).toBe(401);

    // Register User A -> creates default personal list and sets lastActiveTeamId
    const regA = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'Alice@Example.com',
        password: 'password123',
        displayName: 'Alice',
      }),
    });
    expect(regA.status).toBe(201);
    const dataA = (await regA.json()) as {
      token: string;
      user: { id: string; email: string; lastActiveTeamId: string | null };
      teams: Array<{ id: string; name: string; kind: string; preferredCountry: string }>;
    };
    expect(dataA.user.email).toBe('alice@example.com');
    expect(dataA.teams).toHaveLength(1);
    expect(dataA.teams[0]!.name).toBe('Minha Lista');
    expect(dataA.teams[0]!.kind).toBe('personal');
    expect(dataA.user.lastActiveTeamId).toBe(dataA.teams[0]!.id);
    const personalA = dataA.teams[0]!;

    // Duplicate email (case-insensitive) -> 409
    const dupReg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'password123',
        displayName: 'Alice 2',
      }),
    });
    expect(dupReg.status).toBe(409);

    // GET /api/teams/current resolves to personal list (lastActiveTeamId)
    const initialCurrent = await app.request('/api/teams/current', {
      headers: { Authorization: `Bearer ${dataA.token}` },
    });
    expect(initialCurrent.status).toBe(200);
    expect((await initialCurrent.json()).team.id).toBe(personalA.id);

    // Cannot delete user's only list -> 400 CANNOT_DELETE_LAST_LIST
    const deleteOnly = await app.request(`/api/teams/${personalA.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${dataA.token}` },
    });
    expect(deleteOnly.status).toBe(400);
    expect((await deleteOnly.json()).code).toBe('CANNOT_DELETE_LAST_LIST');

    // Create shared team (kind: couple) -> becomes lastActiveTeamId
    advanceMs(1000);
    const createTeamRes = await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Alice & Bob',
        kind: 'couple',
        preferredCountry: 'BR',
      }),
    });
    expect(createTeamRes.status).toBe(201);
    const teamA = (await createTeamRes.json()).team as {
      id: string;
      kind: string;
      name: string;
    };
    expect(teamA.kind).toBe('couple');

    // PATCH /api/teams/active switches active team and persists across /current and /me
    const switchToPersonal = await app.request('/api/teams/active', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId: personalA.id }),
    });
    expect(switchToPersonal.status).toBe(200);
    const switchJson = await switchToPersonal.json();
    expect(switchJson.activeTeamId).toBe(personalA.id);
    expect(switchJson.team.id).toBe(personalA.id);

    const meAfterSwitch = await app.request('/api/auth/me', {
      headers: { Authorization: `Bearer ${dataA.token}` },
    });
    expect(meAfterSwitch.status).toBe(200);
    const meJson = await meAfterSwitch.json();
    expect(meJson.user.lastActiveTeamId).toBe(personalA.id);
    // Personal list is ordered first, then joined_at ASC
    expect(meJson.teams.map((t: { id: string }) => t.id)).toEqual([
      personalA.id,
      teamA.id,
    ]);

    // PATCH /api/teams/:teamId updates name/kind/country and rejects empty body
    const emptyPatch = await app.request(`/api/teams/${teamA.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect(emptyPatch.status).toBe(400);

    const patchTeam = await app.request(`/api/teams/${teamA.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Alice + Bob', preferredCountry: 'US' }),
    });
    expect(patchTeam.status).toBe(200);
    const patchedTeam = (await patchTeam.json()).team;
    expect(patchedTeam.name).toBe('Alice + Bob');
    expect(patchedTeam.preferredCountry).toBe('US');
    expect(patchedTeam.kind).toBe('couple');

    // Create invite
    const inviteRes = await app.request('/api/teams/invites', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId: teamA.id, expiresInHours: 2 }),
    });
    expect(inviteRes.status).toBe(201);
    const invite = (await inviteRes.json()).invite as { code: string };

    // Register User B (with custom personal list name & country) & User C
    const regB = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bob@example.com',
        password: 'password123',
        displayName: 'Bob',
        personalListName: 'Filmes do Bob',
        preferredCountry: 'PT',
      }),
    });
    const regBData = (await regB.json()) as {
      token: string;
      teams: Array<{ id: string; name: string; kind: string; preferredCountry: string }>;
    };
    const tokenB = regBData.token;
    const personalB = regBData.teams[0]!;
    expect(personalB.name).toBe('Filmes do Bob');
    expect(personalB.kind).toBe('personal');
    expect(personalB.preferredCountry).toBe('PT');

    const regC = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'carol@example.com',
        password: 'password123',
        displayName: 'Carol',
      }),
    });
    const tokenC = (await regC.json()).token as string;

    // Bob creates another custom list, then accepts Alice's invite
    advanceMs(1000);
    const bobCustomRes = await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Bob Friends', kind: 'friends' }),
    });
    const bobCustomTeam = (await bobCustomRes.json()).team as { id: string };

    advanceMs(1000);
    // Bob accepts Alice's invite -> becomes his active team
    const acceptB = await app.request('/api/teams/invites/accept', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: invite.code }),
    });
    expect(acceptB.status).toBe(200);
    const acceptBJson = await acceptB.json();
    expect(acceptBJson.team.id).toBe(teamA.id);
    expect(acceptBJson.team.members).toHaveLength(2);

    // Bob's /api/teams/current resolves to his lastActiveTeamId (Alice + Bob)
    const currentB = await app.request('/api/teams/current', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(currentB.status).toBe(200);
    expect((await currentB.json()).team.id).toBe(teamA.id);

    // Idempotent retry by Bob -> 200 { alreadyMember: true }
    const retryB = await app.request('/api/teams/invites/accept', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: invite.code }),
    });
    expect(retryB.status).toBe(200);
    expect((await retryB.json()).alreadyMember).toBe(true);

    // Carol can also reuse the same invite code (multi-member groups up to 50) -> 200
    const usedByCarol = await app.request('/api/teams/invites/accept', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenC}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: invite.code }),
    });
    expect(usedByCarol.status).toBe(200);
    expect((await usedByCarol.json()).team.members).toHaveLength(3);

    // Unknown invite -> 404
    const missingInv = await app.request('/api/teams/invites/accept', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenC}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: 'DOESNOTEXIST' }),
    });
    expect(missingInv.status).toBe(404);

    // Explicit non-member on /api/teams/current?teamId=... -> 403
    const carolIdor = await app.request(`/api/teams/current?teamId=${bobCustomTeam.id}`, {
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    expect(carolIdor.status).toBe(403);

    // Expired invite -> 410
    const regD = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dave@example.com',
        password: 'password123',
        displayName: 'Dave',
      }),
    });
    const tokenD = (await regD.json()).token as string;
    const shortInvRes = await app.request('/api/teams/invites', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId: teamA.id, expiresInHours: 1 }),
    });
    const shortCode = (await shortInvRes.json()).invite.code as string;
    advanceMs(2 * 3600 * 1000);
    const expiredAccept = await app.request('/api/teams/invites/accept', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenD}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: shortCode }),
    });
    expect(expiredAccept.status).toBe(410);

    // Custom image icon upload (PATCH iconUrl, verify in GET, reject SVG, clear with null)
    const samplePng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const patchIconRes = await app.request(`/api/teams/${teamA.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ iconUrl: samplePng }),
    });
    expect(patchIconRes.status).toBe(200);
    expect((await patchIconRes.json()).team.iconUrl).toBe(samplePng);

    const invalidSvgRes = await app.request(`/api/teams/${teamA.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        iconUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      }),
    });
    expect(invalidSvgRes.status).toBe(400);

    const clearIconRes = await app.request(`/api/teams/${teamA.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ iconUrl: null }),
    });
    expect(clearIconRes.status).toBe(200);
    expect((await clearIconRes.json()).team.iconUrl).toBeUndefined();

    // Bad login password -> 401; valid login -> 200 with personal list first & preserved lastActiveTeamId
    const badLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'wrong' }),
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'password123' }),
    });
    expect(goodLogin.status).toBe(200);
    const loginData = await goodLogin.json();
    expect(loginData.user.lastActiveTeamId).toBe(teamA.id);
    expect(loginData.teams[0].id).toBe(personalB.id);
    expect(loginData.teams.map((t: { id: string }) => t.id)).toEqual([
      personalB.id,
      bobCustomTeam.id,
      teamA.id,
    ]);

    // Member leaves shared team -> deletes only membership, falls back activeTeamId to personal list
    const bobLeaves = await app.request(`/api/teams/${teamA.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(bobLeaves.status).toBe(200);
    expect(await bobLeaves.json()).toEqual({
      deletedTeamId: teamA.id,
      activeTeamId: personalB.id,
    });

    // Shared team still exists for owner Alice with 2 remaining members (Alice + Carol)
    const aliceChecksShared = await app.request(
      `/api/teams/current?teamId=${teamA.id}`,
      { headers: { Authorization: `Bearer ${dataA.token}` } },
    );
    expect(aliceChecksShared.status).toBe(200);
    expect((await aliceChecksShared.json()).team.members).toHaveLength(2);

    // Owner deletes shared team -> team removed completely
    const aliceDeletesShared = await app.request(`/api/teams/${teamA.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${dataA.token}` },
    });
    expect(aliceDeletesShared.status).toBe(200);
    expect(await aliceDeletesShared.json()).toEqual({
      deletedTeamId: teamA.id,
      activeTeamId: personalA.id,
    });

    const teamGone = await app.request(
      `/api/teams/current?teamId=${teamA.id}`,
      { headers: { Authorization: `Bearer ${dataA.token}` } },
    );
    expect(teamGone.status).toBe(403);

    db.close();
  });

  it('optionally serves static apps/web/dist and SPA fallback without hijacking /api/*', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'watchbook-static-'));
    tempDirs.push(tmpRoot);
    fs.writeFileSync(path.join(tmpRoot, 'index.html'), '<html><body>Watchbook SPA</body></html>');
    fs.writeFileSync(path.join(tmpRoot, 'app.js'), 'console.log("ok");');

    const db = createDbClient(':memory:');
    await initSchema(db);
    const app = createApp({
      db,
      config: { webDistDir: tmpRoot, serveStatic: true },
    });

    const spaRes = await app.request('/queue');
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain('Watchbook SPA');

    const jsRes = await app.request('/app.js');
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get('Content-Type')).toContain('javascript');

    const apiMissing = await app.request('/api/does-not-exist');
    expect(apiMissing.status).toBe(404);
    expect((await apiMissing.json()).code).toBe('NOT_FOUND');

    db.close();
  });
});
