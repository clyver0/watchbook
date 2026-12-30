import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  Check,
  Film,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import {
  getLocalIsoDate,
  type AddWatchItemRequest,
  type IsoDateString,
  type MediaSearchResult,
  type MediaSearchType,
  type MediaType,
  type SchedulePrefs,
  type UpdateWatchItemRequest,
  type WatchItem,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { ApiError, api } from '../lib/api';
import { MediaPoster } from './MediaPoster';
import { QuickScheduleBar, type QuickAddOptions } from './QuickScheduleBar';
import { TitleDetailModal } from './TitleDetailModal';

interface SearchAddModalProps {
  isOpen: boolean;
  teamId: string;
  country: string;
  existingItems?: WatchItem[];
  schedulePrefs?: SchedulePrefs;
  onClose: () => void;
  onAdd: (payload: AddWatchItemRequest) => Promise<unknown>;
  onRemove?: (itemId: string) => Promise<unknown> | void;
  onUpdateItem?: (
    itemId: string,
    patch: UpdateWatchItemRequest,
  ) => Promise<unknown>;
  onMoveToTop?: (itemId: string) => Promise<unknown>;
}

const DEBOUNCE_MS = 250;
const MIN_LIVE_QUERY_LENGTH = 2;

const QUICK_SUGGESTIONS = [
  'Harry Potter',
  'Breaking Bad',
  'La La Land',
  'Whiplash',
  'Severance',
  'Dune',
] as const;

const FILTER_TABS: Array<{
  id: MediaSearchType;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'all', label: 'All', icon: LayoutGrid },
  { id: 'series', label: 'Series', icon: Tv },
  { id: 'movie', label: 'Movies', icon: Film },
];

