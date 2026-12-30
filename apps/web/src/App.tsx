import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Compass,
  Download,
  ListOrdered,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  buildWatchSchedule,
  EMPTY_SCHEDULE_PREFS,
  formatEpisodeCode,
  getFirstScheduledSlotByItem,
  getLocalIsoDate,
  getRemainingUnwatchedEpisodes,
  hasActiveScheduleRoutine,
  hasExpiredOneOffRoutine,
  stepSeriesEpisode,
  type SchedulePrefs,
  type UpdateWatchItemRequest,
  type WatchItem,
} from '@watchbook/shared';
import { useAuth } from './context/AuthContext';
import { useI18n } from './context/I18nContext';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useChangelog } from './hooks/useChangelog';
import { useCoupleSync } from './hooks/useCoupleSync';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useWatchlist } from './hooks/useWatchlist';
import { api } from './lib/api';
import {
  getStoredAgendaViewMode,
  setStoredAgendaViewMode,
  type AgendaViewMode,
} from './lib/storage';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingScreen } from './components/OnboardingScreen';
import { UpNextHero } from './components/UpNextHero';
import { QueueList } from './components/QueueList';
import { DiscoverLibrary } from './components/DiscoverLibrary';
import { ScheduleCalendar } from './components/ScheduleCalendar';
import { RoutineSettingsModal } from './components/RoutineSettingsModal';
import {
  WatchConfirmModal,
  type WatchConfirmRequest,
} from './components/WatchConfirmModal';
import { WatchedDiary } from './components/WatchedDiary';
import { SearchAddModal } from './components/SearchAddModal';
import { EditItemModal } from './components/EditItemModal';
import { WatchItemDetailModal } from './components/WatchItemDetailModal';
import { ListSwitcher, type ListsModalTab } from './components/ListSwitcher';
import { ListsModal } from './components/ListsModal';
import { SettingsModal } from './components/SettingsModal';
import { InstallAppModal } from './components/InstallAppModal';
import { ChangelogModal } from './components/ChangelogModal';

interface UndoToastState {
  message: string;
  itemId: string;
  revertPatch: UpdateWatchItemRequest;
  restorePosition?: number | null;
}

