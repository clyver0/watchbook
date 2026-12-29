import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Clock } from '../src/clock.js';
import { createDbClient } from '../src/db/client.js';
import { initSchema } from '../src/db/schema.js';
import type { HttpFetch } from '../src/providers/http.js';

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

const failingFetch: HttpFetch = async () => {
  throw new Error('Network disabled in test');
};

describe('Watchlist queue, conflict handling, IDOR & SSE sync', () => {
  it('supports ordered queue, reorder, complete/advance, reopen, delete, conflicts, IDOR & SSE', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const { clock, advanceMs } = createFakeClock();
    const app = createApp({
      db,
      clock,
      httpFetch: failingFetch,
      config: { serveStatic: false, providerTimeoutMs: 500, addEnrichTimeoutMs: 500 },
    });

    // Register User A & User B (outsider)
    const regA = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'a@example.com',
        password: 'password123',
        displayName: 'User A',
      }),
    });
    const tokenA = (await regA.json()).token as string;

    const regB = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'outsider@example.com',
        password: 'password123',
        displayName: 'Outsider',
      }),
    });
    const tokenB = (await regB.json()).token as string;

    const teamRes = await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Watch Squad', preferredCountry: 'BR' }),
    });
    const teamId = (await teamRes.json()).team.id as string;

    // Open SSE stream for teamId
    const ticketRes = await app.request('/api/sync/ticket', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId }),
    });
    expect(ticketRes.status).toBe(200);
    const { ticket } = (await ticketRes.json()) as { ticket: string };

    // Non-member cannot get sync ticket
    const badTicket = await app.request('/api/sync/ticket', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId }),
    });
    expect(badTicket.status).toBe(403);

    const sseRes = await app.request(`/api/sync/stream?ticket=${encodeURIComponent(ticket)}`);
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('Content-Type')).toContain('text/event-stream');

    // Reusing single-use ticket -> 401
    const reuseRes = await app.request(`/api/sync/stream?ticket=${encodeURIComponent(ticket)}`);
    expect(reuseRes.status).toBe(401);

    // Expired ticket -> 401
    const expTicketRes = await app.request('/api/sync/ticket', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId }),
    });
    const expTicket = (await expTicketRes.json()).ticket as string;
    advanceMs(31_000);
    const expStreamRes = await app.request(`/api/sync/stream?ticket=${encodeURIComponent(expTicket)}`);
    expect(expStreamRes.status).toBe(401);

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    const firstChunk = await reader.read();
    expect(decoder.decode(firstChunk.value)).toContain(': connected');

    // Add 3 items -> positions 0, 1, 2 (best-effort enrichment does not fail despite failingFetch)
    const addItem = async (title: string, mediaType: 'movie' | 'series' = 'movie') => {
      const res = await app.request('/api/watchlist', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          teamId,
          mediaType,
          title,
          externalIds: { imdbId: 'tt0000001' },
        }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as {
        item: { id: string; position: number; version: number };
        queueVersion: number;
      };
    };

    const i1 = await addItem('First Movie');
    const i2 = await addItem('Second Series', 'series');
    const i3 = await addItem('Third Movie');

    expect([i1.item.position, i2.item.position, i3.item.position]).toEqual([0, 1, 2]);
    expect(i3.queueVersion).toBe(4);

    // Verify SSE stream received watchlist_changed events
    const sseNext = await reader.read();
    const sseText = decoder.decode(sseNext.value);
    expect(sseText).toContain('event: sync');
    expect(sseText).toContain('"watchlist_changed"');
    await reader.cancel();

    // Conditional polling ifVersionAfter
    const unchangedRes = await app.request(
      `/api/watchlist?teamId=${teamId}&ifVersionAfter=${i3.queueVersion}`,
      { headers: { Authorization: `Bearer ${tokenA}` } },
    );
    const unchangedData = await unchangedRes.json();
    expect(unchangedData.unchanged).toBe(true);
    expect(unchangedData.items).toEqual([]);

    // Reorder i3 to position 0 (verifying PATCH /reorder is not shadowed by /:id)
    const reorderRes = await app.request('/api/watchlist/reorder', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        itemId: i3.item.id,
        toPosition: 0,
        expectedQueueVersion: i3.queueVersion,
      }),
    });
    expect(reorderRes.status).toBe(200);
    const reordered = await reorderRes.json();
    expect(
      reordered.items.map((x: { id: string; position: number | null }) => [x.id, x.position]),
    ).toEqual([
      [i3.item.id, 0],
      [i1.item.id, 1],
      [i2.item.id, 2],
    ]);

    // Stale expectedQueueVersion -> 409 VERSION_CONFLICT
    const conflictReorder = await app.request('/api/watchlist/reorder', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        itemId: i1.item.id,
        toPosition: 0,
        expectedQueueVersion: i3.queueVersion,
      }),
    });
    expect(conflictReorder.status).toBe(409);
    const conflictBody = await conflictReorder.json();
    expect(conflictBody.code).toBe('VERSION_CONFLICT');
    expect(conflictBody.queueVersion).toBe(reordered.queueVersion);

    // IDOR checks on PATCH /api/watchlist/:id and DELETE /api/watchlist/:id
    const missingItemRes = await app.request('/api/watchlist/nonexistent-id', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes: 'hack' }),
    });
    expect(missingItemRes.status).toBe(404);

    const outsiderPatchRes = await app.request(`/api/watchlist/${i3.item.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes: 'hack' }),
    });
    expect(outsiderPatchRes.status).toBe(403);

    const outsiderDeleteRes = await app.request(`/api/watchlist/${i3.item.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(outsiderDeleteRes.status).toBe(403);

    // Complete item at position 0 (i3) -> position=null & auto-advance i1 to position 0
    const completeRes = await app.request(`/api/watchlist/${i3.item.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        status: 'completed',
        rating: 9,
        notes: 'Great movie!',
        expectedItemVersion: 1,
      }),
    });
    expect(completeRes.status).toBe(200);
    const completedData = await completeRes.json();
    expect(completedData.item.status).toBe('completed');
    expect(completedData.item.position).toBeNull();
    expect(completedData.item.completedAt).toBeTruthy();
    expect(
      completedData.items.map((x: { id: string; position: number | null }) => [x.id, x.position]),
    ).toEqual([
      [i1.item.id, 0],
      [i2.item.id, 1],
      [i3.item.id, null],
    ]);

    // Stale expectedItemVersion -> 409 VERSION_CONFLICT
    const staleEditRes = await app.request(`/api/watchlist/${i3.item.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        notes: 'Old version edit',
        expectedItemVersion: 1,
      }),
    });
    expect(staleEditRes.status).toBe(409);
    expect((await staleEditRes.json()).code).toBe('VERSION_CONFLICT');

    // Reopen i3 -> moves to end of active queue (position 2)
    const reopenRes = await app.request(`/api/watchlist/${i3.item.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'queued' }),
    });
    expect(reopenRes.status).toBe(200);
    const reopenedData = await reopenRes.json();
    expect(
      reopenedData.items.map((x: { id: string; position: number | null }) => [x.id, x.position]),
    ).toEqual([
      [i1.item.id, 0],
      [i2.item.id, 1],
      [i3.item.id, 2],
    ]);

    // Delete middle item (i2) -> re-compacts active 0..1
    const deleteRes = await app.request(`/api/watchlist/${i2.item.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(deleteRes.status).toBe(200);
    const deletedData = await deleteRes.json();
    expect(
      deletedData.items.map((x: { id: string; position: number | null }) => [x.id, x.position]),
    ).toEqual([
      [i1.item.id, 0],
      [i3.item.id, 1],
    ]);

    db.close();
  });

  it('preserves ?country= hydration across POST, reorder, PATCH, 409 conflict, and DELETE', async () => {
    const db = createDbClient(':memory:');
    await initSchema(db);
    const { clock } = createFakeClock();

    const mockFetch: HttpFetch = async (_input, init) => {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      if (bodyStr.includes('"country":"US"')) {
        return new Response(
          JSON.stringify({
            data: {
              popularTitles: {
                edges: [
                  {
                    node: {
                      id: 'jw-us',
                      content: {
                        title: 'Country Film',
                        externalIds: { imdbId: 'tt1234567' },
                      },
                      offers: [
                        {
                          monetizationType: 'FLATRATE',
                          standardWebURL: 'https://hulu.com/film',
                          package: { clearName: 'Hulu', shortName: 'hlu' },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    };

    const app = createApp({
      db,
      clock,
      httpFetch: mockFetch,
      config: { serveStatic: false, providerTimeoutMs: 1000, addEnrichTimeoutMs: 1000 },
    });

    const reg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'country@example.com',
        password: 'password123',
        displayName: 'Country Tester',
      }),
    });
    const token = (await reg.json()).token as string;

    const teamRes = await app.request('/api/teams', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'BR Team', preferredCountry: 'BR' }),
    });
    const teamId = (await teamRes.json()).team.id as string;

    // Add two items with ?country=US
    const add1 = await app.request('/api/watchlist?country=US', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        mediaType: 'movie',
        title: 'Country Film',
        externalIds: { imdbId: 'tt1234567' },
      }),
    });
    expect(add1.status).toBe(201);
    const data1 = await add1.json();
    expect(data1.item.mediaInfo.cacheKey).toBe('movie:tt1234567:US');
    expect(data1.item.mediaInfo.watchProviders[0].shortName).toBe('hlu');

    const add2 = await app.request('/api/watchlist?country=US', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        mediaType: 'movie',
        title: 'Second Film',
      }),
    });
    const data2 = await add2.json();

    // Reorder with ?country=US
    const reorder = await app.request('/api/watchlist/reorder?country=US', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        itemId: data2.item.id,
        toPosition: 0,
        expectedQueueVersion: data2.queueVersion,
      }),
    });
    expect(reorder.status).toBe(200);
    const reordered = await reorder.json();
    const reorderedFilm = reordered.items.find((x: { id: string }) => x.id === data1.item.id);
    expect(reorderedFilm.mediaInfo.cacheKey).toBe('movie:tt1234567:US');

    // 409 conflict on reorder still hydrates US mediaInfo
    const conflictReorder = await app.request('/api/watchlist/reorder?country=US', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teamId,
        itemId: data2.item.id,
        toPosition: 1,
        expectedQueueVersion: 1,
      }),
    });
    expect(conflictReorder.status).toBe(409);
    const conflictReorderBody = await conflictReorder.json();
    const conflictFilm = conflictReorderBody.items.find((x: { id: string }) => x.id === data1.item.id);
    expect(conflictFilm.mediaInfo.cacheKey).toBe('movie:tt1234567:US');

    // PATCH /:id?country=US hydrates US mediaInfo on 200 and 409
    const patchRes = await app.request(`/api/watchlist/${data1.item.id}?country=US`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes: 'US check', expectedItemVersion: 1 }),
    });
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.item.mediaInfo.cacheKey).toBe('movie:tt1234567:US');

    const conflictPatch = await app.request(`/api/watchlist/${data1.item.id}?country=US`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes: 'stale', expectedItemVersion: 1 }),
    });
    expect(conflictPatch.status).toBe(409);
    const conflictPatchBody = await conflictPatch.json();
    expect(conflictPatchBody.item.mediaInfo.cacheKey).toBe('movie:tt1234567:US');

    // DELETE /:id?country=US hydrates US mediaInfo
    const deleteRes = await app.request(`/api/watchlist/${data2.item.id}?country=US`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(deleteRes.status).toBe(200);
    const deleteData = await deleteRes.json();
    expect(deleteData.items[0].mediaInfo.cacheKey).toBe('movie:tt1234567:US');

    db.close();
  });
});
