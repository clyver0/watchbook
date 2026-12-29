import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TeamSummary, User } from '@watchbook/shared';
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
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  selectTeam: (teamId: string) => Promise<void>;
  createTeam: (name: string, preferredCountry?: string) => Promise<TeamSummary>;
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

  const resolveActiveTeam = useCallback(
    async (
      availableTeams: TeamSummary[],
      preferredTeamId?: string | null,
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

      try {
        const { team } = await api.getCurrentTeam();
        await setStoredTeamId(team.id);
        return team.id;
      } catch {
        const fallbackId = availableTeams[0]?.id ?? null;
        await setStoredTeamId(fallbackId);
        return fallbackId;
      }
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
      const chosenTeamId = await resolveActiveTeam(me.teams, savedTeamId);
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
      setUser(me.user);
      setTeams(me.teams);
      const savedTeamId = await getStoredTeamId();
      const chosenTeamId = await resolveActiveTeam(
        me.teams,
        activeTeamId ?? savedTeamId,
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
    }
  }, [activeTeamId, resolveActiveTeam]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.login({ email, password });
      await setStoredToken(res.token);
      setUser(res.user);
      setTeams(res.teams);
      const chosenTeamId = await resolveActiveTeam(res.teams, null);
      setActiveTeamId(chosenTeamId);
      queryClient.clear();
    },
    [queryClient, resolveActiveTeam],
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string) => {
      const res = await api.register({ email, password, displayName });
      await setStoredToken(res.token);
      setUser(res.user);
      setTeams(res.teams);
      const chosenTeamId = await resolveActiveTeam(res.teams, null);
      setActiveTeamId(chosenTeamId);
      queryClient.clear();
    },
    [queryClient, resolveActiveTeam],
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
    setActiveTeamId(teamId);
    await setStoredTeamId(teamId);
  }, []);

  const createTeam = useCallback(
    async (name: string, preferredCountry?: string) => {
      const { team } = await api.createTeam({
        name,
        preferredCountry: preferredCountry ?? country,
      });
      setTeams((prev) => [team, ...prev.filter((t) => t.id !== team.id)]);
      setActiveTeamId(team.id);
      await setStoredTeamId(team.id);
      return team;
    },
    [country],
  );

  const acceptInvite = useCallback(async (code: string) => {
    const { team } = await api.acceptInvite({ code });
    setTeams((prev) => [team, ...prev.filter((t) => t.id !== team.id)]);
    setActiveTeamId(team.id);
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