export function App() {
  const { isLoading, user, activeTeam, activeTeamId, country, refreshAuth } =
    useAuth();
  const { t } = useI18n();

  const [activeTab, setActiveTab] = useState<'agenda' | 'discover' | 'diary'>(
    'agenda',
  );
  const [agendaViewMode, setAgendaViewMode] =
    useState<AgendaViewMode>('schedule');
  const [routineModalOpen, setRoutineModalOpen] = useState(false);
  const [isSavingRoutine, setIsSavingRoutine] = useState(false);
  const [routineNudgeDismissed, setRoutineNudgeDismissed] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [pendingWatchConfirm, setPendingWatchConfirm] =
    useState<WatchConfirmRequest | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [listsModal, setListsModal] = useState<{
    open: boolean;
    tab: ListsModalTab;
  }>({ open: false, tab: 'manage' });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<WatchItem | null>(null);
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<WatchItem | null>(
    null,
  );
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const pwa = usePwaInstall();
  const appUpdate = useAppUpdate();
  const changelog = useChangelog({
    enabled: Boolean(!isLoading && user && activeTeam && activeTeamId),
  });

  // Clear list-scoped transient overlays/toasts when switching lists
  useEffect(() => {
    setUndoToast(null);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setEditingItem(null);
    setDetailItemId(null);
    setConfirmDeleteItem(null);
    setPendingWatchConfirm(null);
    setHoveredItemId(null);
  }, [activeTeamId]);

  useEffect(() => {
    let active = true;
    void getStoredAgendaViewMode().then((mode) => {
      if (active) setAgendaViewMode(mode);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const handleChangeAgendaViewMode = useCallback((mode: AgendaViewMode) => {
    setAgendaViewMode(mode);
    void setStoredAgendaViewMode(mode);
  }, []);

  const showTransientNotice = useCallback((message: string) => {
    setSyncNotice(message);
    window.setTimeout(() => {
      setSyncNotice((curr) => (curr === message ? null : curr));
    }, 5000);
  }, []);

  const showUndoToast = useCallback((next: UndoToastState) => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast(next);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast((curr) => (curr === next ? null : curr));
      undoTimerRef.current = null;
    }, 5000);
  }, []);

  const watchlist = useWatchlist({
    teamId: activeTeamId,
    country,
    conflictMessage: t('sync.conflictUpdated'),
    onConflictNotice: showTransientNotice,
  });

  const watchlistItemsRef = useRef(watchlist.items);
  watchlistItemsRef.current = watchlist.items;
  const watchlistActiveCountRef = useRef(watchlist.activeItems.length);
  watchlistActiveCountRef.current = watchlist.activeItems.length;
  const queueVersionRef = useRef(watchlist.queueVersion);
  queueVersionRef.current = watchlist.queueVersion;

  const sync = useCoupleSync({
    teamId: activeTeamId,
    country,
    queueVersion: watchlist.queueVersion,
    onTeamChanged: () => {
      void refreshAuth();
    },
  });

  const todayIso = getLocalIsoDate(new Date());
  const hasRoutine = hasActiveScheduleRoutine(
    activeTeam?.schedulePrefs,
    todayIso,
  );
  const expiredOneOff = hasExpiredOneOffRoutine(
    activeTeam?.schedulePrefs,
    todayIso,
  );
  const effectivePrefs = activeTeam?.schedulePrefs ?? EMPTY_SCHEDULE_PREFS;

  const schedulePlan = useMemo(
    () =>
      hasRoutine
        ? buildWatchSchedule({
            activeItems: watchlist.activeItems,
            prefs: effectivePrefs,
            startDate: todayIso,
            horizonDays: 42,
          })
        : null,
    [hasRoutine, watchlist.activeItems, effectivePrefs, todayIso],
  );

  const scheduleByItemId = useMemo(
    () => (schedulePlan ? getFirstScheduledSlotByItem(schedulePlan) : {}),
    [schedulePlan],
  );

  const activeUpcomingOverridesCount = useMemo(() => {
    if (!activeTeam?.schedulePrefs?.dateOverrides) return 0;
    return Object.keys(activeTeam.schedulePrefs.dateOverrides).filter(
      (d) => d >= todayIso,
    ).length;
  }, [activeTeam?.schedulePrefs?.dateOverrides, todayIso]);

  const mutateItemSafe = useCallback(
    async (
      itemId: string,
      patch: UpdateWatchItemRequest,
    ): Promise<{ ok: boolean; queueVersion?: number }> => {
      const liveItem = watchlistItemsRef.current.find((i) => i.id === itemId);
      if (!liveItem) return { ok: false };
      try {
        const res = await watchlist.updateItemMutation.mutateAsync({
          itemId,
          patch: {
            ...patch,
            expectedItemVersion: liveItem.version,
          },
        });
        return { ok: true, queueVersion: res.queueVersion };
      } catch {
        return { ok: false };
      }
    },
    [watchlist.updateItemMutation],
  );

  const rotateItemSafe = useCallback(
    async (
      itemId: string,
      toPosition: number,
      expectedQueueVersion?: number,
    ): Promise<boolean> => {
      try {
        await watchlist.reorderMutation.mutateAsync({
          itemId,
          toPosition,
          expectedQueueVersion: expectedQueueVersion ?? queueVersionRef.current,
        });
        return true;
      } catch {
        return false;
      }
    },
    [watchlist.reorderMutation],
  );

  const handleRequestWatchConfirm = useCallback(
    (req: WatchConfirmRequest) => {
      const itemId = req.item.id;

      if (req.kind === 'next_episode') {
        const code = formatEpisodeCode(req.target.season, req.target.episode);
        setPendingWatchConfirm({
          ...req,
          onConfirmWatched: () => {
            void (async () => {
              const liveItem = watchlistItemsRef.current.find(
                (i) => i.id === itemId,
              );
              if (!liveItem || liveItem.status === 'completed') return;

              const prevStatus = liveItem.status;
              const prevSeriesProgress = liveItem.seriesProgress
                ? { ...liveItem.seriesProgress }
                : null;
              const prevPosition = liveItem.position ?? null;

              const updateRes = await mutateItemSafe(itemId, {
                status: 'watching',
                seriesProgress: req.nextProgress,
              });
              if (!updateRes.ok) return;

              let rotated = false;
              if (req.rotateAfter && watchlistActiveCountRef.current > 1) {
                rotated = await rotateItemSafe(
                  itemId,
                  1,
                  updateRes.queueVersion,
                );
              }

              showUndoToast({
                message: t('watchConfirm.undoToastEp', {
                  code,
                  title: liveItem.title,
                }),
                itemId,
                revertPatch: {
                  status: prevStatus,
                  seriesProgress: prevSeriesProgress,
                },
                restorePosition: rotated ? prevPosition : undefined,
              });
            })();
          },
          onRotateOnly: req.onRotateOnly
            ? () => {
                void (async () => {
                  const liveItem = watchlistItemsRef.current.find(
                    (i) => i.id === itemId,
                  );
                  if (!liveItem || liveItem.status === 'completed') return;
                  if (watchlistActiveCountRef.current > 1) {
                    await rotateItemSafe(itemId, 1);
                  }
                })();
              }
            : undefined,
        });
        return;
      }

      if (req.kind === 'skip_warning') {
        const targetCode = formatEpisodeCode(
          req.target.season,
          req.target.episode,
        );
        const nextCode = req.analysis.nextExpected
          ? formatEpisodeCode(
              req.analysis.nextExpected.season,
              req.analysis.nextExpected.episode,
            )
          : targetCode;

        setPendingWatchConfirm({
          ...req,
          onConfirmAll: () => {
            void (async () => {
              const liveItem = watchlistItemsRef.current.find(
                (i) => i.id === itemId,
              );
              if (!liveItem || liveItem.status === 'completed') return;

              const prevStatus = liveItem.status;
              const prevSeriesProgress = liveItem.seriesProgress
                ? { ...liveItem.seriesProgress }
                : null;

              const updateRes = await mutateItemSafe(itemId, {
                status: 'watching',
                seriesProgress: req.analysis.nextProgress,
              });
              if (!updateRes.ok) return;

              showUndoToast({
                message: t('watchConfirm.undoToastEp', {
                  code: targetCode,
                  title: liveItem.title,
                }),
                itemId,
                revertPatch: {
                  status: prevStatus,
                  seriesProgress: prevSeriesProgress,
                },
              });
            })();
          },
          onConfirmNextOnly:
            req.onConfirmNextOnly && req.analysis.nextOnlyProgress
              ? () => {
                  void (async () => {
                    const liveItem = watchlistItemsRef.current.find(
                      (i) => i.id === itemId,
                    );
                    if (!liveItem || liveItem.status === 'completed') return;

                    const prevStatus = liveItem.status;
                    const prevSeriesProgress = liveItem.seriesProgress
                      ? { ...liveItem.seriesProgress }
                      : null;

                    const updateRes = await mutateItemSafe(itemId, {
                      status: 'watching',
                      seriesProgress: req.analysis.nextOnlyProgress!,
                    });
                    if (!updateRes.ok) return;

                    showUndoToast({
                      message: t('watchConfirm.undoToastEp', {
                        code: nextCode,
                        title: liveItem.title,
                      }),
                      itemId,
                      revertPatch: {
                        status: prevStatus,
                        seriesProgress: prevSeriesProgress,
                      },
                    });
                  })();
                }
              : undefined,
        });
        return;
      }

      if (req.kind === 'finish_series') {
        setPendingWatchConfirm({
          ...req,
          onConfirmFinish: () => {
            void (async () => {
              const liveItem = watchlistItemsRef.current.find(
                (i) => i.id === itemId,
              );
              if (!liveItem || liveItem.status === 'completed') return;

              const prevStatus = liveItem.status;
              const prevScheduledDate = liveItem.scheduledDate ?? null;
              const prevPosition = liveItem.position ?? null;

              const updateRes = await mutateItemSafe(itemId, {
                status: 'completed',
              });
              if (!updateRes.ok) return;

              setDetailItemId((curr) => (curr === itemId ? null : curr));

              showUndoToast({
                message: t('watchConfirm.undoToastCompleted', {
                  title: liveItem.title,
                }),
                itemId,
                revertPatch: {
                  status: prevStatus,
                  scheduledDate: prevScheduledDate,
                },
                restorePosition: prevPosition,
              });
            })();
          },
        });
        return;
      }

      setPendingWatchConfirm({
        ...req,
        onConfirmComplete: () => {
          void (async () => {
            const liveItem = watchlistItemsRef.current.find(
              (i) => i.id === itemId,
            );
            if (!liveItem || liveItem.status === 'completed') return;

            const prevStatus = liveItem.status;
            const prevScheduledDate = liveItem.scheduledDate ?? null;
            const prevPosition = liveItem.position ?? null;

            const updateRes = await mutateItemSafe(itemId, {
              status: 'completed',
            });
            if (!updateRes.ok) return;

            setDetailItemId((curr) => (curr === itemId ? null : curr));

            showUndoToast({
              message: t('watchConfirm.undoToastCompleted', {
                title: liveItem.title,
              }),
              itemId,
              revertPatch: {
                status: prevStatus,
                scheduledDate: prevScheduledDate,
              },
              restorePosition: prevPosition,
            });
          })();
        },
      });
    },
    [mutateItemSafe, rotateItemSafe, showUndoToast, t],
  );

  const resolvedWatchConfirm = useMemo<WatchConfirmRequest | null>(() => {
    if (!pendingWatchConfirm) return null;
    const liveItem = watchlist.items.find(
      (i) => i.id === pendingWatchConfirm.item.id,
    );
    if (!liveItem || liveItem.status === 'completed') return null;
    return {
      ...pendingWatchConfirm,
      item: liveItem,
    };
  }, [pendingWatchConfirm, watchlist.items]);

  useEffect(() => {
    if (!pendingWatchConfirm) return;
    const liveItem = watchlist.items.find(
      (i) => i.id === pendingWatchConfirm.item.id,
    );
    if (!liveItem || liveItem.status === 'completed') {
      setPendingWatchConfirm(null);
    }
  }, [pendingWatchConfirm, watchlist.items]);

  if (isLoading) {
    return (
      <div className="relative isolate min-h-dvh flex flex-col items-center justify-center gap-3 text-br-ink-2">
        <div aria-hidden="true" className="br-atmosphere-stage" />
        <Loader2 className="w-7 h-7 animate-spin text-br-cyan-text" />
        <p className="text-sm">{t('common.loadingWatchbook')}</p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (!activeTeam || !activeTeamId) {
    return <OnboardingScreen />;
  }

  const isMutating =
    watchlist.addItemMutation.isPending ||
    watchlist.updateItemMutation.isPending ||
    watchlist.reorderMutation.isPending ||
    watchlist.deleteItemMutation.isPending;

  const handleComplete = (item: WatchItem) => {
    watchlist.updateItemMutation.mutate({
      itemId: item.id,
      patch: {
        status: 'completed',
        expectedItemVersion: item.version,
      },
    });
  };

  const handleReopen = (item: WatchItem) => {
    watchlist.updateItemMutation.mutate({
      itemId: item.id,
      patch: {
        status: 'queued',
        expectedItemVersion: item.version,
      },
    });
  };

  const handleQuickProgress = (
    item: WatchItem,
    patch: UpdateWatchItemRequest,
  ) => {
    watchlist.updateItemMutation.mutate({
      itemId: item.id,
      patch: {
        ...patch,
        expectedItemVersion: item.version,
      },
    });
  };

  const requestCompleteItem = (item: WatchItem) => {
    if (item.mediaType === 'series') {
      const remaining = getRemainingUnwatchedEpisodes(
        item.seriesProgress,
        item.mediaInfo?.nextEpisode,
      );
      handleRequestWatchConfirm({
        kind: 'finish_series',
        item,
        remaining,
        onConfirmFinish: () => handleComplete(item),
      });
      return;
    }

    handleRequestWatchConfirm({
      kind: 'complete_movie',
      item,
      onConfirmComplete: () => handleComplete(item),
    });
  };

  const requestQuickStepEpisode = (item: WatchItem) => {
    if (item.mediaType !== 'series') return;
    const forwardStep = stepSeriesEpisode(
      item.seriesProgress,
      1,
      item.mediaInfo?.nextEpisode,
    );
    if (forwardStep.blocked) return;
    handleRequestWatchConfirm({
      kind: 'next_episode',
      item,
      target: {
        season: forwardStep.progress.currentSeason,
        episode: forwardStep.progress.currentEpisode,
      },
      nextProgress: forwardStep.progress,
      onConfirmWatched: () => {
        handleQuickProgress(item, {
          status: 'watching',
          seriesProgress: forwardStep.progress,
        });
      },
    });
  };

  const handleUndoToast = () => {
    if (!undoToast) return;
    const target = undoToast;
    setUndoToast(null);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    void (async () => {
      const liveItem = watchlistItemsRef.current.find(
        (i) => i.id === target.itemId,
      );
      if (!liveItem) return;
      try {
        const updated = await watchlist.updateItemMutation.mutateAsync({
          itemId: target.itemId,
          patch: {
            ...target.revertPatch,
            expectedItemVersion: liveItem.version,
          },
        });
        if (
          target.restorePosition !== undefined &&
          target.restorePosition !== null
        ) {
          const activeCount = updated.items.filter(
            (i) => i.status !== 'completed',
          ).length;
          if (activeCount > 1) {
            const clamped = Math.max(
              0,
              Math.min(target.restorePosition, activeCount - 1),
            );
            await watchlist.reorderMutation.mutateAsync({
              itemId: target.itemId,
              toPosition: clamped,
              expectedQueueVersion: updated.queueVersion,
            });
          }
        }
      } catch {
        // Conflict & error notices are already handled by the mutations
      }
    })();
  };

  const handleWatchEpisodeAndRotate = async (
    item: WatchItem,
    patch: UpdateWatchItemRequest | null,
  ) => {
    try {
      let nextQueueVersion = watchlist.queueVersion;
      if (patch) {
        const updated = await watchlist.updateItemMutation.mutateAsync({
          itemId: item.id,
          patch: {
            ...patch,
            expectedItemVersion: item.version,
          },
        });
        nextQueueVersion = updated.queueVersion;
      }
      if (watchlist.activeItems.length > 1) {
        await watchlist.reorderMutation.mutateAsync({
          itemId: item.id,
          toPosition: 1,
          expectedQueueVersion: nextQueueVersion,
        });
      }
    } catch {
      // Conflict & error notices are already handled by the mutations
    }
  };

  const handleSaveEdit = async (
    itemId: string,
    patch: UpdateWatchItemRequest,
  ) => {
    await watchlist.updateItemMutation.mutateAsync({ itemId, patch });
  };

  const handleMove = (itemId: string, toPosition: number) => {
    watchlist.reorderMutation.mutate({
      itemId,
      toPosition,
      expectedQueueVersion: watchlist.queueVersion,
    });
  };

  const handleDelete = (item: WatchItem) => {
    watchlist.deleteItemMutation.mutate(item.id);
  };

  const handleSaveSchedulePrefs = async (schedulePrefs: SchedulePrefs) => {
    await api.updateSchedulePrefs({
      teamId: activeTeamId,
      schedulePrefs,
    });
    await refreshAuth();
  };

  const handleSaveRoutineFromModal = async (nextPrefs: SchedulePrefs) => {
    const wasActive = hasRoutine;
    const willBeActive = hasActiveScheduleRoutine(nextPrefs, todayIso);
    setIsSavingRoutine(true);
    try {
      await handleSaveSchedulePrefs(nextPrefs);
      setRoutineModalOpen(false);
      if (!wasActive && willBeActive) {
        handleChangeAgendaViewMode('schedule');
        showTransientNotice(t('routine.activatedNotice'));
      } else if (wasActive && !willBeActive) {
        showTransientNotice(t('routine.pausedNotice'));
      }
    } finally {
      setIsSavingRoutine(false);
    }
  };

  const handleRestoreSkippedEpisodes = async (itemId: string) => {
    const base = activeTeam.schedulePrefs ?? EMPTY_SCHEDULE_PREFS;
    if (!base.skippedEpisodes || !base.skippedEpisodes[itemId]) return;
    const nextSkipped = { ...base.skippedEpisodes };
    delete nextSkipped[itemId];
    await handleSaveSchedulePrefs({
      ...base,
      weeklyHours: { ...base.weeklyHours },
      skippedEpisodes:
        Object.keys(nextSkipped).length > 0 ? nextSkipped : undefined,
    });
  };

  const upNextItem = watchlist.activeItems[0];
  const detailItem = detailItemId
    ? (watchlist.items.find((i) => i.id === detailItemId) ?? null)
    : null;
  const detailQueueIndex = detailItem
    ? watchlist.activeItems.findIndex((i) => i.id === detailItem.id)
    : -1;
  const detailSkippedEpisodes = detailItem
    ? (activeTeam.schedulePrefs?.skippedEpisodes?.[detailItem.id] ?? [])
    : [];

  const isDesktopSplitActive =
    activeTab === 'agenda' &&
    hasRoutine &&
    agendaViewMode === 'schedule' &&
    watchlist.activeItems.length > 0;

  const containerMaxWidth = isDesktopSplitActive
    ? 'max-w-7xl'
    : activeTab === 'discover'
      ? 'max-w-6xl'
      : 'max-w-4xl';

  const headerMaxWidth = isDesktopSplitActive ? 'max-w-7xl' : 'max-w-6xl';

  return (
    <div className="relative isolate min-h-dvh text-br-ink pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:pb-12">
      <div aria-hidden="true" className="br-atmosphere" />

      {/* Header */}
      <header className="sticky top-0 z-30 br-glass-header">
        <div
          className={`${headerMaxWidth} mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4 transition-[max-width] duration-200`}
        >
          <ListSwitcher
            connectionState={sync.connectionState}
            onOpenListsModal={(tab) => setListsModal({ open: true, tab })}
          />

          {/* Desktop Navigation & Actions (Strictly 2 Primary Nav Tabs: Queue/Schedule + Library) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <nav
              aria-label="Primary Navigation"
              className="hidden sm:flex items-center p-1 br-recessed rounded-xl"
            >
              <button
                type="button"
                onClick={() => setActiveTab('agenda')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'agenda'
                    ? 'br-btn-primary'
                    : 'text-br-ink-2 hover:text-br-ink'
                }`}
              >
                {hasRoutine
                  ? t('nav.agendaCount', {
                      count: watchlist.activeItems.length,
                    })
                  : t('nav.queue', { count: watchlist.activeItems.length })}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('discover')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'discover'
                    ? 'br-btn-primary'
                    : 'text-br-ink-2 hover:text-br-ink'
                }`}
              >
                {t('nav.library')}
              </button>
            </nav>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl br-btn-primary font-semibold text-xs active:scale-[0.98] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t('nav.addTitle')}
            </button>

            {!pwa.isNative && (
              <button
                type="button"
                aria-label="Install or Share App"
                title="Install or Share App"
                onClick={() => setInstallOpen(true)}
                className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 flex items-center justify-center rounded-xl br-btn-secondary text-br-ink-2 hover:text-br-cyan-text active:scale-95 cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              aria-label={t('lists.manageAria')}
              title={t('lists.manageAria')}
              onClick={() => setListsModal({ open: true, tab: 'manage' })}
              className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 flex items-center justify-center rounded-xl br-btn-secondary text-br-ink-2 hover:text-br-cyan-text active:scale-95 cursor-pointer"
            >
              <Users className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label="Settings"
              onClick={() => setSettingsOpen(true)}
              className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 flex items-center justify-center rounded-xl br-btn-secondary text-br-ink-2 hover:text-br-cyan-text active:scale-95 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`${containerMaxWidth} mx-auto px-3 sm:px-4 pt-4 sm:pt-6 space-y-5 sm:space-y-6 transition-[max-width] duration-200`}
      >
        {/* App Update Banner */}
        {appUpdate.updateAvailable && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-br-success-soft border border-br-success-line text-br-success-text text-sm"
          >
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw
                className={`w-4 h-4 text-br-success-text shrink-0 ${appUpdate.isApplying ? 'animate-spin' : ''}`}
              />
              <span>{t('update.bannerText')}</span>
            </div>
            <button
              type="button"
              disabled={appUpdate.isApplying}
              onClick={() => void appUpdate.applyUpdateNow(false)}
              className="shrink-0 px-3.5 py-1.5 rounded-lg br-btn-success disabled:opacity-50 font-semibold text-xs cursor-pointer"
            >
              {appUpdate.isApplying
                ? t('update.updating')
                : t('update.bannerAction')}
            </button>
          </div>
        )}

        {/* Non-blocking Conflict / Sync / Routine Notice Banner */}
        {syncNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-br-gold-soft border border-br-gold-line text-br-gold-text text-sm"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-br-gold-text shrink-0" />
              <span>{syncNotice}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setSyncNotice(null)}
              className="p-1 rounded-lg hover:bg-br-gold-soft-hover cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {sync.isRefreshingDaily && (
          <div className="flex items-center gap-2 text-xs text-br-ink-2 px-1">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-br-cyan-text" />
            {t('sync.refreshingDaily', { country })}
          </div>
        )}

        {watchlist.isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-br-ink-2">
            <Loader2 className="w-6 h-6 animate-spin text-br-cyan-text" />
            <span className="text-sm">{t('common.loadingWatchlist')}</span>
          </div>
        ) : watchlist.isError ? (
          <div
            role="alert"
            className="rounded-2xl bg-br-danger-soft border border-br-danger-line p-6 text-center space-y-3"
          >
            <p className="text-sm text-br-danger-text">{t('common.loadError')}</p>
            <button
              type="button"
              onClick={() => void watchlist.refetch()}
              className="px-4 py-2 rounded-xl bg-br-danger-soft-hover hover:bg-br-danger/30 border border-br-danger-line text-xs font-semibold text-br-danger-text cursor-pointer"
            >
              {t('common.retry')}
            </button>
          </div>
        ) : activeTab === 'agenda' ? (
          !hasRoutine ? (
            /* QUEUE-FIRST DEFAULT (NO ACTIVE ROUTINE) */
            <div className="space-y-5 sm:space-y-6">
              <UpNextHero
                item={upNextItem}
                hasNextInQueue={watchlist.activeItems.length > 1}
                nextItemTitle={watchlist.activeItems[1]?.title}
                isBusy={isMutating}
                onComplete={handleComplete}
                onOpenDetail={(item) => setDetailItemId(item.id)}
                onEdit={setEditingItem}
                onQuickUpdateProgress={handleQuickProgress}
                onWatchEpisodeAndRotate={(item, patch) => {
                  void handleWatchEpisodeAndRotate(item, patch);
                }}
                onRequestWatchConfirm={handleRequestWatchConfirm}
                onOpenSearch={() => setSearchOpen(true)}
              />

              {/* Persistent Queue Header Bar + Always-Visible "Add routine" CTA */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <ListOrdered className="w-4 h-4 text-br-cyan-text shrink-0" />
                  <h2 className="text-base font-semibold text-br-ink truncate">
                    {t('nav.queue', { count: watchlist.activeItems.length })}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setRoutineModalOpen(true)}
                  className="shrink-0 min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-br-cyan-soft hover:bg-br-cyan-soft-hover border border-br-cyan-line text-br-cyan-text font-semibold text-xs transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('routine.addCta')}</span>
                </button>
              </div>

              {/* Expired One-Off Notice */}
              {expiredOneOff && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-br-gold-soft border border-br-gold-line text-xs text-br-gold-text"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CalendarDays className="w-4 h-4 text-br-gold-text shrink-0" />
                    <span>{t('routine.expiredOneOffNotice')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRoutineModalOpen(true)}
                    className="shrink-0 px-3 py-1.5 rounded-lg br-btn-cyan font-semibold text-xs cursor-pointer"
                  >
                    {t('routine.addCta')}
                  </button>
                </div>
              )}

              {/* Subtle Dismissible Nudge Card */}
              {watchlist.activeItems.length > 0 &&
                !expiredOneOff &&
                !routineNudgeDismissed && (
                  <div className="rounded-2xl br-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <Sparkles className="w-4 h-4 text-br-cyan-text shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-semibold text-br-ink">
                          {t('routine.nudgeTitle')}
                        </p>
                        <p className="text-[11px] text-br-ink-2 leading-relaxed">
                          {t('routine.nudgeDesc')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setRoutineModalOpen(true)}
                        className="min-h-8 px-3 py-1 rounded-lg bg-br-cyan-soft hover:bg-br-cyan-soft-hover border border-br-cyan-line text-xs font-semibold text-br-cyan-text transition-colors cursor-pointer"
                      >
                        {t('routine.addCta')}
                      </button>
                      <button
                        type="button"
                        aria-label={t('common.close')}
                        onClick={() => setRoutineNudgeDismissed(true)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-br-ink-3 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

              <QueueList
                variant="full"
                hideHeader
                items={watchlist.activeItems}
                isBusy={isMutating}
                hasActiveRoutine={false}
                onMove={handleMove}
                onComplete={requestCompleteItem}
                onOpenDetail={(item) => setDetailItemId(item.id)}
                onQuickStepEpisode={requestQuickStepEpisode}
                onEdit={setEditingItem}
                onDelete={(item) => setConfirmDeleteItem(item)}
              />
            </div>
          ) : (
            /* ACTIVE ROUTINE WORKSPACE: VIEW SWITCHER + SCHEDULE/QUEUE + DESKTOP SPLIT VIEW */
            <div className="space-y-4 sm:space-y-5">
              {/* Top Workspace Toolbar: Always-available Schedule <-> Queue Switcher + Routine Button */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label={t('view.switcherLabel')}
                  className="inline-flex items-center p-1 rounded-xl br-recessed"
                >
                  <button
                    type="button"
                    aria-pressed={agendaViewMode === 'schedule'}
                    onClick={() => handleChangeAgendaViewMode('schedule')}
                    className={`min-h-8 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      agendaViewMode === 'schedule'
                        ? 'br-btn-primary'
                        : 'text-br-ink-2 hover:text-br-ink'
                    }`}
                  >
                    <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('view.schedule')}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={agendaViewMode === 'queue'}
                    onClick={() => handleChangeAgendaViewMode('queue')}
                    className={`min-h-8 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      agendaViewMode === 'queue'
                        ? 'br-btn-primary'
                        : 'text-br-ink-2 hover:text-br-ink'
                    }`}
                  >
                    <ListOrdered className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {t('view.queueCount', {
                        count: watchlist.activeItems.length,
                      })}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  aria-label={t('calendar.editRoutine')}
                  onClick={() => setRoutineModalOpen(true)}
                  className="shrink-0 min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl br-btn-secondary text-xs font-medium text-br-ink hover:border-br-cyan-line cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-br-cyan-text" />
                  <span>{t('routine.editCta')}</span>
                  {activeUpcomingOverridesCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-md bg-br-success-soft text-br-success-text border border-br-success-line text-[10px] font-semibold">
                      +{activeUpcomingOverridesCount}
                    </span>
                  )}
                </button>
              </div>

              {agendaViewMode === 'schedule' ? (
                <div
                  className={
                    watchlist.activeItems.length > 0
                      ? 'lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(280px,1fr)] xl:grid-cols-[minmax(0,3fr)_minmax(310px,1fr)] lg:gap-6 lg:items-start'
                      : 'space-y-5 sm:space-y-6'
                  }
                >
                  <div className="min-w-0 space-y-5 sm:space-y-6">
                    <UpNextHero
                      item={upNextItem}
                      hasNextInQueue={watchlist.activeItems.length > 1}
                      nextItemTitle={watchlist.activeItems[1]?.title}
                      isBusy={isMutating}
                      onComplete={handleComplete}
                      onOpenDetail={(item) => setDetailItemId(item.id)}
                      onEdit={setEditingItem}
                      onQuickUpdateProgress={handleQuickProgress}
                      onWatchEpisodeAndRotate={(item, patch) => {
                        void handleWatchEpisodeAndRotate(item, patch);
                      }}
                      onRequestWatchConfirm={handleRequestWatchConfirm}
                      onOpenSearch={() => setSearchOpen(true)}
                    />

                    <ScheduleCalendar
                      teamId={activeTeamId}
                      activeItems={watchlist.activeItems}
                      savedPrefs={activeTeam.schedulePrefs}
                      plan={schedulePlan ?? undefined}
                      isBusy={isMutating}
                      hideEmptyQueueCard
                      hideHeaderRoutineButton
                      hideUnscheduledListOnDesktop
                      hoveredItemId={hoveredItemId}
                      onHoverItem={setHoveredItemId}
                      onOpenRoutine={() => setRoutineModalOpen(true)}
                      onRequestWatchConfirm={handleRequestWatchConfirm}
                      onSavePrefs={handleSaveSchedulePrefs}
                      onMove={handleMove}
                      onComplete={handleComplete}
                      onQuickUpdateProgress={(item, patch) => {
                        void (async () => {
                          const liveItem = watchlistItemsRef.current.find(
                            (i) => i.id === item.id,
                          );
                          if (!liveItem || liveItem.status === 'completed') {
                            return;
                          }
                          const prevStatus = liveItem.status;
                          const prevSeriesProgress = liveItem.seriesProgress
                            ? { ...liveItem.seriesProgress }
                            : null;
                          const res = await mutateItemSafe(item.id, patch);
                          if (res.ok && patch.seriesProgress) {
                            const code = formatEpisodeCode(
                              patch.seriesProgress.currentSeason,
                              patch.seriesProgress.currentEpisode,
                            );
                            showUndoToast({
                              message: t('watchConfirm.undoToastEp', {
                                code,
                                title: liveItem.title,
                              }),
                              itemId: liveItem.id,
                              revertPatch: {
                                status: prevStatus,
                                seriesProgress: prevSeriesProgress,
                              },
                            });
                          }
                        })();
                      }}
                      onOpenDetail={(item) => setDetailItemId(item.id)}
                      onEditItem={setEditingItem}
                      onDelete={handleDelete}
                    />
                  </div>

                  {/* Desktop-Only Right-Hand Queue Sidebar (~1/4 width) */}
                  {watchlist.activeItems.length > 0 && (
                    <aside
                      aria-label={t('queue.sectionTitle')}
                      className="hidden lg:flex lg:flex-col lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] rounded-2xl br-panel overflow-hidden"
                    >
                      <QueueList
                        variant="sidebar"
                        items={watchlist.activeItems}
                        isBusy={isMutating}
                        hasActiveRoutine
                        scheduleByItemId={scheduleByItemId}
                        hoveredItemId={hoveredItemId}
                        onHoverItem={setHoveredItemId}
                        onMove={handleMove}
                        onComplete={requestCompleteItem}
                        onOpenDetail={(item) => setDetailItemId(item.id)}
                        onEdit={setEditingItem}
                        onDelete={(item) => setConfirmDeleteItem(item)}
                        onExpandToFullQueue={() =>
                          handleChangeAgendaViewMode('queue')
                        }
                      />
                    </aside>
                  )}
                </div>
              ) : (
                /* FULL QUEUE VIEW WITH LIVE SCHEDULE DATE PILLS */
                <div className="space-y-5 sm:space-y-6">
                  <UpNextHero
                    item={upNextItem}
                    hasNextInQueue={watchlist.activeItems.length > 1}
                    nextItemTitle={watchlist.activeItems[1]?.title}
                    isBusy={isMutating}
                    onComplete={handleComplete}
                    onOpenDetail={(item) => setDetailItemId(item.id)}
                    onEdit={setEditingItem}
                    onQuickUpdateProgress={handleQuickProgress}
                    onWatchEpisodeAndRotate={(item, patch) => {
                      void handleWatchEpisodeAndRotate(item, patch);
                    }}
                    onRequestWatchConfirm={handleRequestWatchConfirm}
                    onOpenSearch={() => setSearchOpen(true)}
                  />

                  <QueueList
                    variant="full"
                    items={watchlist.activeItems}
                    isBusy={isMutating}
                    hasActiveRoutine
                    scheduleByItemId={scheduleByItemId}
                    onMove={handleMove}
                    onComplete={requestCompleteItem}
                    onOpenDetail={(item) => setDetailItemId(item.id)}
                    onQuickStepEpisode={requestQuickStepEpisode}
                    onEdit={setEditingItem}
                    onDelete={(item) => setConfirmDeleteItem(item)}
                  />
                </div>
              )}
            </div>
          )
        ) : activeTab === 'discover' ? (
          <DiscoverLibrary
            key={activeTeamId}
            teamId={activeTeamId}
            country={country}
            existingItems={watchlist.items}
            schedulePrefs={activeTeam.schedulePrefs}
            onAdd={(payload) => watchlist.addItemMutation.mutateAsync(payload)}
            onRemove={(itemId) => watchlist.deleteItemMutation.mutateAsync(itemId)}
            onUpdateItem={handleSaveEdit}
            onMoveToTop={(itemId) =>
              watchlist.reorderMutation.mutateAsync({
                itemId,
                toPosition: 0,
                expectedQueueVersion: watchlist.queueVersion,
              })
            }
          />
        ) : (
          <WatchedDiary
            items={watchlist.completedItems}
            isBusy={isMutating}
            onReopen={handleReopen}
            onEdit={setEditingItem}
            onDelete={handleDelete}
          />
        )}
      </main>

      {/* 5-Second Undo Toast */}
      {undoToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md rounded-2xl br-toast px-4 py-3 flex items-center justify-between gap-3"
        >
          <span className="text-xs sm:text-sm text-br-ink leading-snug">
            {undoToast.message}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isMutating}
              onClick={handleUndoToast}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg br-btn-cyan font-semibold text-xs cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              {t('watchConfirm.undoBtn')}
            </button>
            <button
              type="button"
              aria-label={t('common.close')}
              onClick={() => setUndoToast(null)}
              className="p-1 rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation (Strictly 2 Primary Tabs: Queue/Schedule + Library + Add) */}
      <nav
        aria-label="Mobile Navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 br-glass-nav px-2 pt-1.5 grid grid-cols-3 items-center gap-1.5"
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('agenda')}
          className={`min-h-12 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-xl text-[11px] font-medium transition-colors border ${
            activeTab === 'agenda'
              ? 'text-br-red-text bg-br-red-soft border-br-red-line'
              : 'text-br-ink-2 border-transparent active:bg-br-overlay/60'
          }`}
        >
          {hasRoutine ? (
            <CalendarDays className="w-5 h-5 shrink-0" />
          ) : (
            <ListOrdered className="w-5 h-5 shrink-0" />
          )}
          <span className="truncate max-w-full">
            {hasRoutine ? t('nav.agenda') : t('nav.queueShort')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('discover')}
          className={`min-h-12 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-xl text-[11px] font-medium transition-colors border ${
            activeTab === 'discover'
              ? 'text-br-red-text bg-br-red-soft border-br-red-line'
              : 'text-br-ink-2 border-transparent active:bg-br-overlay/60'
          }`}
        >
          <Compass className="w-5 h-5 shrink-0" />
          <span className="truncate max-w-full">{t('nav.library')}</span>
        </button>

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="h-11 flex items-center justify-center gap-1 px-2.5 rounded-2xl br-btn-primary active:scale-95 font-semibold text-xs transition-transform"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span className="truncate">{t('nav.add')}</span>
        </button>
      </nav>

      {/* Modals */}
      <SearchAddModal
        key={activeTeamId}
        isOpen={searchOpen}
        teamId={activeTeamId}
        country={country}
        existingItems={watchlist.items}
        schedulePrefs={activeTeam.schedulePrefs}
        onClose={() => setSearchOpen(false)}
        onAdd={(payload) => watchlist.addItemMutation.mutateAsync(payload)}
        onRemove={(itemId) => watchlist.deleteItemMutation.mutateAsync(itemId)}
        onUpdateItem={handleSaveEdit}
        onMoveToTop={(itemId) =>
          watchlist.reorderMutation.mutateAsync({
            itemId,
            toPosition: 0,
            expectedQueueVersion: watchlist.queueVersion,
          })
        }
      />

      <RoutineSettingsModal
        isOpen={routineModalOpen}
        initialPrefs={effectivePrefs}
        hasActiveRoutine={hasRoutine}
        isSaving={isSavingRoutine}
        onClose={() => setRoutineModalOpen(false)}
        onSave={handleSaveRoutineFromModal}
      />

      <WatchConfirmModal
        request={resolvedWatchConfirm}
        isBusy={isMutating}
        onCancel={() => setPendingWatchConfirm(null)}
      />

      <WatchItemDetailModal
        item={detailItem}
        queueIndex={detailQueueIndex}
        skippedEpisodes={detailSkippedEpisodes}
        schedulePrefs={activeTeam.schedulePrefs}
        isBusy={isMutating}
        onClose={() => setDetailItemId(null)}
        onMoveToTop={(item) => handleMove(item.id, 0)}
        onComplete={handleComplete}
        onQuickUpdateProgress={handleQuickProgress}
        onRequestWatchConfirm={handleRequestWatchConfirm}
        onEdit={setEditingItem}
        onRequestDelete={(item) => setConfirmDeleteItem(item)}
        onRestoreSkippedEpisodes={(itemId) => {
          void handleRestoreSkippedEpisodes(itemId);
        }}
      />

      {confirmDeleteItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            confirmDeleteItem.mediaType === 'series'
              ? t('calendar.confirmDeleteSeriesTitle')
              : t('calendar.confirmDeleteMovieTitle', {
                  title: confirmDeleteItem.title,
                })
          }
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDeleteItem(null);
          }}
          className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              {confirmDeleteItem.mediaType === 'series' && (
                <div className="w-10 h-10 rounded-xl bg-br-danger-soft border border-br-danger-line text-br-danger-text flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
              )}
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-br-ink">
                  {confirmDeleteItem.mediaType === 'series'
                    ? t('calendar.confirmDeleteSeriesTitle')
                    : t('calendar.confirmDeleteMovieTitle', {
                        title: confirmDeleteItem.title,
                      })}
                </h3>
                <p className="text-xs text-br-ink-2 leading-relaxed">
                  {confirmDeleteItem.mediaType === 'series'
                    ? t('calendar.confirmDeleteSeriesDesc', {
                        title: confirmDeleteItem.title,
                      })
                    : t('calendar.confirmDeleteMovieDesc', {
                        title: confirmDeleteItem.title,
                      })}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="min-h-9 px-4 py-2 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => {
                  const target = confirmDeleteItem;
                  setConfirmDeleteItem(null);
                  handleDelete(target);
                }}
                className="min-h-9 px-4 py-2 rounded-xl br-btn-danger font-semibold text-xs cursor-pointer"
              >
                {confirmDeleteItem.mediaType === 'series'
                  ? t('calendar.confirmDeleteSeriesBtn')
                  : t('calendar.confirmDeleteBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      <EditItemModal
        item={editingItem}
        schedulePrefs={activeTeam.schedulePrefs}
        isBusy={watchlist.updateItemMutation.isPending}
        onClose={() => setEditingItem(null)}
        onSave={handleSaveEdit}
      />

      <ListsModal
        isOpen={listsModal.open}
        initialTab={listsModal.tab}
        onClose={() => setListsModal((prev) => ({ ...prev, open: false }))}
      />

      <SettingsModal
        isOpen={settingsOpen}
        isRefreshingDaily={sync.isRefreshingDaily}
        completedCount={watchlist.completedItems.length}
        appVersion={changelog.latestVersion}
        appBuildId={appUpdate.currentBuildId}
        appUpdateAvailable={appUpdate.updateAvailable}
        appUpdateStatus={appUpdate.manualStatus}
        isApplyingAppUpdate={appUpdate.isApplying}
        hasUnseenChangelog={changelog.hasUnseen}
        onCheckAppUpdate={() => appUpdate.checkNow()}
        onApplyAppUpdate={(forceClear = false) =>
          appUpdate.applyUpdateNow(forceClear)
        }
        onOpenChangelog={() => changelog.openManual()}
        onClose={() => setSettingsOpen(false)}
        onOpenDiary={() => setActiveTab('diary')}
        onManualRefresh={() => sync.triggerDailyRefresh(true)}
      />

      <ChangelogModal
        isOpen={changelog.isOpen}
        openedAutomatically={changelog.openedAutomatically}
        releases={changelog.releases}
        unseenVersions={changelog.unseenVersions}
        onClose={changelog.close}
      />

      <InstallAppModal
        isOpen={installOpen}
        onClose={() => setInstallOpen(false)}
      />
    </div>
  );
}
export default App;