export function SearchAddModal({
  isOpen,
  teamId,
  country,
  existingItems = [],
  schedulePrefs,
  onClose,
  onAdd,
  onRemove,
  onUpdateItem,
  onMoveToTop,
}: SearchAddModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchType, setSearchType] = useState<MediaSearchType>('all');
  const [actionError, setActionError] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(() => new Set());
  const [addedItemIds, setAddedItemIds] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [expandedQuickKeys, setExpandedQuickKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [quickOptionsByKey, setQuickOptionsByKey] = useState<
    Record<string, QuickAddOptions>
  >({});
  const [detailTarget, setDetailTarget] = useState<{
    item: MediaSearchResult;
    key: string;
  } | null>(null);

  // Manual entry fallback
  const [showManual, setShowManual] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualType, setManualType] = useState<MediaType>('movie');
  const [manualYear, setManualYear] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [manualQuick, setManualQuick] = useState<QuickAddOptions>({
    scheduledDate: null,
  });

  // Debounce live typing
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < MIN_LIVE_QUERY_LENGTH) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Close on Escape (only when TitleDetailModal is not open on top)
  useEffect(() => {
    if (!isOpen || detailTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, detailTarget, onClose]);

  const searchQuery = useQuery({
    queryKey: ['media-search', debouncedQuery, searchType],
    queryFn: ({ signal }) => api.searchMedia(debouncedQuery, searchType, signal),
    enabled: isOpen && debouncedQuery.length > 0,
    staleTime: 60_000,
    retry: false,
  });

  const trackedItemMap = useMemo(() => {
    const byImdb = new Map<string, { id: string; status: 'queued' | 'completed' }>();
    const byTitle = new Map<string, { id: string; status: 'queued' | 'completed' }>();
    for (const item of existingItems) {
      const entry = {
        id: item.id,
        status: (item.status === 'completed' ? 'completed' : 'queued') as
          | 'queued'
          | 'completed',
      };
      if (item.externalIds.imdbId) {
        byImdb.set(`${item.mediaType}:${item.externalIds.imdbId}`, entry);
      }
      byTitle.set(
        `${item.mediaType}:${item.title.trim().toLowerCase()}:${item.year ?? ''}`,
        entry,
      );
    }
    return { byImdb, byTitle };
  }, [existingItems]);

  const existingItemById = useMemo(() => {
    const map = new Map<string, WatchItem>();
    for (const item of existingItems) {
      map.set(item.id, item);
    }
    return map;
  }, [existingItems]);

  if (!isOpen) return null;

  const trimmedQuery = query.trim();
  const isWaitingDebounce =
    trimmedQuery.length >= MIN_LIVE_QUERY_LENGTH &&
    trimmedQuery !== debouncedQuery;
  const isSearching = isWaitingDebounce || searchQuery.isFetching;
  const results = searchQuery.data?.results ?? [];
  const hasSearched = debouncedQuery.length > 0 && !searchQuery.isPending;
  const searchError = searchQuery.error
    ? searchQuery.error instanceof ApiError
      ? searchQuery.error.message
      : 'Media search failed'
    : null;
  const error = actionError ?? searchError;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmedQuery) return;
    setActionError(null);
    setDebouncedQuery(trimmedQuery);
  };

  const handleSelectType = (nextType: MediaSearchType) => {
    setSearchType(nextType);
    if (trimmedQuery.length >= MIN_LIVE_QUERY_LENGTH) {
      // Flush immediately so changing All / Series / Movies updates right away
      setDebouncedQuery(trimmedQuery);
    }
  };

  const handlePickSuggestion = (suggestion: string) => {
    setQuery(suggestion);
    setDebouncedQuery(suggestion);
  };

  const handleClearQuery = () => {
    setQuery('');
    setDebouncedQuery('');
    setActionError(null);
  };

  const resultKey = (r: MediaSearchResult, index: number) =>
    `${r.mediaType}:${r.externalIds.imdbId ?? r.externalIds.tvmazeId ?? r.title}:${index}`;

  const getTrackedEntry = (
    r: MediaSearchResult,
    key: string,
  ): { id?: string; status: 'none' | 'queued' | 'completed' } => {
    if (r.externalIds.imdbId) {
      const found = trackedItemMap.byImdb.get(
        `${r.mediaType}:${r.externalIds.imdbId}`,
      );
      if (found) return found;
    }
    const byTitle = trackedItemMap.byTitle.get(
      `${r.mediaType}:${r.title.trim().toLowerCase()}:${r.year ?? ''}`,
    );
    if (byTitle) return byTitle;
    if (addedKeys.has(key)) {
      return { id: addedItemIds.get(key), status: 'queued' };
    }
    return { status: 'none' };
  };

  const getQuickOptions = (key: string, existingItem?: WatchItem): QuickAddOptions => {
    const local = quickOptionsByKey[key];
    if (local) return local;
    if (existingItem) {
      return {
        scheduledDate: existingItem.scheduledDate ?? null,
        placeAtTop: existingItem.position === 0,
        status: existingItem.status === 'watching' ? 'watching' : 'queued',
        currentSeason: existingItem.seriesProgress?.currentSeason ?? 1,
        currentEpisode: existingItem.seriesProgress?.currentEpisode ?? 0,
        notes: existingItem.notes ?? '',
      };
    }
    return { scheduledDate: null };
  };

  const setQuickOptions = (key: string, next: QuickAddOptions) => {
    setQuickOptionsByKey((prev) => ({ ...prev, [key]: next }));
  };

  const toggleQuickExpand = (key: string) => {
    setExpandedQuickKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleAddResult = async (
    r: MediaSearchResult,
    key: string,
    overrideQuick?: QuickAddOptions,
  ) => {
    setActionError(null);
    setAddingKey(key);
    const opts = overrideQuick ?? quickOptionsByKey[key];
    try {
      const payload: AddWatchItemRequest = {
        teamId,
        mediaType: r.mediaType,
        title: r.title,
        year: r.year,
        posterUrl: r.posterUrl,
        overview: r.overview,
        externalIds: r.externalIds,
        country,
        clientToday: getLocalIsoDate(),
        ...(opts?.scheduledDate ? { scheduledDate: opts.scheduledDate } : {}),
        ...(opts?.placeAtTop ? { placeAtTop: true } : {}),
        ...(opts?.status === 'watching' ? { status: 'watching' } : {}),
        ...(opts?.notes?.trim() ? { notes: opts.notes.trim() } : {}),
        ...(r.mediaType === 'series' &&
        opts &&
        ((opts.currentSeason ?? 1) > 1 || (opts.currentEpisode ?? 0) > 0)
          ? {
              seriesProgress: {
                currentSeason: Math.max(1, opts.currentSeason ?? 1),
                currentEpisode: Math.max(0, opts.currentEpisode ?? 0),
              },
            }
          : {}),
      };
      const res = (await onAdd(payload)) as
        | { item?: { id?: string } }
        | undefined;
      const createdId = res?.item?.id;
      if (createdId) {
        setAddedItemIds((prev) => {
          const next = new Map(prev);
          next.set(key, createdId);
          return next;
        });
      }
      if (overrideQuick) {
        setQuickOptions(key, overrideQuick);
      }
      setAddedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      // Auto-expand the post-add quick-schedule strip so user can pick a day in 1 tap
      setExpandedQuickKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to add item',
      );
    } finally {
      setAddingKey(null);
    }
  };

  const handleQuickDateUpdate = async (
    key: string,
    itemId: string,
    date: IsoDateString | null,
  ) => {
    if (!onUpdateItem) return;
    setActionError(null);
    setUpdatingKey(key);
    try {
      const existing = existingItemById.get(itemId);
      await onUpdateItem(itemId, {
        scheduledDate: date,
        ...(existing ? { expectedItemVersion: existing.version } : {}),
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to schedule item',
      );
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleQuickMoveToTop = async (key: string, itemId: string) => {
    if (!onMoveToTop) return;
    setActionError(null);
    setUpdatingKey(key);
    try {
      await onMoveToTop(itemId);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to reorder item',
      );
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleQuickExtrasSave = async (
    key: string,
    itemId: string,
    mediaType: MediaType,
    extras: {
      status: 'queued' | 'watching';
      currentSeason?: number;
      currentEpisode?: number;
      notes?: string;
    },
  ) => {
    if (!onUpdateItem) return;
    setActionError(null);
    setUpdatingKey(key);
    try {
      const existing = existingItemById.get(itemId);
      const patch: UpdateWatchItemRequest = {
        status: extras.status,
        notes: extras.notes?.trim() ? extras.notes.trim() : null,
        ...(mediaType === 'series'
          ? {
              seriesProgress: {
                currentSeason: Math.max(1, extras.currentSeason ?? 1),
                currentEpisode: Math.max(0, extras.currentEpisode ?? 0),
                watchedEpisodes: existing?.seriesProgress?.watchedEpisodes,
                totalEpisodes: existing?.seriesProgress?.totalEpisodes,
              },
            }
          : {}),
        ...(existing ? { expectedItemVersion: existing.version } : {}),
      };
      await onUpdateItem(itemId, patch);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update item',
      );
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleRemoveResult = async (r: MediaSearchResult, key: string) => {
    if (!onRemove) return;
    const itemId = getTrackedEntry(r, key).id ?? addedItemIds.get(key);
    if (!itemId) return;
    setActionError(null);
    setRemovingKey(key);
    try {
      await onRemove(itemId);
      setAddedKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setAddedItemIds((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Map(prev);
        next.delete(key);
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to remove item',
      );
    } finally {
      setRemovingKey(null);
    }
  };

  const handleToggleManual = () => {
    setShowManual((prev) => {
      const next = !prev;
      if (next && !manualTitle.trim() && trimmedQuery) {
        setManualTitle(trimmedQuery);
      }
      return next;
    });
  };

  const handleAddManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    setActionError(null);
    setAddingKey('manual');
    try {
      const parsedYear = manualYear.trim()
        ? Number.parseInt(manualYear.trim(), 10)
        : undefined;
      await onAdd({
        teamId,
        mediaType: manualType,
        title: manualTitle.trim(),
        year: Number.isFinite(parsedYear) ? parsedYear : undefined,
        notes: (manualNotes.trim() || manualQuick.notes?.trim()) || undefined,
        scheduledDate: manualQuick.scheduledDate ?? undefined,
        placeAtTop: manualQuick.placeAtTop || undefined,
        status: manualQuick.status === 'watching' ? 'watching' : undefined,
        ...(manualType === 'series' &&
        ((manualQuick.currentSeason ?? 1) > 1 ||
          (manualQuick.currentEpisode ?? 0) > 0)
          ? {
              seriesProgress: {
                currentSeason: Math.max(1, manualQuick.currentSeason ?? 1),
                currentEpisode: Math.max(0, manualQuick.currentEpisode ?? 0),
              },
            }
          : {}),
        country,
        clientToday: getLocalIsoDate(),
      });
      setManualTitle('');
      setManualYear('');
      setManualNotes('');
      setManualQuick({ scheduledDate: null });
      setShowManual(false);
      onClose();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to add item',
      );
    } finally {
      setAddingKey(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search and Add Movie or Series"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl h-[92dvh] sm:h-auto sm:max-h-[88vh] flex flex-col overflow-hidden">
        {/* Spotlight Search Header */}
        <div className="shrink-0 p-4 sm:p-5 pt-2.5 sm:pt-5 br-modal-header space-y-3">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-br-red-soft border border-br-red-line flex items-center justify-center text-br-red-text shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <h2 className="text-base font-semibold text-br-ink truncate">
                {t('search.title')}
              </h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium text-br-ink-3 bg-br-base border border-br-line rounded">
                ESC
              </kbd>
              <button
                type="button"
                aria-label="Close search modal"
                onClick={onClose}
                className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-br-ink-2 hover:text-br-ink hover:bg-br-overlay transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-2.5">
            <div className="relative group">
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-br-ink-3 group-focus-within:text-br-cyan-text transition-colors pointer-events-none">
                {isSearching ? (
                  <Loader2 className="w-4 h-4 animate-spin text-br-cyan-text" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
              </div>
              <input
                type="text"
                role="searchbox"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('search.placeholder')}
                className="w-full min-h-11 pl-10 pr-11 py-2.5 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={handleClearQuery}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter media type"
                className="flex p-1 br-recessed rounded-xl w-full sm:w-auto"
              >
                {FILTER_TABS.map(({ id, icon: Icon }) => {
                  const active = searchType === id;
                  const tabLabel =
                    id === 'all'
                      ? t('common.all')
                      : id === 'series'
                        ? t('common.series')
                        : t('common.movies');
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectType(id)}
                      className={`flex-1 sm:flex-none min-h-8 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        active
                          ? 'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line shadow-sm'
                          : 'text-br-ink-2 hover:text-br-ink border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      {tabLabel}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3">
                {hasSearched && !isSearching && results.length > 0 && (
                  <span className="text-[11px] text-br-ink-3">
                    {results.length === 1
                      ? t('search.resultsOne')
                      : t('search.resultsMany', { count: results.length })}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleToggleManual}
                  className="min-h-8 px-2 py-1 rounded-lg text-xs text-br-cyan-text hover:bg-br-cyan-soft underline underline-offset-2 cursor-pointer"
                >
                  {showManual
                    ? t('search.hideManual')
                    : t('search.addManually')}
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Results Body */}
        <div
          className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          {error && (
            <div
              role="alert"
              className="text-xs text-br-danger-text bg-br-danger-soft border border-br-danger-line rounded-xl px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          {showManual && (
            <form
              onSubmit={handleAddManual}
              className="p-4 rounded-xl br-recessed space-y-3"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink-2">
                {t('search.customEntry')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder={t('search.titlePlaceholder')}
                  className="sm:col-span-2 min-h-10 px-3 py-2 br-input rounded-lg text-base sm:text-sm"
                />
                <select
                  value={manualType}
                  onChange={(e) => setManualType(e.target.value as MediaType)}
                  className="min-h-10 px-3 py-2 br-input rounded-lg text-base sm:text-sm"
                >
                  <option value="movie">{t('common.movie')}</option>
                  <option value="series">{t('common.series')}</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1880}
                  max={2100}
                  value={manualYear}
                  onChange={(e) => setManualYear(e.target.value)}
                  placeholder={t('search.yearOptional')}
                  className="min-h-10 px-3 py-2 br-input rounded-lg text-base sm:text-sm"
                />
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder={t('search.notesOptional')}
                  className="sm:col-span-2 min-h-10 px-3 py-2 br-input rounded-lg text-base sm:text-sm"
                />
              </div>
              <QuickScheduleBar
                value={manualQuick}
                onChange={setManualQuick}
                mediaType={manualType}
                schedulePrefs={schedulePrefs}
                compact
                isBusy={addingKey === 'manual'}
              />
              <button
                type="submit"
                disabled={addingKey === 'manual'}
                className="w-full sm:w-auto min-h-10 px-4 py-2 rounded-xl sm:rounded-lg br-btn-primary font-semibold text-xs cursor-pointer"
              >
                {addingKey === 'manual'
                  ? t('search.adding')
                  : t('search.addCustomItem')}
              </button>
            </form>
          )}

          {/* Idle / Quick Suggestions */}
          {!trimmedQuery && !showManual && (
            <div className="py-6 text-center space-y-4">
              <div className="space-y-1">
                <p className="text-sm font-medium text-br-ink">
                  {t('search.idleTitle')}
                </p>
                <p className="text-xs text-br-ink-2">
                  {t('search.idleDesc')}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 max-w-md mx-auto">
                {QUICK_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handlePickSuggestion(s)}
                    className="min-h-9 px-3.5 py-1.5 rounded-full br-recessed hover:bg-br-cyan-soft hover:border-br-cyan-line text-xs text-br-ink-2 hover:text-br-cyan-text transition-colors cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Short query hint */}
          {trimmedQuery.length > 0 &&
            trimmedQuery.length < MIN_LIVE_QUERY_LENGTH &&
            !debouncedQuery && (
              <p className="py-6 text-center text-xs text-br-ink-3">
                {t('search.keepTyping', { query: trimmedQuery })}
              </p>
            )}

          {/* Skeleton Loading State */}
          {isSearching && results.length === 0 && (
            <ul
              aria-label="Loading search results"
              className="space-y-2.5 animate-pulse"
            >
              {[0, 1, 2, 3].map((idx) => (
                <li
                  key={idx}
                  className="p-3 rounded-xl br-recessed flex items-center gap-3.5"
                >
                  <div className="shrink-0 w-12 h-18 rounded-lg bg-br-raised" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="h-4 w-3/4 max-w-44 rounded bg-br-raised" />
                    <div className="h-3 w-full max-w-xs rounded bg-br-raised/60" />
                  </div>
                  <div className="shrink-0 w-16 h-9 rounded-xl bg-br-raised" />
                </li>
              ))}
            </ul>
          )}

          {/* Empty results */}
          {!isSearching && hasSearched && results.length === 0 && (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-br-ink-2">
                {t('search.noResults', { query: debouncedQuery })}
              </p>
              <button
                type="button"
                onClick={handleToggleManual}
                className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-br-cyan-soft hover:bg-br-cyan-soft-hover text-xs font-medium text-br-cyan-text border border-br-cyan-line cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('search.addManuallyCta', { query: debouncedQuery })}
              </button>
            </div>
          )}

          {/* Live Results List */}
          {results.length > 0 && (
            <ul
              className={`space-y-2.5 transition-opacity duration-150 ${
                isSearching ? 'opacity-60' : 'opacity-100'
              }`}
            >
              {results.map((r, idx) => {
                const key = resultKey(r, idx);
                const tracked = getTrackedEntry(r, key);
                const isAdded = tracked.status === 'queued';
                const isCompleted = tracked.status === 'completed';
                const isAdding = addingKey === key;
                const isRemoving = removingKey === key;
                const isUpdating = updatingKey === key;
                const existingItem = tracked.id
                  ? existingItemById.get(tracked.id)
                  : undefined;
                const quickOpts = getQuickOptions(key, existingItem);
                const showQuickStrip =
                  !isCompleted &&
                  (expandedQuickKeys.has(key) ||
                    (isAdded && addedKeys.has(key)));

                return (
                  <li
                    key={key}
                    onClick={(e) => {
                      if (
                        (e.target as HTMLElement).closest(
                          'a, button, input, label',
                        )
                      ) {
                        return;
                      }
                      setDetailTarget({ item: r, key });
                    }}
                    className="group p-3 rounded-xl br-recessed hover:bg-br-raised/70 hover:border-br-cyan-line flex flex-col gap-2.5 transition-all cursor-pointer"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <MediaPoster
                          src={r.posterUrl}
                          title={r.title}
                          mediaType={r.mediaType}
                          year={r.year}
                          size="md"
                          className="shrink-0 w-12 h-[72px] rounded-lg shadow-sm"
                        />

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailTarget({ item: r, key });
                              }}
                              className="text-left max-w-full cursor-pointer focus:outline-none focus:underline"
                            >
                              <h3 className="text-sm font-semibold text-br-ink group-hover:text-br-cyan-text transition-colors leading-snug line-clamp-2 sm:line-clamp-1">
                                {r.title}
                              </h3>
                            </button>
                            {r.year && (
                              <span className="text-xs text-br-ink-3 shrink-0">
                                ({r.year})
                              </span>
                            )}
                            <span
                              className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] uppercase font-semibold tracking-wide ${
                                r.mediaType === 'series'
                                  ? 'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line'
                                  : 'bg-br-red-soft text-br-red-text border border-br-red-line'
                              }`}
                            >
                              {r.mediaType === 'series'
                                ? t('common.series')
                                : t('common.movie')}
                            </span>
                          </div>
                          {r.overview && (
                            <p className="text-xs text-br-ink-2 line-clamp-2 leading-relaxed">
                              {r.overview}
                            </p>
                          )}
                        </div>
                      </div>

                      {isAdded ? (
                        <div className="w-full sm:w-auto shrink-0 flex items-center gap-1.5">
                          <span className="flex-1 sm:flex-none min-h-10 sm:min-h-9 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-br-success-soft text-br-success-text border border-br-success-line">
                            <Check className="w-3.5 h-3.5" /> {t('search.added')}
                          </span>
                          {onUpdateItem && tracked.id && !showQuickStrip && (
                            <button
                              type="button"
                              aria-label={t('quickSchedule.pickDay')}
                              title={t('quickSchedule.pickDay')}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleQuickExpand(key);
                              }}
                              className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 inline-flex items-center justify-center rounded-xl bg-br-cyan-soft hover:bg-br-cyan-soft-hover text-br-cyan-text border border-br-cyan-line transition-all cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onRemove && tracked.id && (
                            <button
                              type="button"
                              disabled={isRemoving}
                              aria-label={t('search.removeFromQueue')}
                              title={t('search.removeFromQueue')}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRemoveResult(r, key);
                              }}
                              className="w-10 h-10 sm:w-auto sm:h-auto sm:p-2 inline-flex items-center justify-center rounded-xl br-recessed hover:bg-br-danger-soft active:scale-95 disabled:opacity-60 text-br-ink-3 hover:text-br-danger-text hover:border-br-danger-line transition-all cursor-pointer"
                            >
                              {isRemoving ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      ) : isCompleted ? (
                        <span className="w-full sm:w-auto min-h-10 sm:min-h-9 shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line">
                          <Check className="w-3.5 h-3.5" /> {t('discover.watched')}
                        </span>
                      ) : (
                        <div className="w-full sm:w-auto shrink-0 flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={t('quickSchedule.configureBeforeAdd')}
                            title={t('quickSchedule.configureBeforeAdd')}
                            aria-expanded={showQuickStrip}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleQuickExpand(key);
                            }}
                            className={`w-10 h-10 sm:w-9 sm:h-9 shrink-0 inline-flex items-center justify-center rounded-xl border transition-all cursor-pointer ${
                              showQuickStrip || quickOpts.scheduledDate
                                ? 'bg-br-cyan-soft text-br-cyan-text border-br-cyan-line'
                                : 'bg-br-surface text-br-ink-2 border-br-line hover:text-br-cyan-text hover:border-br-cyan-line'
                            }`}
                          >
                            <Calendar className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isAdding}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleAddResult(r, key);
                            }}
                            className="flex-1 sm:flex-none min-h-10 sm:min-h-9 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer br-btn-primary active:scale-[0.98]"
                          >
                            {isAdding ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                {t('search.adding')}
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" /> {t('nav.add')}
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {showQuickStrip && (
                      <div className="pt-2 border-t border-br-line-subtle">
                        <QuickScheduleBar
                          value={quickOpts}
                          onChange={(next) => setQuickOptions(key, next)}
                          mediaType={r.mediaType}
                          schedulePrefs={schedulePrefs}
                          compact
                          isBusy={isAdding || isUpdating}
                          isAtTop={existingItem?.position === 0}
                          onSelectDateImmediate={
                            isAdded && tracked.id && onUpdateItem
                              ? (date) =>
                                  handleQuickDateUpdate(key, tracked.id!, date)
                              : undefined
                          }
                          onMoveToTopImmediate={
                            isAdded && tracked.id && onMoveToTop
                              ? () => handleQuickMoveToTop(key, tracked.id!)
                              : undefined
                          }
                          onSaveExtrasImmediate={
                            isAdded && tracked.id && onUpdateItem
                              ? (extras) =>
                                  handleQuickExtrasSave(
                                    key,
                                    tracked.id!,
                                    r.mediaType,
                                    extras,
                                  )
                              : undefined
                          }
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <TitleDetailModal
        item={detailTarget?.item ?? null}
        queueStatus={
          detailTarget
            ? getTrackedEntry(detailTarget.item, detailTarget.key).status
            : 'none'
        }
        schedulePrefs={schedulePrefs}
        isAdding={Boolean(detailTarget && addingKey === detailTarget.key)}
        isRemoving={Boolean(detailTarget && removingKey === detailTarget.key)}
        onClose={() => setDetailTarget(null)}
        onAdd={async (enrichedItem, quickOptions) => {
          if (!detailTarget) return;
          await handleAddResult(enrichedItem, detailTarget.key, quickOptions);
        }}
        onRemove={
          onRemove
            ? async (enrichedItem) => {
                if (!detailTarget) return;
                await handleRemoveResult(enrichedItem, detailTarget.key);
              }
            : undefined
        }
      />
    </div>
  );
}
