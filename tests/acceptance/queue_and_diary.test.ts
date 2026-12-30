import {
  DeleteWatchItemResponseSchema,
  ReorderWatchlistResponseSchema,
  UpdateWatchItemResponseSchema,
  WatchItemSchema,
} from '@watchbook/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addWatchItem,
  createFileContext,
  createMemoryContext,
  createTeam,
  createTempDbFile,
  deleteWatchItem,
  FakeClock,
  getWatchlist,
  loginUser,
  patchWatchItem,
  registerUser,
  reorderWatchlist,
  type TestAppContext,
} from './helpers.js';

describe('R1 Acceptance — Ordered Watch Queue, Progress & Diary', () => {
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

  it('preserves default insertion order and advances Up Next automatically when completing head or non-head items', async () => {
    const clock = new FakeClock('2026-12-28T12:00:00.000Z');
    const ctx = await createMemoryContext({ clock });
    contexts.push(ctx);

    const user = await registerUser(ctx.app, {
      email: 'alice@example.com',
      password: 'password123',
      displayName: 'Alice',
    });
    const team = await createTeam(ctx.app, user.token, {
      name: 'Movie Night',
      preferredCountry: 'BR',
    });

    const addedA = await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'movie',
      title: 'Inception',
      year: 2010,
      externalIds: { imdbId: 'tt1375666' },
    });
    const addedB = await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'series',
      title: 'Severance',
      year: 2022,
      externalIds: { imdbId: 'tt11280740' },
    });
    const addedC = await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'movie',
      title: 'Dune: Part Two',
      year: 2024,
      externalIds: { imdbId: 'tt15239678' },
    });
    const addedD = await addWatchItem(ctx.app, user.token, {
      teamId: team.id,
      mediaType: 'series',
      title: 'Andor',
      year: 2022,
      externalIds: { imdbId: 'tt9253284' },
    });

    const initialList = await getWatchlist(ctx.app, user.token, team.id);
    expect(
      initialList.items.map((item) => [item.title, item.status, item.position]),
    ).toEqual([
      ['Inception', 'queued', 0],
      ['Severance', 'queued', 1],
      ['Dune: Part Two', 'queued', 2],
      ['Andor', 'queued', 3],
    ]);

    // Complete head item (position === 0) -> moves to diary and advances Severance to Up Next (0)
    clock.advanceHours(1);
    const completeHead = await patchWatchItem(
      ctx.app,
      user.token,
      addedA.item.id,
      {
        status: 'completed',
        rating: 9.5,
        notes: 'Mind-bending classic',
      },
    );
    expect(completeHead.status).toBe(200);
    const parsedHead = UpdateWatchItemResponseSchema.parse(completeHead.data);
    expect(parsedHead.item.status).toBe('completed');
    expect(parsedHead.item.position).toBeNull();
    expect(parsedHead.item.completedAt).toBe(clock.nowIso());
    expect(parsedHead.item.rating).toBe(9.5);
    expect(parsedHead.item.notes).toBe('Mind-bending classic');

    const afterHeadCompleted = await getWatchlist(ctx.app, user.token, team.id);
    const activeAfterHead = afterHeadCompleted.items.filter(
      (i) => i.status !== 'completed',
    );
    const diaryAfterHead = afterHeadCompleted.items.filter(
      (i) => i.status === 'completed',
    );
    expect(activeAfterHead.map((i) => [i.title, i.position])).toEqual([
      ['Severance', 0],
      ['Dune: Part Two', 1],
      ['Andor', 2],
    ]);
    expect(diaryAfterHead.map((i) => [i.title, i.position])).toEqual([
      ['Inception', null],
    ]);

    // Complete non-head item (Dune: Part Two at position 1) -> head Severance stays 0, Andor becomes 1
    clock.advanceHours(1);
    const completeMiddle = await patchWatchItem(
      ctx.app,
      user.token,
      addedC.item.id,
      {
        status: 'completed',
        rating: 9,
      },
    );
    expect(completeMiddle.status).toBe(200);

    const afterMiddleCompleted = await getWatchlist(ctx.app, user.token, team.id);
    const activeAfterMiddle = afterMiddleCompleted.items.filter(
      (i) => i.status !== 'completed',
    );
    const diaryAfterMiddle = afterMiddleCompleted.items.filter(
      (i) => i.status === 'completed',
    );
    expect(activeAfterMiddle.map((i) => [i.id, i.title, i.position])).toEqual([
      [addedB.item.id, 'Severance', 0],
      [addedD.item.id, 'Andor', 1],
    ]);
    // Completed diary sorted completedAt DESC (Dune newer than Inception)
    expect(diaryAfterMiddle.map((i) => [i.title, i.position])).toEqual([
      ['Dune: Part Two', null],
      ['Inception', null],
    ]);
  });

  it('persists manual reordering, metadata edits, progress tracking, and reopening across fresh app/DB re-instantiation', async () => {
    const tmp = createTempDbFile();
    cleanups.push(tmp.cleanup);

    const clock = new FakeClock('2026-12-28T10:00:00.000Z');
    const session1 = await createFileContext(tmp.dbPath, { clock });
    contexts.push(session1);

    const user = await registerUser(session1.app, {
      email: 'leo@example.com',
      password: 'strong-password',
      displayName: 'Leo',
    });
    const team = await createTeam(session1.app, user.token, {
      name: 'Our Queue',
      preferredCountry: 'BR',
    });

    const itemA = (
      await addWatchItem(session1.app, user.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Parasite',
        year: 2019,
      })
    ).item;
    const itemB = (
      await addWatchItem(session1.app, user.token, {
        teamId: team.id,
        mediaType: 'series',
        title: 'The Bear',
        year: 2022,
      })
    ).item;
    const itemC = (
      await addWatchItem(session1.app, user.token, {
        teamId: team.id,
        mediaType: 'movie',
        title: 'Spirited Away',
        year: 2001,
      })
    ).item;
    const itemD = (
      await addWatchItem(session1.app, user.token, {
        teamId: team.id,
        mediaType: 'series',
        title: 'Dark',
        year: 2017,
      })
    ).item;

    // 1. Move D to top (index 0): [D, A, B, C]
    const moveTop = await reorderWatchlist(session1.app, user.token, {
      teamId: team.id,
      itemId: itemD.id,
      toPosition: 0,
    });
    expect(moveTop.status).toBe(200);
    expect(
      ReorderWatchlistResponseSchema.parse(moveTop.data).items.map((i) => [
        i.title,
        i.position,
      ]),
    ).toEqual([
      ['Dark', 0],
      ['Parasite', 1],
      ['The Bear', 2],
      ['Spirited Away', 3],
    ]);

    // 2. Move B up one (2 -> 1): [D, B, A, C]
    const moveUp = await reorderWatchlist(session1.app, user.token, {
      teamId: team.id,
      itemId: itemB.id,
      toPosition: 1,
    });
    expect(moveUp.status).toBe(200);

    // 3. Move D down to index k=2 (0 -> 2): [B, A, D, C]
    const moveToK = await reorderWatchlist(session1.app, user.token, {
      teamId: team.id,
      itemId: itemD.id,
      toPosition: 2,
    });
    expect(moveToK.status).toBe(200);
    expect(
      ReorderWatchlistResponseSchema.parse(moveToK.data).items.map((i) => [
        i.title,
        i.position,
      ]),
    ).toEqual([
      ['The Bear', 0],
      ['Parasite', 1],
      ['Dark', 2],
      ['Spirited Away', 3],
    ]);

    // Out-of-bounds reorder rejected cleanly without mutating state
    const outOfRange = await reorderWatchlist(session1.app, user.token, {
      teamId: team.id,
      itemId: itemA.id,
      toPosition: 99,
    });
    expect(outOfRange.status).toBeGreaterThanOrEqual(400);
    expect(outOfRange.status).toBeLessThan(500);

    // 4. Edit metadata + movie/series progress + complete and reopen an item
    const editSeries = await patchWatchItem(session1.app, user.token, itemB.id, {
      title: 'The Bear (FX)',
      year: 2022,
      status: 'watching',
      notes: 'Watch episode 4 tonight',
      rating: 8.8,
      seriesProgress: {
        currentSeason: 2,
        currentEpisode: 4,
        watchedEpisodes: 11,
        totalEpisodes: 28,
      },
    });
    expect(editSeries.status).toBe(200);

    const editMovie = await patchWatchItem(session1.app, user.token, itemA.id, {
      status: 'watching',
      movieProgress: {
        watchedMinutes: 55,
        totalMinutes: 132,
      },
      notes: 'Paused halfway',
    });
    expect(editMovie.status).toBe(200);

    // Complete Spirited Away, then reopen it -> should return cleanly to active queue end (position 3)
    const completeC = await patchWatchItem(session1.app, user.token, itemC.id, {
      status: 'completed',
      rating: 10,
    });
    expect(completeC.status).toBe(200);

    const reopenC = await patchWatchItem(session1.app, user.token, itemC.id, {
      status: 'queued',
    });
    expect(reopenC.status).toBe(200);
    const reopenedParsed = UpdateWatchItemResponseSchema.parse(reopenC.data);
    expect(reopenedParsed.item.status).toBe('queued');
    expect(reopenedParsed.item.completedAt ?? null).toBeNull();
    expect(reopenedParsed.item.position).toBe(3);

    // Delete itemD and verify dense re-compaction [B(0), A(1), C(2)]
    const delD = await deleteWatchItem(session1.app, user.token, itemD.id);
    expect(delD.status).toBe(200);
    expect(
      DeleteWatchItemResponseSchema.parse(delD.data).items.map((i) => [
        i.title,
        i.position,
      ]),
    ).toEqual([
      ['The Bear (FX)', 0],
      ['Parasite', 1],
      ['Spirited Away', 2],
    ]);

    // Close DB + app completely and reload on a brand-new client + createApp instance
    await session1.close();
    contexts.pop();

    const session2 = await createFileContext(tmp.dbPath, { clock });
    contexts.push(session2);

    const relogin = await loginUser(session2.app, {
      email: 'leo@example.com',
      password: 'strong-password',
    });
    expect(relogin.user.lastActiveTeamId).toBe(team.id);
    expect(relogin.teams.some((t) => t.id === team.id)).toBe(true);

    const persisted = await getWatchlist(session2.app, relogin.token, team.id);
    expect(persisted.items.map((i) => [i.title, i.status, i.position])).toEqual([
      ['The Bear (FX)', 'watching', 0],
      ['Parasite', 'watching', 1],
      ['Spirited Away', 'queued', 2],
    ]);

    const bear = WatchItemSchema.parse(persisted.items[0]);
    expect(bear.notes).toBe('Watch episode 4 tonight');
    expect(bear.rating).toBe(8.8);
    expect(bear.seriesProgress).toEqual({
      currentSeason: 2,
      currentEpisode: 4,
      watchedEpisodes: 11,
      totalEpisodes: 28,
    });

    const parasite = WatchItemSchema.parse(persisted.items[1]);
    expect(parasite.movieProgress).toEqual({
      watchedMinutes: 55,
      totalMinutes: 132,
    });
    expect(parasite.notes).toBe('Paused halfway');
  });
});
