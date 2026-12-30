// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Capacitor } from '@capacitor/core';
import {
  compactActivePositions,
  getLocalIsoDate,
  reorderActiveItems,
  type SchedulePrefs,
  type TeamKind,
  type TeamSummary,
  type User,
  type WatchItem,
} from '@watchbook/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../apps/web/src/App';
import { AuthProvider } from '../../apps/web/src/context/AuthContext';
import { LATEST_CHANGELOG_VERSION } from '../../apps/web/src/lib/changelog';
import { registerPwaServiceWorker } from '../../apps/web/src/lib/pwa';
import {
  STORAGE_KEYS,
  normalizeApiBaseUrl,
  resolveApiBaseUrl,
  setStoredApiBaseUrlOverride,
  setStoredToken,
} from '../../apps/web/src/lib/storage';

class MockEventSource {
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  constructor(public readonly url: string) {
    setTimeout(() => {
      this.onopen?.(new Event('open'));
    }, 0);
  }
  addEventListener() {}
  removeEventListener() {}
  close() {}
}

interface MockBackendState {
  user: User | null;
  teams: TeamSummary[];
  items: WatchItem[];
  queueVersion: number;
  forceNextReorderConflict: boolean;
  forceNextItemError: null | 409 | 500;
  refreshDailyCalls: Array<{ country?: string; clientToday?: string }>;
  mutationCountryQueries: Array<{
    method: string;
    path: string;
    country: string | null;
  }>;
  itemsByCountry?: Record<string, WatchItem[]>;
}

function hydrateForCountry(
  state: MockBackendState,
  country: string,
  teamId?: string,
): WatchItem[] {
  const upper = country.toUpperCase();
  const baseItems = teamId
    ? state.items.filter((i) => i.teamId === teamId)
    : state.items;
  if (state.itemsByCountry?.[upper]) {
    // Merge status/position/version/progress from state.items with country-specific mediaInfo
    const mediaById = new Map(
      state.itemsByCountry[upper]!.map((i) => [i.id, i.mediaInfo]),
    );
    return baseItems.map((item) => ({
      ...item,
      mediaInfo: mediaById.get(item.id) ?? item.mediaInfo,
    }));
  }
  return baseItems;
}

