import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  TeamKind,
  TeamSummary,
  UpdateTeamRequest,
  User,
} from '@watchbook/shared';
import { ApiError, api } from '../lib/api';
import {
  getStoredApiBaseUrlOverride,
  getStoredCountry,
  getStoredTeamId,
  getStoredToken,
  resolveApiBaseUrl,
  setStoredApiBaseUrlOverride,
  setStoredCountry,
  setStoredTeamId,
  setStoredToken,
} from '../lib/storage';

interface AuthContextValue {
  isLoading: boolean;
  user: User | null;
  teams: TeamSummary[];
  activeTeam: TeamSummary | null;
  activeTeamId: string | null;
  country: string;
  apiBaseUrlOverride: string;
  resolvedApiBaseUrl: string;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    displayName: string,
    personalListName?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  selectTeam: (teamId: string) => Promise<void>;
  createTeam: (
    name: string,
    options?:
      | string
      | { kind?: TeamKind; iconUrl?: string | null; preferredCountry?: string },
  ) => Promise<TeamSummary>;
  updateTeam: (
    teamId: string,
    patch: UpdateTeamRequest,
  ) => Promise<TeamSummary>;
  deleteTeam: (teamId: string) => Promise<void>;
  acceptInvite: (code: string) => Promise<TeamSummary>;
  setCountry: (country: string) => Promise<void>;
  setApiBaseUrlOverride: (url: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  const [country, setCountryState] = useState<string>('BR');
  const [apiBaseUrlOverride, setApiBaseUrlOverrideState] = useState<string>('');
  const [resolvedApiBaseUrl, setResolvedApiBaseUrl] = useState<string>('/api');

  const activeTeamIdRef = useRef<string | null>(activeTeamId);
  activeTeamIdRef.current = activeTeamId;
  const teamsRef = useRef<TeamSummary[]>(teams);
  teamsRef.current = teams;
  const activeTeamSyncChainRef = useRef<Promise<void>>(Promise.resolve());

  const resolveActiveTeam = useCallback(
    async (
      availableTeams: TeamSummary[],
      preferredTeamId?: string | null,
      serverLastActiveTeamId?: string | null,
    ): Promise<string | null> => {
      if (availableTeams.length === 0) {
        await setStoredTeamId(null);
        return null;
      }

      if (
        preferredTeamId &&
        availableTeams.some((t) => t.id === preferredTeamId)
      ) {
        await setStoredTeamId(preferredTeamId);
        return preferredTeamId;
      }

      if (
        serverLastActiveTeamId &&
        availableTeams.some((t) => t.id === serverLastActiveTeamId)
      ) {
        await setStoredTeamId(serverLastActiveTeamId);
        return serverLastActiveTeamId;
      }

      try {
        const { team } = await api.getCurrentTeam();
        if (availableTeams.some((t) => t.id === team.id)) {
          await setStoredTeamId(team.id);
          return team.id;
        }
      } catch {
        // Fall back to personal or first available team
      }

      const fallbackId =
        availableTeams.find((t) => t.kind === 'personal')?.id ??
        availableTeams[0]?.id ??
        null;
      await setStoredTeamId(fallbackId);
      return fallbackId;
    },
    [],
  );

  const bootstrap = useCallback(async () => {
    setIsLoading(true);
    try {
      const [token, savedTeamId, savedCountry, savedOverride, resolved] =
        await Promise.all([
          getStoredToken(),
          getStoredTeamId(),
          getStoredCountry(),
          getStoredApiBaseUrlOverride(),
          resolveApiBaseUrl(),
        ]);

      setCountryState(savedCountry);
      setApiBaseUrlOverrideState(savedOverride);
      setResolvedApiBaseUrl(resolved);

      if (!token) {
        setUser(null);
        setTeams([]);
        setActiveTeamId(null);
        return;
      }

      const me = await api.getMe();
      setUser(me.user);
      setTeams(me.teams);
      const chosenTeamId = await resolveActiveTeam(
        me.teams,
        savedTeamId,
        me.user.lastActiveTeamId,
      );
      setActiveTeamId(chosenTeamId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await setStoredToken(null);
        await setStoredTeamId(null);
        setUser(null);
        setTeams([]);
        setActiveTeamId(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [resolveActiveTeam]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const refreshAuth = useCallback(async () => {
    const token = await getStoredToken();
    if (!token) return;
    try {
      const me = await api.getMe();
      const savedTeamId = await getStoredTeamId();
      const chosenTeamId = await resolveActiveTeam(
        me.teams,
        activeTeamIdRef.current ?? savedTeamId,
        me.user.lastActiveTeamId,
      );
      setUser(me.user);
      setTeams(me.teams);
      setActiveTeamId(chosenTeamId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await setStoredToken(null);
        await setStoredTeamId(null);
        setUser(null);
        setTeams([]);
        setActiveTeamId(null);
      }
    }
  }, [resolveActiveTeam]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.login({ email, password });
      await setStoredToken(res.token);
      const chosenTeamId = await resolveActiveTeam(
        res.teams,
        res.user.lastActiveTeamId ?? null,
        res.user.lastActiveTeamId ?? null,
      );
      queryClient.clear();
      setUser(res.user);
      setTeams(res.teams);
      setActiveTeamId(chosenTeamId);
    },
    [queryClient, resolveActiveTeam],
  );

  const register = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      personalListName?: string,
    ) => {
      const trimmedListName = personalListName?.trim();
      const res = await api.register({
        email,
        password,
        displayName,
        ...(trimmedListName ? { personalListName: trimmedListName } : {}),
        preferredCountry: country,
      });
      await setStoredToken(res.token);
      const chosenTeamId =
        res.user.lastActiveTeamId &&
        res.teams.some((t) => t.id === res.user.lastActiveTeamId)
          ? res.user.lastActiveTeamId
          : (res.teams.find((t) => t.kind === 'personal')?.id ??
            res.teams[0]?.id ??
            null);
      await setStoredTeamId(chosenTeamId);
      queryClient.clear();
      setUser(res.user);
      setTeams(res.teams);
      setActiveTeamId(chosenTeamId);
    },
    [country, queryClient],
  );

  const logout = useCallback(async () => {
    await setStoredToken(null);
    await setStoredTeamId(null);
    setUser(null);
    setTeams([]);
    setActiveTeamId(null);
    queryClient.clear();
  }, [queryClient]);

  const selectTeam = useCallback(async (teamId: string) => {
    activeTeamIdRef.current = teamId;
    setActiveTeamId(teamId);
    setUser((prev) => (prev ? { ...prev, lastActiveTeamId: teamId } : prev));
    await setStoredTeamId(teamId);
    activeTeamSyncChainRef.current = activeTeamSyncChainRef.current
      .then(async () => {
        if (activeTeamIdRef.current !== teamId) return;
        await api.setActiveTeam(teamId);
      })
      .catch(() => {
        // Keep UI switch instant even if offline or request fails
      });
  }, []);

  const createTeam = useCallback(
    async (
      name: string,
      options?:
        | string
        | {
            kind?: TeamKind;
            iconUrl?: string | null;
            preferredCountry?: string;
          },
    ) => {
      const kind = typeof options === 'object' ? options?.kind : undefined;
      const iconUrl =
        typeof options === 'object' ? options?.iconUrl : undefined;
      const preferredCountry =
        typeof options === 'string'
          ? options
          : (options?.preferredCountry ?? country);
      const { team } = await api.createTeam({
        name,
        ...(kind ? { kind } : {}),
        ...(iconUrl ? { iconUrl } : {}),
        preferredCountry,
      });
      setTeams((prev) => [team, ...prev.filter((t) => t.id !== team.id)]);
      setActiveTeamId(team.id);
      setUser((prev) => (prev ? { ...prev, lastActiveTeamId: team.id } : prev));
      await setStoredTeamId(team.id);
      return team;
    },
    [country],
  );

  const updateTeam = useCallback(
    async (teamId: string, patch: UpdateTeamRequest) => {
      const { team } = await api.updateTeam(teamId, patch);
      setTeams((prev) => prev.map((t) => (t.id === team.id ? team : t)));
      return team;
    },
    [],
  );

  const deleteTeam = useCallback(
    async (teamId: string) => {
      const res = await api.deleteTeam(teamId);
      const remaining = teamsRef.current.filter((t) => t.id !== teamId);
      setTeams((prev) => prev.filter((t) => t.id !== teamId));
      const nextActiveId =
        res.activeTeamId && remaining.some((t) => t.id === res.activeTeamId)
          ? res.activeTeamId
          : (remaining[0]?.id ?? null);
      activeTeamIdRef.current = nextActiveId;
      setActiveTeamId(nextActiveId);
      setUser((prev) =>
        prev ? { ...prev, lastActiveTeamId: nextActiveId } : prev,
      );
      await setStoredTeamId(nextActiveId);
      queryClient.removeQueries({ queryKey: ['watchlist', teamId] });
    },
    [queryClient],
  );

  const acceptInvite = useCallback(async (code: string) => {
    const { team } = await api.acceptInvite({ code });
    setTeams((prev) => [team, ...prev.filter((t) => t.id !== team.id)]);
    setActiveTeamId(team.id);
    setUser((prev) => (prev ? { ...prev, lastActiveTeamId: team.id } : prev));
    await setStoredTeamId(team.id);
    return team;
  }, []);

  const setCountry = useCallback(async (nextCountry: string) => {
    const normalized = nextCountry.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(normalized)) return;
    setCountryState(normalized);
    await setStoredCountry(normalized);
  }, []);

  const setApiBaseUrlOverride = useCallback(async (url: string) => {
    await setStoredApiBaseUrlOverride(url);
    setApiBaseUrlOverrideState(url.trim());
    const resolved = await resolveApiBaseUrl();
    setResolvedApiBaseUrl(resolved);
  }, []);

  const activeTeam = useMemo(
    () => teams.find((t) => t.id === activeTeamId) ?? null,
    [teams, activeTeamId],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      user,
      teams,
      activeTeam,
      activeTeamId,
      country,
      apiBaseUrlOverride,
      resolvedApiBaseUrl,
      login,
      register,
      logout,
      refreshAuth,
      selectTeam,
      createTeam,
      updateTeam,
      deleteTeam,
      acceptInvite,
      setCountry,
      setApiBaseUrlOverride,
    }),
    [
      isLoading,
      user,
      teams,
      activeTeam,
      activeTeamId,
      country,
      apiBaseUrlOverride,
      resolvedApiBaseUrl,
      login,
      register,
      logout,
      refreshAuth,
      selectTeam,
      createTeam,
      updateTeam,
      deleteTeam,
      acceptInvite,
      setCountry,
      setApiBaseUrlOverride,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
