import { useMemo } from 'react';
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
  onConflictNotice?: (message: string) => void;
}

export function useWatchlist({
  teamId,
  country,
  onConflictNotice,
}: UseWatchlistOptions) {
  const queryClient = useQueryClient();
  const queryKey = watchlistQueryKey(teamId, country);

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
    items: WatchItem[],
    queueVersion: number,
  ) => {
    if (!teamId) return;
    queryClient.setQueryData<WatchlistResponse>(queryKey, {
      teamId,
      country,
      queueVersion,
      unchanged: false,
      items,
    });
  };

  const addItemMutation = useMutation({
    mutationFn: (payload: AddWatchItemRequest) =>
      api.addWatchItem({ ...payload, country: payload.country ?? country }),
    onSuccess: (res) => {
      queryClient.setQueryData<WatchlistResponse>(queryKey, (prev) => {
        if (!prev) {
          return {
            teamId: teamId!,
            country,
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
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: ({
      itemId,
      patch,
    }: {
      itemId: string;
      patch: UpdateWatchItemRequest;
    }) => api.updateWatchItem(itemId, patch, teamId ?? undefined, country),
    onSuccess: (res) => {
      applyServerSnapshot(res.items, res.queueVersion);
    },
    onError: (err) => {
      if (isVersionConflictError(err)) {
        if (err.payload.items) {
          applyServerSnapshot(err.payload.items, err.payload.queueVersion);
        } else {
          void queryClient.invalidateQueries({ queryKey });
        }
        onConflictNotice?.("Updated with partner's latest change");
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
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<WatchlistResponse>(queryKey);
      if (previous) {
        try {
          const optimisticItems = reorderActiveItems(
            previous.items,
            itemId,
            toPosition,
          );
          queryClient.setQueryData<WatchlistResponse>(queryKey, {
            ...previous,
            items: optimisticItems,
          });
        } catch {
          // Ignore invalid optimistic index; server response will correct it
        }
      }
      return { previous };
    },
    onSuccess: (res) => {
      applyServerSnapshot(res.items, res.queueVersion);
    },
    onError: (err, _vars, context) => {
      if (isVersionConflictError(err)) {
        if (err.payload.items) {
          applyServerSnapshot(err.payload.items, err.payload.queueVersion);
        } else {
          void queryClient.invalidateQueries({ queryKey });
        }
        onConflictNotice?.("Updated with partner's latest change");
        return;
      }
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: (itemId: string) =>
      api.deleteWatchItem(itemId, teamId ?? undefined, country),
    onSuccess: (res) => {
      applyServerSnapshot(res.items, res.queueVersion);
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