function createMockApiFetch(state: MockBackendState): typeof fetch {
  let teamSeq = state.teams.length;

  return async (input, init) => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const urlObj = new URL(rawUrl, 'http://localhost');
    const path = urlObj.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body =
      typeof init?.body === 'string' && init.body
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};

    if (method === 'POST' && path === '/api/auth/register') {
      const personalTeamId = 'team-personal';
      state.user = {
        id: 'user-1',
        email: String(body.email),
        displayName: String(body.displayName),
        lastActiveTeamId: personalTeamId,
        createdAt: '2026-12-28T10:00:00.000Z',
      };
      const personalTeam: TeamSummary = {
        id: personalTeamId,
        name: String(body.personalListName ?? 'My List'),
        kind: 'personal',
        preferredCountry: String(body.preferredCountry ?? 'BR'),
        queueVersion: state.queueVersion,
        members: [
          {
            userId: state.user.id,
            displayName: state.user.displayName,
            email: state.user.email,
            role: 'owner',
            joinedAt: '2026-12-28T10:00:00.000Z',
          },
        ],
      };
      state.teams = [personalTeam];
      teamSeq = 1;
      return Response.json(
        { token: 'tok-1', user: state.user, teams: state.teams },
        { status: 201 },
      );
    }

    if (method === 'POST' && path === '/api/auth/login') {
      if (!state.user) {
        return Response.json({ error: 'Invalid credentials' }, { status: 401 });
      }
      return Response.json({
        token: 'tok-1',
        user: state.user,
        teams: state.teams,
      });
    }

    if (method === 'GET' && path === '/api/auth/me') {
      if (!state.user) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }
      return Response.json({ user: state.user, teams: state.teams });
    }

    if (method === 'GET' && path === '/api/teams') {
      return Response.json({ teams: state.teams });
    }

    if (method === 'GET' && path === '/api/teams/current') {
      const explicitId = urlObj.searchParams.get('teamId');
      const team =
        (explicitId
          ? state.teams.find((t) => t.id === explicitId)
          : undefined) ??
        (state.user?.lastActiveTeamId
          ? state.teams.find((t) => t.id === state.user?.lastActiveTeamId)
          : undefined) ??
        state.teams[0];
      if (!team) {
        return Response.json({ code: 'NO_TEAM' }, { status: 404 });
      }
      return Response.json({ team });
    }

    if (method === 'POST' && path === '/api/teams') {
      teamSeq += 1;
      const team: TeamSummary = {
        id: `team-${teamSeq}`,
        name: String(body.name),
        kind: (body.kind as TeamKind | undefined) ?? 'custom',
        preferredCountry: String(body.preferredCountry ?? 'BR'),
        queueVersion: state.queueVersion,
        members: [
          {
            userId: state.user?.id ?? 'user-1',
            displayName: state.user?.displayName ?? 'Leo',
            email: state.user?.email ?? 'leo@example.com',
            role: 'owner',
            joinedAt: '2026-12-28T10:00:00.000Z',
          },
        ],
      };
      state.teams = [...state.teams, team];
      if (state.user) {
        state.user = { ...state.user, lastActiveTeamId: team.id };
      }
      return Response.json({ team }, { status: 201 });
    }

    if (method === 'POST' && path === '/api/teams/invites') {
      return Response.json(
        {
          invite: {
            code: 'COUPLE77',
            expiresAt: '2026-12-30T10:00:00.000Z',
            teamId: String(body.teamId),
          },
        },
        { status: 201 },
      );
    }

    if (method === 'PATCH' && path === '/api/teams/active') {
      const targetTeamId = String(body.teamId ?? '');
      const team = state.teams.find((t) => t.id === targetTeamId);
      if (!team) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      if (state.user) {
        state.user = { ...state.user, lastActiveTeamId: team.id };
      }
      return Response.json({ activeTeamId: team.id, team });
    }

    if (method === 'PATCH' && path === '/api/teams/schedule') {
      const targetTeamId = String(body.teamId ?? state.teams[0]?.id ?? 'team-1');
      const nextPrefs = body.schedulePrefs as SchedulePrefs;
      state.teams = state.teams.map((t) =>
        t.id === targetTeamId ? { ...t, schedulePrefs: nextPrefs } : t,
      );
      const updated = state.teams.find((t) => t.id === targetTeamId);
      return Response.json({ team: updated });
    }

    if (method === 'PATCH' && path.startsWith('/api/teams/')) {
      const targetTeamId = decodeURIComponent(path.slice('/api/teams/'.length));
      const existing = state.teams.find((t) => t.id === targetTeamId);
      if (!existing) {
        return Response.json({ error: 'Not found' }, { status: 404 });
      }
      const updated: TeamSummary = {
        ...existing,
        ...(typeof body.name === 'string' ? { name: body.name } : {}),
        ...(typeof body.kind === 'string'
          ? { kind: body.kind as TeamKind }
          : {}),
        ...(typeof body.preferredCountry === 'string'
          ? { preferredCountry: body.preferredCountry }
          : {}),
      };
      state.teams = state.teams.map((t) =>
        t.id === targetTeamId ? updated : t,
      );
      return Response.json({ team: updated });
    }

    if (method === 'DELETE' && path.startsWith('/api/teams/')) {
      const targetTeamId = decodeURIComponent(path.slice('/api/teams/'.length));
      if (state.teams.length <= 1) {
        return Response.json(
          { error: 'Cannot remove your only list', code: 'CANNOT_DELETE_LAST_LIST' },
          { status: 400 },
        );
      }
      state.teams = state.teams.filter((t) => t.id !== targetTeamId);
      const nextActiveId =
        state.user?.lastActiveTeamId &&
        state.teams.some((t) => t.id === state.user?.lastActiveTeamId)
          ? state.user.lastActiveTeamId
          : (state.teams.find((t) => t.kind === 'personal')?.id ??
            state.teams[0]?.id ??
            null);
      if (state.user) {
        state.user = { ...state.user, lastActiveTeamId: nextActiveId };
      }
      return Response.json({
        deletedTeamId: targetTeamId,
        activeTeamId: nextActiveId,
      });
    }

    if (method === 'POST' && path === '/api/sync/ticket') {
      return Response.json({
        ticket: 'ticket-1',
        expiresAt: '2026-12-28T10:00:30.000Z',
      });
    }

    if (method === 'GET' && path === '/api/watchlist') {
      const teamId = urlObj.searchParams.get('teamId') ?? 'team-1';
      const country = urlObj.searchParams.get('country') ?? 'BR';
      const ifAfter = urlObj.searchParams.get('ifVersionAfter');
      if (ifAfter && Number(ifAfter) >= state.queueVersion) {
        return Response.json({
          teamId,
          country,
          queueVersion: state.queueVersion,
          unchanged: true,
          items: [],
        });
      }
      return Response.json({
        teamId,
        country,
        queueVersion: state.queueVersion,
        unchanged: false,
        items: hydrateForCountry(state, country, teamId),
      });
    }

    if (method === 'POST' && path === '/api/watchlist/refresh-daily') {
      const reqCountry = String(body.country ?? 'BR').toUpperCase();
      state.refreshDailyCalls.push({
        country: reqCountry,
        clientToday: String(body.clientToday ?? ''),
      });
      return Response.json({
        refreshedCount: 1,
        skippedCount: 0,
        failedCount: 0,
        items: hydrateForCountry(state, reqCountry),
      });
    }

    if (method === 'PATCH' && path === '/api/watchlist/reorder') {
      const reqCountry = urlObj.searchParams.get('country');
      state.mutationCountryQueries.push({
        method,
        path,
        country: reqCountry,
      });
      if (state.forceNextReorderConflict) {
        state.forceNextReorderConflict = false;
        state.queueVersion += 1;
        return Response.json(
          {
            code: 'VERSION_CONFLICT',
            message: 'Queue version conflict',
            queueVersion: state.queueVersion,
            items: hydrateForCountry(state, reqCountry ?? 'BR'),
          },
          { status: 409 },
        );
      }
      state.items = reorderActiveItems(
        state.items,
        String(body.itemId),
        Number(body.toPosition),
      );
      state.queueVersion += 1;
      return Response.json({
        items: hydrateForCountry(state, reqCountry ?? 'BR'),
        queueVersion: state.queueVersion,
      });
    }

    if (method === 'PATCH' && path.startsWith('/api/watchlist/')) {
      const reqCountry = urlObj.searchParams.get('country');
      state.mutationCountryQueries.push({
        method,
        path,
        country: reqCountry,
      });

      if (state.forceNextItemError === 500) {
        state.forceNextItemError = null;
        return Response.json(
          { error: 'Database temporarily unavailable' },
          { status: 500 },
        );
      }

      if (state.forceNextItemError === 409) {
        state.forceNextItemError = null;
        const itemId = path.slice('/api/watchlist/'.length);
        state.items = state.items.map((item) =>
          item.id === itemId
            ? {
                ...item,
                notes: 'Partner saved newer note',
                version: item.version + 1,
              }
            : item,
        );
        state.queueVersion += 1;
        const hydrated = hydrateForCountry(state, reqCountry ?? 'BR');
        return Response.json(
          {
            code: 'VERSION_CONFLICT',
            message: 'Item version conflict',
            queueVersion: state.queueVersion,
            item: hydrated.find((i) => i.id === itemId),
            items: hydrated,
          },
          { status: 409 },
        );
      }

      const itemId = path.slice('/api/watchlist/'.length);
      const nowIso = '2026-12-28T12:00:00.000Z';
      state.items = state.items.map((item) => {
        if (item.id !== itemId) return item;
        const nextStatus =
          (body.status as WatchItem['status'] | undefined) ?? item.status;
        return {
          ...item,
          title:
            typeof body.title === 'string' ? body.title : item.title,
          notes:
            body.notes === null
              ? undefined
              : typeof body.notes === 'string'
                ? body.notes
                : item.notes,
          status: nextStatus,
          position: nextStatus === 'completed' ? null : item.position,
          completedAt: nextStatus === 'completed' ? nowIso : null,
          seriesProgress:
            (body.seriesProgress as WatchItem['seriesProgress']) ??
            item.seriesProgress,
          version: item.version + 1,
          updatedAt: nowIso,
        };
      });
      state.items = compactActivePositions(state.items);
      state.queueVersion += 1;
      const hydrated = hydrateForCountry(state, reqCountry ?? 'BR');
      const updated = hydrated.find((i) => i.id === itemId)!;
      return Response.json({
        item: updated,
        items: hydrated,
        queueVersion: state.queueVersion,
      });
    }

    return Response.json({ error: `Unhandled ${method} ${path}` }, { status: 404 });
  };
}

