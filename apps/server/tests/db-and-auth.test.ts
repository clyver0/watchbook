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

    // Register User A -> teams: [] (no silent orphan solo team)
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
      user: { id: string; email: string };
      teams: unknown[];
    };
    expect(dataA.user.email).toBe('alice@example.com');
    expect(dataA.teams).toEqual([]);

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

    // GET /api/teams/current before joining/creating -> 404 NO_TEAM
    const noTeamRes = await app.request('/api/teams/current', {
      headers: { Authorization: `Bearer ${dataA.token}` },
    });
    expect(noTeamRes.status).toBe(404);
    expect((await noTeamRes.json()).code).toBe('NO_TEAM');

    // Create team
    const createTeamRes = await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${dataA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Alice & Bob', preferredCountry: 'BR' }),
    });
    expect(createTeamRes.status).toBe(201);
    const teamA = (await createTeamRes.json()).team as { id: string };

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

    // Register User B & User C
    const regB = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bob@example.com',
        password: 'password123',
        displayName: 'Bob',
      }),
    });
    const tokenB = (await regB.json()).token as string;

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

    // Bob creates his own solo team first, then later accepts Alice's invite
    advanceMs(1000);
    await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Bob Solo' }),
    });

    advanceMs(1000);
    // Bob accepts Alice's invite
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

    // Bob's /api/teams/current deterministically resolves to most recently joined team (Alice & Bob)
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

    // Carol tries to reuse already accepted invite -> 409
    const usedByCarol = await app.request('/api/teams/invites/accept', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenC}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: invite.code }),
    });
    expect(usedByCarol.status).toBe(409);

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
    const carolIdor = await app.request(`/api/teams/current?teamId=${teamA.id}`, {
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    expect(carolIdor.status).toBe(403);

    // Expired invite -> 410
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
        Authorization: `Bearer ${tokenC}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: shortCode }),
    });
    expect(expiredAccept.status).toBe(410);

    // Bad login password -> 401; valid login -> 200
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
    expect(loginData.teams[0].id).toBe(teamA.id);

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
