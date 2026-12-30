// @vitest-environment jsdom
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { TeamKind, TeamSummary, User } from '@watchbook/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthScreen } from '../src/components/AuthScreen';
import { ListSwitcher, type ListsModalTab } from '../src/components/ListSwitcher';
import { ListsModal } from '../src/components/ListsModal';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { I18nProvider } from '../src/context/I18nContext';
import {
  setStoredLanguagePreference,
  setStoredTeamId,
  setStoredToken,
} from '../src/lib/storage';

interface MockServerState {
  user: User;
  teams: TeamSummary[];
  activeRequests: string[];
  createRequests: Array<{ name: string; kind?: TeamKind; preferredCountry?: string }>;
  updateRequests: Array<{ teamId: string; name?: string; kind?: TeamKind }>;
  deleteRequests: string[];
}

function makeMember(
  userId: string,
  displayName: string,
  email: string,
  role: 'owner' | 'member' = 'owner',
) {
  return {
    userId,
    displayName,
    email,
    role,
    joinedAt: '2026-12-28T10:00:00.000Z',
  };
}

function createBaseState(overrides?: Partial<MockServerState>): MockServerState {
  const user: User = {
    id: 'user-1',
    email: 'leo@example.com',
    displayName: 'Leo',
    lastActiveTeamId: 'team-personal',
    createdAt: '2026-12-28T10:00:00.000Z',
  };
  const teams: TeamSummary[] = [
    {
      id: 'team-personal',
      name: 'My List',
      kind: 'personal',
      preferredCountry: 'BR',
      queueVersion: 1,
      members: [makeMember(user.id, user.displayName, user.email, 'owner')],
    },
    {
      id: 'team-couple',
      name: 'Leo & Lívia',
      kind: 'couple',
      preferredCountry: 'BR',
      queueVersion: 1,
      members: [
        makeMember(user.id, user.displayName, user.email, 'owner'),
        makeMember('user-2', 'Lívia', 'livia@example.com', 'member'),
      ],
    },
    {
      id: 'team-friends',
      name: 'Movie Night',
      kind: 'friends',
      preferredCountry: 'BR',
      queueVersion: 1,
      members: [
        makeMember(user.id, user.displayName, user.email, 'owner'),
        makeMember('user-3', 'Rafael', 'rafael@example.com', 'member'),
      ],
    },
  ];
  return {
    user,
    teams,
    activeRequests: [],
    createRequests: [],
    updateRequests: [],
    deleteRequests: [],
    ...overrides,
  };
}

function createMultiListFetch(state: MockServerState): typeof fetch {
  let seq = state.teams.length;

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

    if (method === 'POST' && path === '/api/auth/login') {
      return Response.json({
        token: 'tok-relogin',
        user: state.user,
        teams: state.teams,
      });
    }

    if (method === 'GET' && path === '/api/auth/me') {
      return Response.json({
        user: state.user,
        teams: state.teams,
      });
    }

    if (method === 'GET' && path === '/api/teams/current') {
      const team =
        state.teams.find((t) => t.id === state.user.lastActiveTeamId) ??
        state.teams[0];
      if (!team) {
        return Response.json({ code: 'NO_TEAM' }, { status: 404 });
      }
      return Response.json({ team });
    }

    if (method === 'PATCH' && path === '/api/teams/active') {
      const teamId = String(body.teamId);
      const team = state.teams.find((t) => t.id === teamId);
      if (!team) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      state.activeRequests.push(teamId);
      state.user = { ...state.user, lastActiveTeamId: teamId };
      return Response.json({ activeTeamId: teamId, team });
    }

    if (method === 'POST' && path === '/api/teams') {
      seq += 1;
      const kind = (body.kind as TeamKind | undefined) ?? 'custom';
      const preferredCountry = String(body.preferredCountry ?? 'BR');
      const team: TeamSummary = {
        id: `team-created-${seq}`,
        name: String(body.name),
        kind,
        preferredCountry,
        queueVersion: 1,
        members: [
          makeMember(
            state.user.id,
            state.user.displayName,
            state.user.email,
            'owner',
          ),
        ],
      };
      state.createRequests.push({
        name: team.name,
        kind: body.kind as TeamKind | undefined,
        preferredCountry,
      });
      state.teams = [...state.teams, team];
      state.user = { ...state.user, lastActiveTeamId: team.id };
      return Response.json({ team }, { status: 201 });
    }

    if (method === 'PATCH' && path.startsWith('/api/teams/')) {
      const teamId = decodeURIComponent(path.slice('/api/teams/'.length));
      const existing = state.teams.find((t) => t.id === teamId);
      if (!existing) {
        return Response.json({ error: 'Not found' }, { status: 404 });
      }
      const updated: TeamSummary = {
        ...existing,
        ...(typeof body.name === 'string' ? { name: body.name } : {}),
        ...(typeof body.kind === 'string'
          ? { kind: body.kind as TeamKind }
          : {}),
        ...(typeof body.iconUrl === 'string' ? { iconUrl: body.iconUrl } : {}),
      };
      if (body.iconUrl === null) {
        delete updated.iconUrl;
      }
      state.updateRequests.push({
        teamId,
        name: typeof body.name === 'string' ? body.name : undefined,
        kind: typeof body.kind === 'string' ? (body.kind as TeamKind) : undefined,
      });
      state.teams = state.teams.map((t) => (t.id === teamId ? updated : t));
      return Response.json({ team: updated });
    }

    if (method === 'DELETE' && path.startsWith('/api/teams/')) {
      const teamId = decodeURIComponent(path.slice('/api/teams/'.length));
      if (state.teams.length <= 1) {
        return Response.json(
          { error: 'Cannot remove your only list', code: 'CANNOT_DELETE_LAST_LIST' },
          { status: 400 },
        );
      }
      state.deleteRequests.push(teamId);
      state.teams = state.teams.filter((t) => t.id !== teamId);
      const nextActiveId =
        state.user.lastActiveTeamId &&
        state.teams.some((t) => t.id === state.user.lastActiveTeamId)
          ? state.user.lastActiveTeamId
          : (state.teams.find((t) => t.kind === 'personal')?.id ??
            state.teams[0]?.id ??
            null);
      state.user = { ...state.user, lastActiveTeamId: nextActiveId };
      return Response.json({
        deletedTeamId: teamId,
        activeTeamId: nextActiveId,
      });
    }

    return Response.json(
      { error: `Unhandled ${method} ${path}` },
      { status: 404 },
    );
  };
}