function renderWatchbookApp() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Web & Mobile Frontend Acceptance Flows', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as { EventSource?: unknown })
    .EventSource;

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(
      STORAGE_KEYS.LAST_SEEN_CHANGELOG_VERSION,
      LATEST_CHANGELOG_VERSION,
    );
    (globalThis as { EventSource?: unknown }).EventSource = MockEventSource;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    (globalThis as { EventSource?: unknown }).EventSource = originalEventSource;
    window.localStorage.clear();
  });

  it('resolves API base URL precedence and guards PWA service worker on native Capacitor', async () => {
    await setStoredApiBaseUrlOverride('');
    expect(await resolveApiBaseUrl()).toBe('/api');

    expect(normalizeApiBaseUrl('http://192.168.1.50:3001')).toBe(
      'http://192.168.1.50:3001/api',
    );
    await setStoredApiBaseUrlOverride('http://192.168.1.50:3001');
    expect(await resolveApiBaseUrl()).toBe('http://192.168.1.50:3001/api');
    await setStoredApiBaseUrlOverride('');

    const registerMock = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: registerMock },
    });

    // Native Capacitor: SW must NOT register
    const nativeSpy = vi
      .spyOn(Capacitor, 'isNativePlatform')
      .mockReturnValue(true);
    registerPwaServiceWorker();
    window.dispatchEvent(new Event('load'));
    expect(registerMock).not.toHaveBeenCalled();

    // Web platform: SW registers on load with updateViaCache: 'none'
    nativeSpy.mockReturnValue(false);
    registerPwaServiceWorker();
    window.dispatchEvent(new Event('load'));
    expect(registerMock).toHaveBeenCalledWith('/sw.js', {
      updateViaCache: 'none',
    });
  });

  it('registers directly into personal list, creates Couple and Friends lists, switches in 1 click, generates invite, and remembers last active list on reload', async () => {
    const state: MockBackendState = {
      user: null,
      teams: [],
      items: [],
      queueVersion: 1,
      forceNextReorderConflict: false,
      forceNextItemError: null,
      refreshDailyCalls: [],
      mutationCountryQueries: [],
    };
    globalThis.fetch = createMockApiFetch(state);

    const view = renderWatchbookApp();

    await screen.findByText('Sign In to Watchbook');

    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    fireEvent.change(screen.getByLabelText('Display Name'), {
      target: { value: 'Leo' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'leo.ui@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret123' },
    });
    const submitRegisterBtn = screen
      .getAllByRole('button', { name: 'Create Account' })
      .find((btn) => btn.getAttribute('type') === 'submit');
    expect(submitRegisterBtn).toBeTruthy();
    fireEvent.click(submitRegisterBtn!);

    // Goes straight into personal list without any couple-space onboarding wall
    await screen.findByRole('heading', { name: 'My List' });
    expect(screen.queryByText('Set Up Your Shared Watchbook')).toBeNull();
    expect(screen.queryByText('Set Up Your First Watchlist')).toBeNull();
    expect(screen.getByText('Your Queue is Empty')).toBeTruthy();
    expect(state.teams[0]?.kind).toBe('personal');

    // Open header ListSwitcher -> create a Couple list ("Leo & Lívia")
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New List' }));

    const listsDialog1 = await screen.findByRole('dialog', {
      name: 'Lists & Sharing',
    });
    // Couple is selected by default on Create tab, click explicitly to be certain
    fireEvent.click(
      within(listsDialog1).getByRole('button', { name: /Couple/i }),
    );
    fireEvent.change(within(listsDialog1).getByLabelText('List Name'), {
      target: { value: 'Leo & Lívia' },
    });
    fireEvent.click(
      within(listsDialog1).getByRole('button', { name: 'Create List' }),
    );

    await screen.findByRole('heading', { name: 'Leo & Lívia' });
    expect(
      state.teams.find((t) => t.name === 'Leo & Lívia')?.kind,
    ).toBe('couple');

    // Create a Friends list ("Movie Night") via ListSwitcher
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New List' }));

    const listsDialog2 = await screen.findByRole('dialog', {
      name: 'Lists & Sharing',
    });
    fireEvent.click(
      within(listsDialog2).getByRole('button', { name: /Friends/i }),
    );
    fireEvent.change(within(listsDialog2).getByLabelText('List Name'), {
      target: { value: 'Movie Night' },
    });
    fireEvent.click(
      within(listsDialog2).getByRole('button', { name: 'Create List' }),
    );

    await screen.findByRole('heading', { name: 'Movie Night' });
    expect(
      state.teams.find((t) => t.name === 'Movie Night')?.kind,
    ).toBe('friends');

    // Switch back to Couple list ("Leo & Lívia") in 1 click via ListSwitcher
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    const switchMenu = await screen.findByRole('menu', { name: 'Your Lists' });
    fireEvent.click(
      within(switchMenu).getByRole('menuitemradio', { name: /Leo & Lívia/i }),
    );
    await screen.findByRole('heading', { name: 'Leo & Lívia' });

    // Open Lists & Sharing to generate an invite code for the Couple list
    fireEvent.click(screen.getByRole('button', { name: 'Lists & Sharing' }));
    const listsDialogManage = await screen.findByRole('dialog', {
      name: 'Lists & Sharing',
    });
    await within(listsDialogManage).findByText('Invite Your Partner');
    fireEvent.click(
      within(listsDialogManage).getByRole('button', {
        name: 'Generate Invite Code',
      }),
    );
    await within(listsDialogManage).findByText('COUPLE77');
    fireEvent.click(
      within(listsDialogManage).getByRole('button', { name: 'Close' }),
    );

    // Switch to Friends list ("Movie Night") and simulate reload -> resumes last active list ("Movie Night")
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    const switchMenu2 = await screen.findByRole('menu', { name: 'Your Lists' });
    fireEvent.click(
      within(switchMenu2).getByRole('menuitemradio', { name: /Movie Night/i }),
    );
    await screen.findByRole('heading', { name: 'Movie Night' });

    view.unmount();
    renderWatchbookApp();

    await screen.findByRole('heading', { name: 'Movie Night' });
  });

  it('renders UpNext episode status & watch providers, updates progress, handles 409 conflict, reorders queue, and advances to Diary', async () => {
    const today = getLocalIsoDate(new Date());
    const user: User = {
      id: 'user-1',
      email: 'ana@example.com',
      displayName: 'Ana',
      createdAt: '2026-12-28T09:00:00.000Z',
    };
    const team: TeamSummary = {
      id: 'team-1',
      name: 'Friday Queue',
      preferredCountry: 'BR',
      queueVersion: 1,
      members: [
        {
          userId: user.id,
          displayName: user.displayName,
          email: user.email,
          role: 'owner',
          joinedAt: '2026-12-28T09:00:00.000Z',
        },
      ],
    };

    const items: WatchItem[] = [
      {
        id: 'item-1',
        teamId: team.id,
        mediaType: 'series',
        title: 'Severance',
        year: 2022,
        externalIds: { imdbId: 'tt11280740', tvmazeId: 44933 },
        position: 0,
        status: 'watching',
        seriesProgress: { currentSeason: 1, currentEpisode: 1 },
        version: 1,
        addedByUserId: user.id,
        updatedByUserId: user.id,
        createdAt: '2026-12-28T09:00:00.000Z',
        updatedAt: '2026-12-28T09:00:00.000Z',
        completedAt: null,
        mediaInfo: {
          cacheKey: 'series:tt11280740:BR',
          lastCheckedDate: today,
          lastCheckedAt: `${today}T10:00:00.000Z`,
          nextEpisode: {
            season: 2,
            episode: 4,
            title: "Woe's Hollow",
            airDate: today,
            releaseStatus: 'aired_today',
          },
          watchProviders: [
            {
              providerName: 'Apple TV+',
              shortName: 'atp',
              monetizationType: 'flatrate',
              country: 'BR',
            },
          ],
          providerSource: 'justwatch',
          episodeSource: 'tvmaze',
        },
      },
      {
        id: 'item-2',
        teamId: team.id,
        mediaType: 'movie',
        title: 'Inception',
        year: 2010,
        externalIds: { imdbId: 'tt1375666' },
        position: 1,
        status: 'queued',
        version: 1,
        addedByUserId: user.id,
        updatedByUserId: user.id,
        createdAt: '2026-12-28T09:01:00.000Z',
        updatedAt: '2026-12-28T09:01:00.000Z',
        completedAt: null,
        mediaInfo: {
          cacheKey: 'movie:tt1375666:BR',
          lastCheckedDate: today,
          lastCheckedAt: `${today}T10:00:00.000Z`,
          watchProviders: [
            {
              providerName: 'Max',
              shortName: 'max',
              monetizationType: 'flatrate',
              country: 'BR',
            },
          ],
          providerSource: 'justwatch',
        },
      },
    ];

    const state: MockBackendState = {
      user,
      teams: [team],
      items,
      queueVersion: 1,
      forceNextReorderConflict: false,
      forceNextItemError: null,
      refreshDailyCalls: [],
      mutationCountryQueries: [],
    };

    await setStoredToken('tok-1');
    globalThis.fetch = createMockApiFetch(state);

    renderWatchbookApp();

    // Queue-first default: team without schedulePrefs starts in Queue mode with persistent "Add routine" button (no forced weekend schedule)
    await screen.findByRole('region', { name: 'Ordered Watch Queue' });
    expect(screen.queryByRole('region', { name: 'Watch Calendar' })).toBeNull();
    expect(
      screen.getAllByRole('button', { name: /Add routine/i }).length,
    ).toBeGreaterThan(0);

    const navButtonsBefore = Array.from(
      screen
        .getByRole('navigation', { name: 'Primary Navigation' })
        .querySelectorAll('button'),
    ).map((btn) => btn.textContent?.trim() ?? '');
    expect(navButtonsBefore).toHaveLength(2);
    expect(navButtonsBefore[0]).toMatch(/^Queue \(/);
    expect(navButtonsBefore[1]).toBe('Library');

    const hero = await screen.findByRole('region', { name: 'Up Next' });
    await waitFor(() => {
      expect(hero.textContent).toContain('Severance');
      expect(hero.textContent).toContain('Aired Today');
      expect(hero.textContent).toContain('Apple TV+');
    });

    // Adding a routine transitions to Schedule + desktop Queue sidebar (with synced order) + Queue <-> Schedule switcher
    fireEvent.click(screen.getAllByRole('button', { name: /Add routine/i })[0]!);
    const routineDialog = await screen.findByRole('dialog', {
      name: 'Watch Routine',
    });
    fireEvent.click(
      within(routineDialog).getByRole('button', { name: /Sat & Sun · 3.5h/i }),
    );
    fireEvent.click(
      within(routineDialog).getByRole('button', { name: /Save Routine/i }),
    );

    await screen.findByRole('region', { name: 'Watch Calendar' });
    const navButtonsAfter = Array.from(
      screen
        .getByRole('navigation', { name: 'Primary Navigation' })
        .querySelectorAll('button'),
    ).map((btn) => btn.textContent?.trim() ?? '');
    expect(navButtonsAfter).toHaveLength(2);
    expect(navButtonsAfter[0]).toMatch(/^Schedule \(/);
    expect(navButtonsAfter[1]).toBe('Library');

    // Desktop right-hand Queue sidebar is mounted with synced order (#1 Severance, #2 Inception)
    const queueSidebar = screen.getByRole('complementary', {
      name: 'Watch Queue',
    });
    expect(queueSidebar.textContent).toContain('Severance');
    expect(queueSidebar.textContent).toContain('Inception');

    // View switcher allows toggling to Queue view and back to Schedule with synchronized order
    const switcher = screen.getByRole('group', { name: 'View mode' });
    fireEvent.click(
      within(switcher).getByRole('button', { name: /^Queue \(2\)$/i }),
    );
    const fullQueue = await screen.findByRole('region', {
      name: 'Ordered Watch Queue',
    });
    expect(fullQueue.textContent).toContain('Severance');
    expect(fullQueue.textContent).toContain('Inception');

    fireEvent.click(
      within(switcher).getByRole('button', { name: /^Schedule$/i }),
    );
    await screen.findByRole('region', { name: 'Watch Calendar' });

    // Clicking a title in the schedule opens the full detail modal
    fireEvent.click(screen.getAllByRole('button', { name: 'Inception' })[0]!);
    const detailModal = await screen.findByRole('dialog', {
      name: 'Inception details',
    });
    expect(detailModal.textContent).toContain('Max');
    fireEvent.click(within(detailModal).getByRole('button', { name: 'Close' }));

    // Bump series episode progress (+1 Ep -> opens confirmation modal -> confirms S01E02)
    fireEvent.click(screen.getByRole('button', { name: '+1 Ep' }));
    const epConfirmDialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(epConfirmDialog).getByRole('button', {
        name: /Yes, watched S01E02/i,
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: 'Up Next' }).textContent,
      ).toContain('S01E02');
    });

    // 409 VERSION_CONFLICT recovery notice on stale reorder
    state.forceNextReorderConflict = true;
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Move Inception to top' })[0]!,
    );
    await screen.findByText('List updated with latest changes');

    // Reorder succeeds on retry -> Inception becomes Up Next #1 (synced across hero, calendar & sidebar)
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Move Inception to top' })[0]!,
    );
    await waitFor(() => {
      const currentHero = screen.getByRole('region', { name: 'Up Next' });
      expect(currentHero.textContent).toContain('Inception');
      expect(currentHero.textContent).toContain('Max');
    });

    // Complete & Advance -> requires confirmation -> Inception moves to Diary, Severance returns to Up Next #1
    fireEvent.click(
      screen.getByRole('button', { name: /Complete & Advance/i }),
    );
    const movieConfirmDialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(movieConfirmDialog).getByRole('button', {
        name: /Yes, I watched it/i,
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: 'Up Next' }).textContent,
      ).toContain('Severance');
    });

    // Diary is not in the main nav; it is accessible from Settings
    expect(screen.queryByRole('button', { name: /Diary \(1\)/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByText('Diary (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Open Diary' }));
    await waitFor(() => {
      expect(screen.getByText('Inception')).toBeTruthy();
    });
  });

  it('handles EditItemModal 500 error inline and closes cleanly on 409 VERSION_CONFLICT with partner update notice', async () => {
    const today = getLocalIsoDate(new Date());
    const user: User = {
      id: 'user-1',
      email: 'ana@example.com',
      displayName: 'Ana',
      createdAt: '2026-12-28T09:00:00.000Z',
    };
    const team: TeamSummary = {
      id: 'team-1',
      name: 'Edit Conflict Team',
      preferredCountry: 'BR',
      queueVersion: 1,
      members: [
        {
          userId: user.id,
          displayName: user.displayName,
          email: user.email,
          role: 'owner',
          joinedAt: '2026-12-28T09:00:00.000Z',
        },
      ],
    };

    const items: WatchItem[] = [
      {
        id: 'item-1',
        teamId: team.id,
        mediaType: 'series',
        title: 'Severance',
        year: 2022,
        externalIds: { imdbId: 'tt11280740' },
        position: 0,
        status: 'watching',
        seriesProgress: { currentSeason: 1, currentEpisode: 1 },
        notes: 'Initial note',
        version: 1,
        addedByUserId: user.id,
        updatedByUserId: user.id,
        createdAt: '2026-12-28T09:00:00.000Z',
        updatedAt: '2026-12-28T09:00:00.000Z',
        completedAt: null,
        mediaInfo: {
          cacheKey: 'series:tt11280740:BR',
          lastCheckedDate: today,
          lastCheckedAt: `${today}T10:00:00.000Z`,
          watchProviders: [],
          providerSource: 'justwatch',
        },
      },
    ];

    const state: MockBackendState = {
      user,
      teams: [team],
      items,
      queueVersion: 1,
      forceNextReorderConflict: false,
      forceNextItemError: null,
      refreshDailyCalls: [],
      mutationCountryQueries: [],
    };

    await setStoredToken('tok-1');
    globalThis.fetch = createMockApiFetch(state);

    renderWatchbookApp();

    const hero = await screen.findByRole('region', { name: 'Up Next' });
    await waitFor(() => {
      expect(hero.textContent).toContain('Severance');
    });

    // Open Edit modal
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Edit Severance' })[0]!,
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Edit Severance',
    });

    // 1. Server 500 keeps modal open and displays role="alert" error message
    state.forceNextItemError = 500;
    fireEvent.change(screen.getByLabelText('Notes'), {
      target: { value: 'My edit' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    const alertBox = await screen.findByRole('alert');
    expect(alertBox.textContent).toContain('Database temporarily unavailable');
    expect(screen.getByRole('dialog', { name: 'Edit Severance' })).toBe(dialog);

    // 2. Server 409 VERSION_CONFLICT closes modal cleanly, updates UI with latest server snapshot, and shows notice
    state.forceNextItemError = 409;
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Edit Severance' }),
      ).toBeNull();
    });
    await screen.findByText('List updated with latest changes');
    await waitFor(() => {
      expect(hero.textContent).toContain('Partner saved newer note');
    });
  });

  it('persists country override (BR -> US), keys daily refresh per country, and preserves ?country=US across mutations', async () => {
    const today = getLocalIsoDate(new Date());
    const user: User = {
      id: 'user-1',
      email: 'ana@example.com',
      displayName: 'Ana',
      createdAt: '2026-12-28T09:00:00.000Z',
    };
    const team: TeamSummary = {
      id: 'team-1',
      name: 'Region Sync Team',
      preferredCountry: 'BR',
      queueVersion: 1,
      members: [
        {
          userId: user.id,
          displayName: user.displayName,
          email: user.email,
          role: 'owner',
          joinedAt: '2026-12-28T09:00:00.000Z',
        },
      ],
    };

    const brItems: WatchItem[] = [
      {
        id: 'item-1',
        teamId: team.id,
        mediaType: 'series',
        title: 'Severance',
        year: 2022,
        externalIds: { imdbId: 'tt11280740' },
        position: 0,
        status: 'watching',
        seriesProgress: { currentSeason: 1, currentEpisode: 1 },
        version: 1,
        addedByUserId: user.id,
        updatedByUserId: user.id,
        createdAt: '2026-12-28T09:00:00.000Z',
        updatedAt: '2026-12-28T09:00:00.000Z',
        completedAt: null,
        mediaInfo: {
          cacheKey: 'series:tt11280740:BR',
          lastCheckedDate: today,
          lastCheckedAt: `${today}T10:00:00.000Z`,
          watchProviders: [
            {
              providerName: 'Globoplay',
              shortName: 'gbp',
              monetizationType: 'flatrate',
              country: 'BR',
            },
          ],
          providerSource: 'justwatch',
        },
      },
      {
        id: 'item-2',
        teamId: team.id,
        mediaType: 'movie',
        title: 'Arrival',
        year: 2016,
        externalIds: { imdbId: 'tt2543164' },
        position: 1,
        status: 'queued',
        version: 1,
        addedByUserId: user.id,
        updatedByUserId: user.id,
        createdAt: '2026-12-28T09:01:00.000Z',
        updatedAt: '2026-12-28T09:01:00.000Z',
        completedAt: null,
        mediaInfo: {
          cacheKey: 'movie:tt2543164:BR',
          lastCheckedDate: today,
          lastCheckedAt: `${today}T10:00:00.000Z`,
          watchProviders: [
            {
              providerName: 'Telecine',
              shortName: 'tlc',
              monetizationType: 'flatrate',
              country: 'BR',
            },
          ],
          providerSource: 'justwatch',
        },
      },
    ];

    const usItems: WatchItem[] = [
      {
        ...brItems[0]!,
        mediaInfo: {
          cacheKey: 'series:tt11280740:US',
          lastCheckedDate: today,
          lastCheckedAt: `${today}T10:00:00.000Z`,
          watchProviders: [
            {
              providerName: 'Hulu',
              shortName: 'hlu',
              monetizationType: 'flatrate',
              country: 'US',
            },
          ],
          providerSource: 'justwatch',
        },
      },
      {
        ...brItems[1]!,
        mediaInfo: {
          cacheKey: 'movie:tt2543164:US',
          lastCheckedDate: today,
          lastCheckedAt: `${today}T10:00:00.000Z`,
          watchProviders: [
            {
              providerName: 'Paramount+',
              shortName: 'pmp',
              monetizationType: 'flatrate',
              country: 'US',
            },
          ],
          providerSource: 'justwatch',
        },
      },
    ];

    const state: MockBackendState = {
      user,
      teams: [team],
      items: brItems,
      queueVersion: 1,
      forceNextReorderConflict: false,
      forceNextItemError: null,
      refreshDailyCalls: [],
      mutationCountryQueries: [],
      itemsByCountry: {
        BR: brItems,
        US: usItems,
      },
    };

    await setStoredToken('tok-1');
    globalThis.fetch = createMockApiFetch(state);

    renderWatchbookApp();

    const hero = await screen.findByRole('region', { name: 'Up Next' });
    await waitFor(() => {
      expect(hero.textContent).toContain('Globoplay');
      expect(
        window.localStorage.getItem(`watchbook_last_refresh_${team.id}_BR`),
      ).toBe(today);
    });

    // Switch region BR -> US in SettingsModal on same calendar day
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByRole('dialog', { name: 'Settings' });
    fireEvent.change(screen.getByLabelText(/Streaming Region/i), {
      target: { value: 'US' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Close settings modal' }),
    );

    // Switching to US triggers refresh-daily for US on same day and stores per-country key
    await waitFor(() => {
      expect(state.refreshDailyCalls.some((c) => c.country === 'US')).toBe(
        true,
      );
      expect(
        window.localStorage.getItem(`watchbook_last_refresh_${team.id}_US`),
      ).toBe(today);
      expect(
        screen.getByRole('region', { name: 'Up Next' }).textContent,
      ).toContain('Hulu');
    });

    // Subsequent mutations (+1 Ep with confirmation, Edit, Reorder) pass ?country=US and preserve US providers
    fireEvent.click(screen.getByRole('button', { name: '+1 Ep' }));
    const confirmUsEp = await screen.findByRole('dialog');
    fireEvent.click(
      within(confirmUsEp).getByRole('button', { name: /Yes, watched S01E02/i }),
    );
    await waitFor(() => {
      const currentHero = screen.getByRole('region', { name: 'Up Next' });
      expect(currentHero.textContent).toContain('S01E02');
      expect(currentHero.textContent).toContain('Hulu');
    });

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Edit Severance' })[0]!,
    );
    await screen.findByRole('dialog', { name: 'Edit Severance' });
    fireEvent.change(screen.getByLabelText('Notes'), {
      target: { value: 'US check' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      const currentHero = screen.getByRole('region', { name: 'Up Next' });
      expect(currentHero.textContent).toContain('US check');
      expect(currentHero.textContent).toContain('Hulu');
    });

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Move Arrival to top' })[0]!,
    );
    await waitFor(() => {
      const currentHero = screen.getByRole('region', { name: 'Up Next' });
      expect(currentHero.textContent).toContain('Arrival');
      expect(currentHero.textContent).toContain('Paramount+');
    });

    expect(state.mutationCountryQueries.length).toBeGreaterThanOrEqual(3);
    for (const q of state.mutationCountryQueries) {
      expect(q.country).toBe('US');
    }
  });
});
