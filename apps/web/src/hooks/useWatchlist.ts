import { useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  reorderActiveItems,
  type AddWatchItemRequest,
  type UpdateWatchItemRequest,
  type WatchItem,
  type WatchlistResponse,
} from '@watchbook/shared';
import { api, isVersionConflictError } from '../lib/api';

export function watchlistQueryKey(teamId: string | null, country: string) {
  return ['watchlist', teamId, country] as const;
}

interface UseWatchlistOptions {
  teamId: string | null;
  country: string;
  conflictMessage?: string;
  onConflictNotice?: (message: string) => void;
}

export function useWatchlist({
  teamId,
  country,
  conflictMessage,
  onConflictNotice,
}: UseWatchlistOptions) {
  const queryClient = useQueryClient();
  const queryKey = watchlistQueryKey(teamId, country);
  const activeTeamIdRef = useRef(teamId);
  activeTeamIdRef.current = teamId;

  const query = useQuery({
    queryKey,
    enabled: Boolean(teamId),
    queryFn: () =>
      api.getWatchlist({
        teamId: teamId!,
        country,
      }),
    staleTime: 30_000,
  });

  const applyServerSnapshot = (
    targetTeamId: string | null,
    targetCountry: string,
    items: WatchItem[],
    queueVersion: number,
  ) => {
    if (!targetTeamId) return;
    queryClient.setQueryData<WatchlistResponse>(
      watchlistQueryKey(targetTeamId, targetCountry),
      {
        teamId: targetTeamId,
        country: targetCountry,
        queueVersion,
        unchanged: false,
        items,
      },
    );
  };

  const addItemMutation = useMutation({
    onMutate: (payload: AddWatchItemRequest) => ({
      originTeamId: payload.teamId ?? teamId,
      originCountry: payload.country ?? country,
    }),
    mutationFn: (payload: AddWatchItemRequest) =>
      api.addWatchItem({ ...payload, country: payload.country ?? country }),
    onSuccess: (res, _vars, context) => {
      const targetTeamId = context?.originTeamId ?? res.item.teamId ?? teamId;
      const targetCountry = context?.originCountry ?? country;
      if (!targetTeamId) return;
      const targetKey = watchlistQueryKey(targetTeamId, targetCountry);
      queryClient.setQueryData<WatchlistResponse>(targetKey, (prev) => {
        if (!prev) {
          return {
            teamId: targetTeamId,
            country: targetCountry,
            queueVersion: res.queueVersion,
            unchanged: false,
            items: [res.item],
          };
        }
        const exists = prev.items.some((i) => i.id === res.item.id);
        return {
          ...prev,
          queueVersion: res.queueVersion,
          unchanged: false,
          items: exists
            ? prev.items.map((i) => (i.id === res.item.id ? res.item : i))
            : [...prev.items, res.item],
        };
      });
      void queryClient.invalidateQueries({ queryKey: targetKey });
    },
  });

  const updateItemMutation = useMutation({
    onMutate: () => ({
      originTeamId: teamId,
      originCountry: country,
    }),
    mutationFn: ({
      itemId,
      patch,
    }: {
      itemId: string;
      patch: UpdateWatchItemRequest;
    }) => api.updateWatchItem(itemId, patch, teamId ?? undefined, country),
    onSuccess: (res, _vars, context) => {
      const targetTeamId = context?.originTeamId ?? teamId;
      const targetCountry = context?.originCountry ?? country;
      applyServerSnapshot(targetTeamId, targetCountry, res.items, res.queueVersion);
    },
    onError: (err, _vars, context) => {
      if (isVersionConflictError(err)) {
        const targetTeamId = context?.originTeamId ?? teamId;
        const targetCountry = context?.originCountry ?? country;
        if (err.payload.items) {
          applyServerSnapshot(
            targetTeamId,
            targetCountry,
            err.payload.items,
            err.payload.queueVersion,
          );
        } else if (targetTeamId) {
          void queryClient.invalidateQueries({
            queryKey: watchlistQueryKey(targetTeamId, targetCountry),
          });
        }
        if (targetTeamId === activeTeamIdRef.current) {
          onConflictNotice?.(
            conflictMessage ?? 'List updated with latest changes',
          );
        }
      }
    },
  });

  const reorderMutation = useMutation({
    mutationFn: ({
      itemId,
      toPosition,
      expectedQueueVersion,
    }: {
      itemId: string;
      toPosition: number;
      expectedQueueVersion?: number;
    }) =>
      api.reorderWatchlist(
        {
          teamId: teamId!,
          itemId,
          toPosition,
          expectedQueueVersion,
        },
        country,
      ),
    onMutate: async ({ itemId, toPosition }) => {
      const originTeamId = teamId;
      const originCountry = country;
      const originKey = watchlistQueryKey(originTeamId, originCountry);
      await queryClient.cancelQueries({ queryKey: originKey });
      const previous = queryClient.getQueryData<WatchlistResponse>(originKey);
      if (previous) {
        try {
          const optimisticItems = reorderActiveItems(
            previous.items,
            itemId,
            toPosition,
          );
          queryClient.setQueryData<WatchlistResponse>(originKey, {
            ...previous,
            items: optimisticItems,
          });
        } catch {
          // Ignore invalid optimistic index; server response will correct it
        }
      }
      return { previous, originTeamId, originCountry };
    },
    onSuccess: (res, _vars, context) => {
      const targetTeamId = context?.originTeamId ?? teamId;
      const targetCountry = context?.originCountry ?? country;
      applyServerSnapshot(targetTeamId, targetCountry, res.items, res.queueVersion);
    },
    onError: (err, _vars, context) => {
      const targetTeamId = context?.originTeamId ?? teamId;
      const targetCountry = context?.originCountry ?? country;
      if (isVersionConflictError(err)) {
        if (err.payload.items) {
          applyServerSnapshot(
            targetTeamId,
            targetCountry,
            err.payload.items,
            err.payload.queueVersion,
          );
        } else if (targetTeamId) {
          void queryClient.invalidateQueries({
            queryKey: watchlistQueryKey(targetTeamId, targetCountry),
          });
        }
        if (targetTeamId === activeTeamIdRef.current) {
          onConflictNotice?.(
            conflictMessage ?? 'List updated with latest changes',
          );
        }
        return;
      }
      if (context?.previous && targetTeamId) {
        queryClient.setQueryData(
          watchlistQueryKey(targetTeamId, targetCountry),
          context.previous,
        );
      }
    },
  });

  const deleteItemMutation = useMutation({
    onMutate: () => ({
      originTeamId: teamId,
      originCountry: country,
    }),
    mutationFn: (itemId: string) =>
      api.deleteWatchItem(itemId, teamId ?? undefined, country),
    onSuccess: (res, _vars, context) => {
      const targetTeamId = context?.originTeamId ?? teamId;
      const targetCountry = context?.originCountry ?? country;
      applyServerSnapshot(targetTeamId, targetCountry, res.items, res.queueVersion);
    },
  });

  const items = query.data?.items ?? [];
  const queueVersion = query.data?.queueVersion ?? 1;

  const { activeItems, completedItems } = useMemo(() => {
    const active: WatchItem[] = [];
    const completed: WatchItem[] = [];

    for (const item of items) {
      if (item.status === 'completed') {
        completed.push(item);
      } else {
        active.push(item);
      }
    }

    active.sort(
      (a, b) =>
        (a.position ?? Number.MAX_SAFE_INTEGER) -
        (b.position ?? Number.MAX_SAFE_INTEGER),
    );
    completed.sort((a, b) => {
      const aDate = a.completedAt ?? a.updatedAt;
      const bDate = b.completedAt ?? b.updatedAt;
      return bDate.localeCompare(aDate);
    });

    return { activeItems: active, completedItems: completed };
  }, [items]);

  return {
    ...query,
    items,
    activeItems,
    completedItems,
    queueVersion,
    addItemMutation,
    updateItemMutation,
    reorderMutation,
    deleteItemMutation,
  };
}
