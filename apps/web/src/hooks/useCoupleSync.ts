import { useCallback, useEffect, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useQueryClient } from '@tanstack/react-query';
import {
  getLocalIsoDate,
  isDailyRefreshNeeded,
  type SyncEvent,
  type WatchlistResponse,
} from '@watchbook/shared';
import { ApiError, api } from '../lib/api';
import {
  getLastDailyRefreshDate,
  setLastDailyRefreshDate,
} from '../lib/storage';
import { watchlistQueryKey } from './useWatchlist';

export type SyncConnectionState = 'disconnected' | 'connecting' | 'live';

interface UseCoupleSyncOptions {
  teamId: string | null;
  country: string;
  queueVersion: number;
  onTeamChanged?: () => void;
}

export function useCoupleSync({
  teamId,
  country,
  queueVersion,
  onTeamChanged,
}: UseCoupleSyncOptions) {
  const queryClient = useQueryClient();
  const [connectionState, setConnectionState] =
    useState<SyncConnectionState>('disconnected');
  const [isRefreshingDaily, setIsRefreshingDaily] = useState(false);

  const versionRef = useRef(queueVersion);
  versionRef.current = queueVersion;

  const activeTeamIdRef = useRef(teamId);
  activeTeamIdRef.current = teamId;

  const onTeamChangedRef = useRef(onTeamChanged);
  onTeamChangedRef.current = onTeamChanged;

  const refreshInFlightRef = useRef<Set<string>>(new Set());

  const catchUpWatchlist = useCallback(
    async (forceFetch = false) => {
      if (!teamId) return;
      const key = watchlistQueryKey(teamId, country);
      if (forceFetch) {
        await queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      try {
        const res = await api.getWatchlist({
          teamId,
          country,
          ifVersionAfter: versionRef.current,
        });
        if (!res.unchanged) {
          queryClient.setQueryData<WatchlistResponse>(key, res);
        }
      } catch {
        // Fallback to standard invalidation on transient fetch errors
        await queryClient.invalidateQueries({ queryKey: key });
      }
    },
    [country, queryClient, teamId],
  );

  const triggerDailyRefresh = useCallback(
    async (force = false) => {
      if (!teamId) return;
      const flightKey = `${teamId}:${country}`;
      if (refreshInFlightRef.current.has(flightKey)) return;
      const today = getLocalIsoDate();

      if (!force) {
        const lastDate = await getLastDailyRefreshDate(teamId, country);
        if (!isDailyRefreshNeeded(lastDate, today)) {
          return;
        }
      }

      refreshInFlightRef.current.add(flightKey);
      if (activeTeamIdRef.current === teamId) {
        setIsRefreshingDaily(true);
      }
      try {
        const res = await api.refreshDaily({
          teamId,
          clientToday: today,
          country,
          force,
        });
        await setLastDailyRefreshDate(teamId, country, today);
        const key = watchlistQueryKey(teamId, country);
        queryClient.setQueryData<WatchlistResponse>(key, (prev) => {
          if (!prev) {
            return {
              teamId,
              country,
              queueVersion:
                activeTeamIdRef.current === teamId ? versionRef.current : 1,
              unchanged: false,
              items: res.items,
            };
          }
          return {
            ...prev,
            unchanged: false,
            items: res.items,
          };
        });
      } catch {
        // Non-fatal: keep cached data until next foreground / manual refresh
      } finally {
        refreshInFlightRef.current.delete(flightKey);
        if (activeTeamIdRef.current === teamId) {
          setIsRefreshingDaily(false);
        }
      }
    },
    [country, queryClient, teamId],
  );

  // Daily refresh trigger on mount, country/team change, visibilitychange, and Capacitor appStateChange
  useEffect(() => {
    if (!teamId) return;

    void triggerDailyRefresh(false);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void triggerDailyRefresh(false);
        void catchUpWatchlist(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void triggerDailyRefresh(false);
          void catchUpWatchlist(false);
        }
      }).then((handle) => {
        appStateHandle = handle;
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (appStateHandle) {
        void appStateHandle.remove();
      }
    };
  }, [catchUpWatchlist, teamId, triggerDailyRefresh]);

  // SSE stream via short-lived ticket with graceful live-polling fallback for serverless/edge (Cloudflare Workers)
  useEffect(() => {
    if (!teamId) {
      setConnectionState('disconnected');
      return;
    }

    let cancelled = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let attempt = 0;

    const startPollingFallback = () => {
      if (cancelled || pollTimer !== null) return;
      setConnectionState('live');
      pollTimer = window.setInterval(() => {
        if (cancelled) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          return;
        }
        void catchUpWatchlist(false);
      }, 8_000);
    };

    const handleSyncPayload = (rawData: string) => {
      try {
        const event = JSON.parse(rawData) as SyncEvent;
        if (event.teamId !== teamId) return;

        if (event.type === 'team_changed') {
          onTeamChangedRef.current?.();
          return;
        }

        if (event.type === 'media_refreshed') {
          void catchUpWatchlist(true);
          return;
        }

        if (event.type === 'watchlist_changed') {
          if (event.queueVersion > versionRef.current) {
            void catchUpWatchlist(false);
          } else {
            void catchUpWatchlist(true);
          }
        }
      } catch {
        // Ignore malformed SSE comments or payloads
      }
    };

    const connect = async () => {
      if (cancelled) return;
      setConnectionState('connecting');

      try {
        const streamUrl = await api.createSyncStreamUrl(teamId);
        if (cancelled) return;

        const es = new EventSource(streamUrl);
        eventSource = es;

        es.onopen = () => {
          if (cancelled) return;
          attempt = 0;
          setConnectionState('live');
        };

        es.addEventListener('sync', (evt) => {
          if (evt instanceof MessageEvent && typeof evt.data === 'string') {
            handleSyncPayload(evt.data);
          }
        });

        es.onmessage = (evt) => {
          if (typeof evt.data === 'string') {
            handleSyncPayload(evt.data);
          }
        };

        es.onerror = () => {
          es.close();
          if (eventSource === es) {
            eventSource = null;
          }
          if (cancelled) return;
          setConnectionState('disconnected');
          const delay = Math.min(20_000, 2000 * 2 ** Math.min(attempt, 3));
          attempt += 1;
          reconnectTimer = window.setTimeout(() => {
            void connect();
          }, delay);
        };
      } catch (err) {
        if (cancelled) return;
        if (
          err instanceof ApiError &&
          (err.status === 501 || err.code === 'SSE_UNAVAILABLE')
        ) {
          startPollingFallback();
          return;
        }
        setConnectionState('disconnected');
        const delay = Math.min(20_000, 2000 * 2 ** Math.min(attempt, 3));
        attempt += 1;
        reconnectTimer = window.setTimeout(() => {
          void connect();
        }, delay);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      if (eventSource) {
        eventSource.close();
      }
      setConnectionState('disconnected');
    };
  }, [catchUpWatchlist, teamId]);

  return {
    connectionState,
    isRefreshingDaily,
    triggerDailyRefresh,
    catchUpWatchlist,
  };
}
