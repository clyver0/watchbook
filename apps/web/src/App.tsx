import { useCallback, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Compass,
  Download,
  Film,
  HeartHandshake,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DEFAULT_SCHEDULE_PREFS,
  type SchedulePrefs,
  type UpdateWatchItemRequest,
  type WatchItem,
} from '@watchbook/shared';
import { useAuth } from './context/AuthContext';
import { useI18n } from './context/I18nContext';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useCoupleSync } from './hooks/useCoupleSync';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useWatchlist } from './hooks/useWatchlist';
import { api } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingScreen } from './components/OnboardingScreen';
import { UpNextHero } from './components/UpNextHero';
import { DiscoverLibrary } from './components/DiscoverLibrary';
import { ScheduleCalendar } from './components/ScheduleCalendar';
import { WatchedDiary } from './components/WatchedDiary';
import { SearchAddModal } from './components/SearchAddModal';
import { EditItemModal } from './components/EditItemModal';
import { WatchItemDetailModal } from './components/WatchItemDetailModal';
import { PartnerModal } from './components/PartnerModal';
import { SettingsModal } from './components/SettingsModal';
import { InstallAppModal } from './components/InstallAppModal';

export function App() {
  const { isLoading, user, activeTeam, activeTeamId, country, refreshAuth } =
    useAuth();
  const { t } = useI18n();

  const [activeTab, setActiveTab] = useState<'agenda' | 'discover' | 'diary'>(
    'agenda',
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [partnerOpen, setPartnerOpen] = useState(false);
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

  const handleConflictNotice = useCallback((message: string) => {
    setSyncNotice(message);
    window.setTimeout(() => {
      setSyncNotice((curr) => (curr === message ? null : curr));
    }, 5000);
  }, []);

  const watchlist = useWatchlist({
    teamId: activeTeamId,
    country,
    onConflictNotice: handleConflictNotice,
  });

  const sync = useCoupleSync({
    teamId: activeTeamId,
    country,
    queueVersion: watchlist.queueVersion,
    onTeamChanged: () => {
      void refreshAuth();
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-[#0d0f14] flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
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

  const handleRestoreSkippedEpisodes = async (itemId: string) => {
    const base = activeTeam.schedulePrefs ?? DEFAULT_SCHEDULE_PREFS;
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

  return (
    <div className="min-h-dvh bg-[#0d0f14] text-zinc-100 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:pb-12">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#0d0f14]/90 backdrop-blur-md border-b border-zinc-800/80">
        <div
          className={`${activeTab === 'discover' ? 'max-w-6xl' : 'max-w-4xl'} mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3 transition-[max-width] duration-200`}
        >
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <Film className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-zinc-100 truncate">
                  {activeTeam.name}
                </h1>
                <span
                  title={`Sync: ${sync.connectionState}`}
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                    sync.connectionState === 'live'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : sync.connectionState === 'connecting'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                  }`}
                >
                  {sync.connectionState === 'live' ? (
                    <Wifi className="w-2.5 h-2.5" />
                  ) : (
                    <WifiOff className="w-2.5 h-2.5" />
                  )}
                  <span className="sr-only sm:not-sr-only">
                    {sync.connectionState === 'live'
                      ? t('sync.live')
                      : sync.connectionState === 'connecting'
                        ? t('sync.syncing')
                        : t('sync.offline')}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 truncate">
                {activeTeam.members.map((m) => m.displayName).join(' & ')} ·{' '}
                {country}
              </p>
            </div>
          </div>

          {/* Desktop Navigation & Actions (Unified Agenda + Library) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <nav
              aria-label="Primary Navigation"
              className="hidden sm:flex items-center p-1 bg-[#161922] border border-zinc-800 rounded-xl"
            >
              <button
                type="button"
                onClick={() => setActiveTab('agenda')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'agenda'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t('nav.agendaCount', { count: watchlist.activeItems.length })}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('discover')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'discover'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t('nav.library')}
              </button>
            </nav>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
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
                className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 flex items-center justify-center rounded-xl bg-[#161922] border border-zinc-800 text-zinc-300 hover:text-amber-300 hover:border-zinc-700 active:scale-95 transition-transform cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              aria-label="Partner and Space"
              onClick={() => setPartnerOpen(true)}
              className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 flex items-center justify-center rounded-xl bg-[#161922] border border-zinc-800 text-zinc-300 hover:text-amber-300 hover:border-zinc-700 active:scale-95 transition-transform cursor-pointer"
            >
              <HeartHandshake className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label="Settings"
              onClick={() => setSettingsOpen(true)}
              className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 flex items-center justify-center rounded-xl bg-[#161922] border border-zinc-800 text-zinc-300 hover:text-amber-300 hover:border-zinc-700 active:scale-95 transition-transform cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`${activeTab === 'discover' ? 'max-w-6xl' : 'max-w-4xl'} mx-auto px-3 sm:px-4 pt-4 sm:pt-6 space-y-5 sm:space-y-6 transition-[max-width] duration-200`}
      >
        {/* App Update Banner */}
        {appUpdate.updateAvailable && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-sm"
          >
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw
                className={`w-4 h-4 text-emerald-400 shrink-0 ${appUpdate.isApplying ? 'animate-spin' : ''}`}
              />
              <span>{t('update.bannerText')}</span>
            </div>
            <button
              type="button"
              disabled={appUpdate.isApplying}
              onClick={() => void appUpdate.applyUpdateNow(true)}
              className="shrink-0 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs cursor-pointer"
            >
              {appUpdate.isApplying
                ? t('update.updating')
                : t('update.bannerAction')}
            </button>
          </div>
        )}

        {/* Non-blocking Conflict / Sync Banner */}
        {syncNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{syncNotice}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setSyncNotice(null)}
              className="p-1 rounded-lg hover:bg-amber-500/20"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {sync.isRefreshingDaily && (
          <div className="flex items-center gap-2 text-xs text-zinc-400 px-1">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
            {t('sync.refreshingDaily', { country })}
          </div>
        )}

        {watchlist.isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
            <span className="text-sm">{t('common.loadingWatchlist')}</span>
          </div>
        ) : watchlist.isError ? (
          <div
            role="alert"
            className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-6 text-center space-y-3"
          >
            <p className="text-sm text-rose-200">{t('common.loadError')}</p>
            <button
              type="button"
              onClick={() => void watchlist.refetch()}
              className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-200"
            >
              {t('common.retry')}
            </button>
          </div>
        ) : activeTab === 'agenda' ? (
          <>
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
              onOpenSearch={() => setSearchOpen(true)}
            />

            <ScheduleCalendar
              teamId={activeTeamId}
              activeItems={watchlist.activeItems}
              savedPrefs={activeTeam.schedulePrefs}
              isBusy={isMutating}
              hideEmptyQueueCard
              onSavePrefs={handleSaveSchedulePrefs}
              onMove={handleMove}
              onComplete={handleComplete}
              onQuickUpdateProgress={handleQuickProgress}
              onOpenDetail={(item) => setDetailItemId(item.id)}
              onEditItem={setEditingItem}
              onDelete={handleDelete}
            />
          </>
        ) : activeTab === 'discover' ? (
          <DiscoverLibrary
            teamId={activeTeamId}
            country={country}
            existingItems={watchlist.items}
            onAdd={(payload) => watchlist.addItemMutation.mutateAsync(payload)}
            onRemove={(itemId) => watchlist.deleteItemMutation.mutateAsync(itemId)}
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

      {/* Mobile Bottom Navigation (Unified Agenda + Library + Add) */}
      <nav
        aria-label="Mobile Navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-[#12151d]/95 backdrop-blur-md border-t border-zinc-800/90 px-2 pt-1.5 grid grid-cols-3 items-center gap-1.5"
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('agenda')}
          className={`min-h-12 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-xl text-[11px] font-medium transition-colors ${
            activeTab === 'agenda'
              ? 'text-amber-400 bg-amber-500/10'
              : 'text-zinc-400 active:bg-zinc-800/60'
          }`}
        >
          <CalendarDays className="w-5 h-5 shrink-0" />
          <span className="truncate max-w-full">{t('nav.agenda')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('discover')}
          className={`min-h-12 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-xl text-[11px] font-medium transition-colors ${
            activeTab === 'discover'
              ? 'text-amber-400 bg-amber-500/10'
              : 'text-zinc-400 active:bg-zinc-800/60'
          }`}
        >
          <Compass className="w-5 h-5 shrink-0" />
          <span className="truncate max-w-full">{t('nav.library')}</span>
        </button>

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="h-11 flex items-center justify-center gap-1 px-2.5 rounded-2xl bg-amber-500 active:scale-95 text-zinc-950 font-semibold text-xs shadow-lg shadow-amber-500/20 transition-transform"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span className="truncate">{t('nav.add')}</span>
        </button>
      </nav>

      {/* Modals */}
      <SearchAddModal
        isOpen={searchOpen}
        teamId={activeTeamId}
        country={country}
        existingItems={watchlist.items}
        onClose={() => setSearchOpen(false)}
        onAdd={(payload) => watchlist.addItemMutation.mutateAsync(payload)}
        onRemove={(itemId) => watchlist.deleteItemMutation.mutateAsync(itemId)}
      />

      <WatchItemDetailModal
        item={detailItem}
        queueIndex={detailQueueIndex}
        skippedEpisodes={detailSkippedEpisodes}
        isBusy={isMutating}
        onClose={() => setDetailItemId(null)}
        onMoveToTop={(item) => handleMove(item.id, 0)}
        onComplete={handleComplete}
        onQuickUpdateProgress={handleQuickProgress}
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
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-[#161922] border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              {confirmDeleteItem.mediaType === 'series' && (
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
              )}
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-zinc-100">
                  {confirmDeleteItem.mediaType === 'series'
                    ? t('calendar.confirmDeleteSeriesTitle')
                    : t('calendar.confirmDeleteMovieTitle', {
                        title: confirmDeleteItem.title,
                      })}
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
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
                className="min-h-9 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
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
                className="min-h-9 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-zinc-950 font-semibold text-xs cursor-pointer"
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
        isBusy={watchlist.updateItemMutation.isPending}
        onClose={() => setEditingItem(null)}
        onSave={handleSaveEdit}
      />

      <PartnerModal
        isOpen={partnerOpen}
        onClose={() => setPartnerOpen(false)}
      />

      <SettingsModal
        isOpen={settingsOpen}
        isRefreshingDaily={sync.isRefreshingDaily}
        completedCount={watchlist.completedItems.length}
        appBuildId={appUpdate.currentBuildId}
        appUpdateAvailable={appUpdate.updateAvailable}
        appUpdateStatus={appUpdate.manualStatus}
        isApplyingAppUpdate={appUpdate.isApplying}
        onCheckAppUpdate={() => appUpdate.checkNow()}
        onApplyAppUpdate={() => appUpdate.applyUpdateNow(true)}
        onClose={() => setSettingsOpen(false)}
        onOpenDiary={() => setActiveTab('diary')}
        onManualRefresh={() => sync.triggerDailyRefresh(true)}
      />

      <InstallAppModal
        isOpen={installOpen}
        onClose={() => setInstallOpen(false)}
      />
    </div>
  );
}
export default App;