function MultiListHarness() {
  const { user, logout, isLoading } = useAuth();
  const [modal, setModal] = useState<{ open: boolean; tab: ListsModalTab }>({
    open: false,
    tab: 'manage',
  });

  if (isLoading) {
    return <div>Loading...</div>;
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <div>
      <header>
        <ListSwitcher
          connectionState="live"
          onOpenListsModal={(tab) => setModal({ open: true, tab })}
        />
        <button type="button" onClick={() => void logout()}>
          Sign Out
        </button>
      </header>
      <ListsModal
        isOpen={modal.open}
        initialTab={modal.tab}
        onClose={() => setModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}

function renderHarness() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AuthProvider>
          <MultiListHarness />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('Multi-List Switcher, Personal-First Framing & ListsModal', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    window.localStorage.clear();
  });

  it('uses personal-first framing without couple-only wording on AuthScreen and personal ListSwitcher header in both en and pt-BR', async () => {
    const state = createBaseState({
      teams: [
        {
          id: 'team-personal',
          name: 'My List',
          kind: 'personal',
          preferredCountry: 'BR',
          queueVersion: 1,
          members: [makeMember('user-1', 'Leo', 'leo@example.com', 'owner')],
        },
      ],
    });
    globalThis.fetch = createMultiListFetch(state);

    // 1. AuthScreen in EN -> personal-first tagline, no couple-only wording
    await setStoredLanguagePreference('en');
    const authView = renderHarness();

    const enTagline = await screen.findByText(
      'Organize your movies & series, track episodes, and share lists anytime.',
    );
    expect(enTagline.textContent).not.toMatch(/couple|partner/i);

    // Switch to PT-BR on AuthScreen -> personal-first tagline, no couple-only wording
    fireEvent.click(
      screen.getByRole('button', { name: /Mudar para Português/i }),
    );
    const ptTagline = await screen.findByText(
      'Organize seus filmes e séries, acompanhe episódios e compartilhe listas quando quiser.',
    );
    expect(ptTagline.textContent).not.toMatch(/casal|parceir/i);

    authView.unmount();

    // 2. Personal list header in EN
    await setStoredLanguagePreference('en');
    await setStoredToken('tok-1');
    const enHeaderView = renderHarness();

    await screen.findByRole('heading', { name: 'My List' });
    expect(screen.getByText('Personal · BR')).toBeTruthy();
    expect(screen.queryByText(/couple|partner/i)).toBeNull();
    enHeaderView.unmount();

    // 3. Personal list header in PT-BR
    state.teams[0] = { ...state.teams[0]!, name: 'Minha Lista' };
    await setStoredLanguagePreference('pt-BR');
    await setStoredToken('tok-1');
    renderHarness();

    await screen.findByRole('heading', { name: 'Minha Lista' });
    expect(screen.getByText('Pessoal · BR')).toBeTruthy();
    expect(screen.queryByText(/casal|parceir/i)).toBeNull();
  });

  it('switches between Personal, Couple, and Friends lists in 1 click via ListSwitcher', async () => {
    const state = createBaseState();
    await setStoredLanguagePreference('en');
    await setStoredToken('tok-1');
    globalThis.fetch = createMultiListFetch(state);

    renderHarness();

    await screen.findByRole('heading', { name: 'My List' });

    // Open menu -> shows Personal, Couple, Friends lists with Personal checked
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    const menu1 = await screen.findByRole('menu', { name: 'Your Lists' });
    const personalItem = within(menu1).getByRole('menuitemradio', {
      name: /My List/i,
    });
    const coupleItem = within(menu1).getByRole('menuitemradio', {
      name: /Leo & Lívia/i,
    });
    const friendsItem = within(menu1).getByRole('menuitemradio', {
      name: /Movie Night/i,
    });
    expect(personalItem.getAttribute('aria-checked')).toBe('true');
    expect(coupleItem.getAttribute('aria-checked')).toBe('false');
    expect(friendsItem.getAttribute('aria-checked')).toBe('false');

    // 1-click switch to Couple list
    fireEvent.click(coupleItem);
    await screen.findByRole('heading', { name: 'Leo & Lívia' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByText('Leo & Lívia · BR')).toBeTruthy();
    await waitFor(() => {
      expect(state.activeRequests).toContain('team-couple');
    });

    // 1-click switch to Friends list
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    const menu2 = await screen.findByRole('menu', { name: 'Your Lists' });
    fireEvent.click(
      within(menu2).getByRole('menuitemradio', { name: /Movie Night/i }),
    );
    await screen.findByRole('heading', { name: 'Movie Night' });
    expect(screen.getByText('Leo, Rafael · BR')).toBeTruthy();
    await waitFor(() => {
      expect(state.activeRequests).toContain('team-friends');
    });

    // 1-click switch back to Personal list
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    const menu3 = await screen.findByRole('menu', { name: 'Your Lists' });
    fireEvent.click(
      within(menu3).getByRole('menuitemradio', { name: /My List/i }),
    );
    await screen.findByRole('heading', { name: 'My List' });
    await waitFor(() => {
      expect(state.activeRequests).toEqual([
        'team-couple',
        'team-friends',
        'team-personal',
      ]);
    });
  });

  it('persists last active list across reload and across logout -> login using server lastActiveTeamId', async () => {
    const state = createBaseState();
    await setStoredLanguagePreference('en');
    await setStoredToken('tok-1');
    globalThis.fetch = createMultiListFetch(state);

    const view1 = renderHarness();
    await screen.findByRole('heading', { name: 'My List' });

    // Switch active list to Friends ("Movie Night")
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    const menu = await screen.findByRole('menu', { name: 'Your Lists' });
    fireEvent.click(
      within(menu).getByRole('menuitemradio', { name: /Movie Night/i }),
    );
    await screen.findByRole('heading', { name: 'Movie Night' });
    await waitFor(() => {
      expect(state.user.lastActiveTeamId).toBe('team-friends');
    });

    // 1. Reload with local storage intact -> resumes Movie Night
    view1.unmount();
    const view2 = renderHarness();
    await screen.findByRole('heading', { name: 'Movie Night' });

    // 2. Reload with cleared local teamId (fresh device) -> resumes Movie Night from server lastActiveTeamId
    view2.unmount();
    await setStoredTeamId(null);
    const view3 = renderHarness();
    await screen.findByRole('heading', { name: 'Movie Night' });

    // 3. Logout -> Login -> server lastActiveTeamId restores Movie Night
    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    await screen.findByText('Sign In to Watchbook');

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'leo@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret123' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Sign In to Watchbook' }),
    );

    await screen.findByRole('heading', { name: 'Movie Night' });
    view3.unmount();
  });

  it('creates Couple and Friends lists, renames/retypes a list, and deletes a non-last list via ListsModal', async () => {
    const state = createBaseState({
      teams: [
        {
          id: 'team-personal',
          name: 'My List',
          kind: 'personal',
          preferredCountry: 'BR',
          queueVersion: 1,
          members: [makeMember('user-1', 'Leo', 'leo@example.com', 'owner')],
        },
      ],
    });
    await setStoredLanguagePreference('en');
    await setStoredToken('tok-1');
    globalThis.fetch = createMultiListFetch(state);

    renderHarness();
    await screen.findByRole('heading', { name: 'My List' });

    // When only 1 list exists, Manage tab hides Delete List button
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Manage List' }));
    const manageOnlyOne = await screen.findByRole('dialog', {
      name: 'Lists & Sharing',
    });
    expect(
      within(manageOnlyOne).queryByRole('button', { name: 'Delete List' }),
    ).toBeNull();

    // Create a Couple list ("Leo & Lívia")
    fireEvent.click(within(manageOnlyOne).getByRole('tab', { name: 'New List' }));
    fireEvent.click(
      within(manageOnlyOne).getByRole('button', { name: /Couple/i }),
    );
    fireEvent.change(within(manageOnlyOne).getByLabelText('List Name'), {
      target: { value: 'Leo & Lívia' },
    });
    fireEvent.click(
      within(manageOnlyOne).getByRole('button', { name: 'Create List' }),
    );

    await screen.findByRole('heading', { name: 'Leo & Lívia' });
    expect(state.createRequests[0]).toEqual({
      name: 'Leo & Lívia',
      kind: 'couple',
      preferredCountry: 'BR',
    });

    // Create a Friends list ("Cinema Club")
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New List' }));
    const createFriendsDialog = await screen.findByRole('dialog', {
      name: 'Lists & Sharing',
    });
    fireEvent.click(
      within(createFriendsDialog).getByRole('button', { name: /Friends/i }),
    );
    fireEvent.change(within(createFriendsDialog).getByLabelText('List Name'), {
      target: { value: 'Cinema Club' },
    });
    fireEvent.click(
      within(createFriendsDialog).getByRole('button', { name: 'Create List' }),
    );

    await screen.findByRole('heading', { name: 'Cinema Club' });
    expect(state.createRequests[1]).toEqual({
      name: 'Cinema Club',
      kind: 'friends',
      preferredCountry: 'BR',
    });

    // Rename active list ("Cinema Club" -> "Sci-Fi Club") and change kind to Other ("custom")
    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Manage List' }));
    const manageDialog = await screen.findByRole('dialog', {
      name: 'Lists & Sharing',
    });
    fireEvent.change(within(manageDialog).getByLabelText('List Name'), {
      target: { value: 'Sci-Fi Club' },
    });
    fireEvent.click(
      within(manageDialog).getByRole('button', { name: /^Other$/i }),
    );
    fireEvent.click(within(manageDialog).getByRole('button', { name: 'Save' }));

    await within(manageDialog).findByText('List updated!');
    await screen.findByRole('heading', { name: 'Sci-Fi Club' });
    expect(state.updateRequests[0]).toEqual({
      teamId: 'team-created-3',
      name: 'Sci-Fi Club',
      kind: 'custom',
    });

    // Delete non-last list ("Sci-Fi Club") -> confirms deletion, falls back cleanly to My List
    fireEvent.click(
      within(manageDialog).getByRole('button', { name: 'Delete List' }),
    );
    expect(
      within(manageDialog).getByText('Delete "Sci-Fi Club"?'),
    ).toBeTruthy();
    fireEvent.click(
      within(manageDialog).getByRole('button', { name: 'Yes, delete list' }),
    );

    await screen.findByRole('heading', { name: 'My List' });
    expect(state.deleteRequests).toEqual(['team-created-3']);
    expect(state.teams.map((t) => t.name)).toEqual(['My List', 'Leo & Lívia']);
  });

  it('uploads and renders a custom image icon on a list via ListsModal', async () => {
    const state = createBaseState({
      teams: [
        {
          id: 'team-personal',
          name: 'My List',
          kind: 'personal',
          preferredCountry: 'BR',
          queueVersion: 1,
          members: [makeMember('user-1', 'Leo', 'leo@example.com', 'owner')],
        },
      ],
    });
    await setStoredLanguagePreference('en');
    await setStoredToken('tok-1');
    globalThis.fetch = createMultiListFetch(state);

    renderHarness();
    await screen.findByRole('heading', { name: 'My List' });

    fireEvent.click(screen.getByRole('button', { name: 'Switch active list' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Manage List' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Lists & Sharing',
    });

    const fileInput = within(dialog).getByLabelText(
      'Upload Image',
    ) as HTMLInputElement;
    const pngBytes = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      ),
      (c) => c.charCodeAt(0),
    );
    const pngFile = new File([pngBytes], 'avatar.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    await within(dialog).findByRole('button', { name: 'Remove' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await within(dialog).findByText('List updated!');

    const switcherBtn = screen.getByRole('button', {
      name: 'Switch active list',
    });
    const img = switcherBtn.querySelector('img');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toMatch(
      /^data:image\/(png|webp|jpeg);base64,/,
    );
  });
});
