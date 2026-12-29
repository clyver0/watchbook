import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  Film,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import {
  getLocalIsoDate,
  type AddWatchItemRequest,
  type MediaSearchResult,
  type MediaSearchType,
  type MediaType,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { ApiError, api } from '../lib/api';
import { MediaPoster } from './MediaPoster';

interface SearchAddModalProps {
  isOpen: boolean;
  teamId: string;
  country: string;
  onClose: () => void;
  onAdd: (payload: AddWatchItemRequest) => Promise<unknown>;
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
  onClose,
  onAdd,
}: SearchAddModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchType, setSearchType] = useState<MediaSearchType>('all');
  const [actionError, setActionError] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(() => new Set());

  // Manual entry fallback
  const [showManual, setShowManual] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualType, setManualType] = useState<MediaType>('movie');
  const [manualYear, setManualYear] = useState('');
  const [manualNotes, setManualNotes] = useState('');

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

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const searchQuery = useQuery({
    queryKey: ['media-search', debouncedQuery, searchType],
    queryFn: ({ signal }) => api.searchMedia(debouncedQuery, searchType, signal),
    enabled: isOpen && debouncedQuery.length > 0,
    staleTime: 60_000,
    retry: false,
  });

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

  const handleAddResult = async (r: MediaSearchResult, key: string) => {
    setActionError(null);
    setAddingKey(key);
    try {
      await onAdd({
        teamId,
        mediaType: r.mediaType,
        title: r.title,
        year: r.year,
        posterUrl: r.posterUrl,
        overview: r.overview,
        externalIds: r.externalIds,
        country,
        clientToday: getLocalIsoDate(),
      });
      setAddedKeys((prev) => {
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
        notes: manualNotes.trim() || undefined,
        country,
        clientToday: getLocalIsoDate(),
      });
      setManualTitle('');
      setManualYear('');
      setManualNotes('');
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
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-[#141720] border border-zinc-800/90 rounded-t-3xl sm:rounded-2xl shadow-2xl shadow-black/60 max-h-[88vh] flex flex-col overflow-hidden">
        {/* Spotlight Search Header */}
        <div className="p-4 sm:p-5 border-b border-zinc-800/80 space-y-3 bg-gradient-to-b from-[#1a1e2a] to-[#141720]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <h2 className="text-base font-semibold text-zinc-100">
                {t('search.title')}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 bg-zinc-900 border border-zinc-800 rounded">
                ESC
              </kbd>
              <button
                type="button"
                aria-label="Close search modal"
                onClick={onClose}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="relative group">
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-amber-400 transition-colors pointer-events-none">
                {isSearching ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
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
                className="w-full pl-10 pr-10 py-3 bg-[#0c0e14] border border-zinc-800 rounded-xl text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15 transition-all"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={handleClearQuery}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2">
              <div
                role="tablist"
                aria-label="Filter media type"
                className="inline-flex p-1 bg-[#0c0e14] rounded-xl border border-zinc-800/90"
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
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        active
                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30 shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tabLabel}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3">
                {hasSearched && !isSearching && results.length > 0 && (
                  <span className="text-[11px] text-zinc-500">
                    {results.length === 1
                      ? t('search.resultsOne')
                      : t('search.resultsMany', { count: results.length })}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleToggleManual}
                  className="text-xs text-amber-400/90 hover:text-amber-300 underline underline-offset-2 cursor-pointer"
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
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div
              role="alert"
              className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          {showManual && (
            <form
              onSubmit={handleAddManual}
              className="p-4 rounded-xl bg-[#0c0e14] border border-zinc-800 space-y-3"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                {t('search.customEntry')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder={t('search.titlePlaceholder')}
                  className="sm:col-span-2 px-3 py-2 bg-[#161922] border border-zinc-800 rounded-lg text-sm text-zinc-100"
                />
                <select
                  value={manualType}
                  onChange={(e) => setManualType(e.target.value as MediaType)}
                  className="px-3 py-2 bg-[#161922] border border-zinc-800 rounded-lg text-sm text-zinc-100"
                >
                  <option value="movie">{t('common.movie')}</option>
                  <option value="series">{t('common.series')}</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="number"
                  min={1880}
                  max={2100}
                  value={manualYear}
                  onChange={(e) => setManualYear(e.target.value)}
                  placeholder={t('search.yearOptional')}
                  className="px-3 py-2 bg-[#161922] border border-zinc-800 rounded-lg text-sm text-zinc-100"
                />
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder={t('search.notesOptional')}
                  className="sm:col-span-2 px-3 py-2 bg-[#161922] border border-zinc-800 rounded-lg text-sm text-zinc-100"
                />
              </div>
              <button
                type="submit"
                disabled={addingKey === 'manual'}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs cursor-pointer"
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
                <p className="text-sm font-medium text-zinc-300">
                  {t('search.idleTitle')}
                </p>
                <p className="text-xs text-zinc-500">
                  {t('search.idleDesc')}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 max-w-md mx-auto">
                {QUICK_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handlePickSuggestion(s)}
                    className="px-3 py-1.5 rounded-full bg-[#0c0e14] hover:bg-zinc-800/90 border border-zinc-800 hover:border-amber-500/40 text-xs text-zinc-300 hover:text-amber-300 transition-colors cursor-pointer"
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
              <p className="py-6 text-center text-xs text-zinc-500">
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
                  className="p-3 rounded-xl bg-[#0c0e14] border border-zinc-800/70 flex items-center gap-3.5"
                >
                  <div className="shrink-0 w-12 h-18 rounded-lg bg-zinc-800/80" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-44 rounded bg-zinc-800/80" />
                    <div className="h-3 w-full max-w-xs rounded bg-zinc-800/50" />
                  </div>
                  <div className="shrink-0 w-16 h-8 rounded-xl bg-zinc-800/80" />
                </li>
              ))}
            </ul>
          )}

          {/* Empty results */}
          {!isSearching && hasSearched && results.length === 0 && (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-zinc-400">
                {t('search.noResults', { query: debouncedQuery })}
              </p>
              <button
                type="button"
                onClick={handleToggleManual}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-amber-300 border border-zinc-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('search.addManuallyCta', { query: debouncedQuery })}
              </button>
            </div>
          )}

          {/* Live Results List */}
          {results.length > 0 && (
            <ul
              className={`space-y-2 transition-opacity duration-150 ${
                isSearching ? 'opacity-60' : 'opacity-100'
              }`}
            >
              {results.map((r, idx) => {
                const key = resultKey(r, idx);
                const isAdded = addedKeys.has(key);
                const isAdding = addingKey === key;

                return (
                  <li
                    key={key}
                    className="group p-3 rounded-xl bg-[#0c0e14] hover:bg-[#111520] border border-zinc-800/80 hover:border-amber-500/35 flex items-center gap-3.5 transition-all"
                  >
                    <MediaPoster
                      src={r.posterUrl}
                      title={r.title}
                      mediaType={r.mediaType}
                      year={r.year}
                      size="md"
                      className="shrink-0 w-12 h-18 rounded-lg shadow-sm"
                    />

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-zinc-100 group-hover:text-amber-100 transition-colors truncate">
                          {r.title}
                        </h3>
                        {r.year && (
                          <span className="text-xs text-zinc-500">
                            ({r.year})
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] uppercase font-semibold tracking-wide ${
                            r.mediaType === 'series'
                              ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
                              : 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                          }`}
                        >
                          {r.mediaType === 'series'
                            ? t('common.series')
                            : t('common.movie')}
                        </span>
                      </div>
                      {r.overview && (
                        <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                          {r.overview}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isAdding || isAdded}
                      onClick={() => void handleAddResult(r, key)}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                        isAdded
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-amber-500 hover:bg-amber-400 active:scale-95 text-zinc-950 shadow-sm shadow-amber-500/20'
                      }`}
                    >
                      {isAdded ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> {t('search.added')}
                        </>
                      ) : isAdding ? (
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
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
