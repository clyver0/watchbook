import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  EyeOff,
  Film,
  Filter,
  Globe,
  Info,
  LayoutGrid,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Tv,
  X,
} from 'lucide-react';
import {
  getLocalIsoDate,
  type AddWatchItemRequest,
  type MediaDiscoverSort,
  type MediaSearchResult,
  type MediaSearchType,
  type WatchItem,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { ApiError, api } from '../lib/api';
import { MediaPoster } from './MediaPoster';
import { TitleDetailModal } from './TitleDetailModal';

interface DiscoverLibraryProps {
  teamId: string;
  country: string;
  existingItems: WatchItem[];
  onAdd: (payload: AddWatchItemRequest) => Promise<unknown>;
}

const DEFAULT_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Biography',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Sport',
  'Thriller',
  'War',
  'Western',
  'Reality-TV',
  'Talk-Show',
  'Game-Show',
] as const;

const DECADE_PRESETS = [
  { label: '2020s', from: 2020, to: 2029 },
  { label: '2010s', from: 2010, to: 2019 },
  { label: '2000s', from: 2000, to: 2009 },
  { label: '90s', from: 1990, to: 1999 },
  { label: '80s', from: 1980, to: 1989 },
  { label: '70s', from: 1970, to: 1979 },
  { label: 'Classic', from: 1920, to: 1969 },
] as const;

const RATING_OPTIONS = [
  { label: 'Any', value: 0 },
  { label: '6.0+', value: 6 },
  { label: '7.0+', value: 7 },
  { label: '7.5+', value: 7.5 },
  { label: '8.0+', value: 8 },
  { label: '8.5+', value: 8.5 },
] as const;

const RUNTIME_OPTIONS = [
  { label: 'Any length', value: 0 },
  { label: '≤ 90m (Quick)', value: 90 },
  { label: '≤ 120m (2h)', value: 120 },
  { label: '≤ 150m (2h30)', value: 150 },
] as const;

const COUNTRY_PRESETS = [
  '',
  'United States',
  'United Kingdom',
  'Japan',
  'South Korea',
  'France',
  'Brazil',
  'Spain',
  'Germany',
  'Italy',
  'Canada',
  'Mexico',
  'India',
  'Sweden',
] as const;

const SORT_OPTIONS: Array<{ id: MediaDiscoverSort; label: string }> = [
  { id: 'popular', label: 'Most Popular' },
  { id: 'rating', label: 'Top Rated (IMDb)' },
  { id: 'newest', label: 'Newest First' },
  { id: 'oldest', label: 'Oldest First' },
  { id: 'title', label: 'Title (A–Z)' },
];

const TYPE_TABS: Array<{
  id: MediaSearchType;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'all', label: 'All', icon: LayoutGrid },
  { id: 'movie', label: 'Movies', icon: Film },
  { id: 'series', label: 'Series', icon: Tv },
];

function itemIdentityKey(item: Pick<MediaSearchResult, 'mediaType' | 'title' | 'year' | 'externalIds'>): string {
  if (item.externalIds.imdbId) {
    return `${item.mediaType}:${item.externalIds.imdbId}`;
  }
  return `${item.mediaType}:${item.title.trim().toLowerCase()}:${item.year ?? ''}`;
}

export function DiscoverLibrary({
  teamId,
  country,
  existingItems,
  onAdd,
}: DiscoverLibraryProps) {
  const { t, formatGenre, formatCountry } = useI18n();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [mediaType, setMediaType] = useState<MediaSearchType>('all');
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [yearFromInput, setYearFromInput] = useState('');
  const [yearToInput, setYearToInput] = useState('');
  const [minRating, setMinRating] = useState<number>(0);
  const [maxRuntime, setMaxRuntime] = useState<number>(0);
  const [originCountry, setOriginCountry] = useState('');
  const [sort, setSort] = useState<MediaDiscoverSort>('popular');
  const [hideTracked, setHideTracked] = useState(false);
  const [filtersExpanded, setFiltersExpanded] = useState(true);

  const [page, setPage] = useState(1);
  const [accumulatedItems, setAccumulatedItems] = useState<MediaSearchResult[]>(
    [],
  );
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [justAddedKeys, setJustAddedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<MediaSearchResult | null>(null);

  // Debounce text search
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const parsedYearFrom = useMemo(() => {
    const n = Number.parseInt(yearFromInput.trim(), 10);
    return Number.isFinite(n) && n >= 1880 && n <= 2100 ? n : undefined;
  }, [yearFromInput]);

  const parsedYearTo = useMemo(() => {
    const n = Number.parseInt(yearToInput.trim(), 10);
    return Number.isFinite(n) && n >= 1880 && n <= 2100 ? n : undefined;
  }, [yearToInput]);

  const filterSignature = JSON.stringify({
    q: debouncedQuery,
    mediaType,
    genres: selectedGenres,
    yearFrom: parsedYearFrom,
    yearTo: parsedYearTo,
    minRating,
    maxRuntime,
    originCountry: originCountry.trim(),
    sort,
  });

  // Reset pagination to page 1 when filters change (keep previous items dimmed until new page 1 arrives)
  useEffect(() => {
    setPage(1);
  }, [filterSignature]);

  const discoverQuery = useQuery({
    queryKey: ['media-discover', filterSignature, page],
    queryFn: ({ signal }) =>
      api.discoverMedia(
        {
          q: debouncedQuery || undefined,
          type: mediaType,
          genres: selectedGenres,
          yearFrom: parsedYearFrom,
          yearTo: parsedYearTo,
          minRating: minRating > 0 ? minRating : undefined,
          maxRuntime: maxRuntime > 0 ? maxRuntime : undefined,
          country: originCountry.trim() || undefined,
          sort,
          page,
          pageSize: 36,
        },
        signal,
      ),
    staleTime: 2 * 60 * 1000,
    retry: false,
  });

  // Accumulate pages smoothly
  useEffect(() => {
    if (!discoverQuery.data) return;
    const incoming = discoverQuery.data.items;
    if (page === 1) {
      setAccumulatedItems(incoming);
    } else {
      setAccumulatedItems((prev) => {
        const seen = new Set(prev.map(itemIdentityKey));
        const merged = [...prev];
        for (const it of incoming) {
          const k = itemIdentityKey(it);
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(it);
          }
        }
        return merged;
      });
    }
  }, [discoverQuery.data, page]);

  // Lookup map of titles already in couple's queue / diary
  const trackedStatusMap = useMemo(() => {
    const byImdb = new Map<string, 'queued' | 'completed'>();
    const byTitle = new Map<string, 'queued' | 'completed'>();
    for (const item of existingItems) {
      const st = item.status === 'completed' ? 'completed' : 'queued';
      if (item.externalIds.imdbId) {
        byImdb.set(`${item.mediaType}:${item.externalIds.imdbId}`, st);
      }
      byTitle.set(
        `${item.mediaType}:${item.title.trim().toLowerCase()}:${item.year ?? ''}`,
        st,
      );
    }
    return { byImdb, byTitle };
  }, [existingItems]);

  const getQueueStatus = (
    item: MediaSearchResult,
  ): 'none' | 'queued' | 'completed' => {
    const key = itemIdentityKey(item);
    if (justAddedKeys.has(key)) return 'queued';
    if (item.externalIds.imdbId) {
      const found = trackedStatusMap.byImdb.get(
        `${item.mediaType}:${item.externalIds.imdbId}`,
      );
      if (found) return found;
    }
    const byTitle = trackedStatusMap.byTitle.get(
      `${item.mediaType}:${item.title.trim().toLowerCase()}:${item.year ?? ''}`,
    );
    return byTitle ?? 'none';
  };

  const visibleItems = useMemo(() => {
    if (!hideTracked) return accumulatedItems;
    return accumulatedItems.filter((it) => getQueueStatus(it) === 'none');
  }, [accumulatedItems, hideTracked, trackedStatusMap, justAddedKeys]);

  const availableGenres =
    discoverQuery.data?.availableGenres?.length
      ? discoverQuery.data.availableGenres
      : [...DEFAULT_GENRES];

  const activeFilterCount =
    selectedGenres.length +
    (parsedYearFrom !== undefined || parsedYearTo !== undefined ? 1 : 0) +
    (minRating > 0 ? 1 : 0) +
    (maxRuntime > 0 ? 1 : 0) +
    (originCountry.trim() ? 1 : 0) +
    (hideTracked ? 1 : 0);

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre)
        ? prev.filter((g) => g !== genre)
        : [...prev, genre],
    );
  };

  const applyDecade = (from: number, to: number) => {
    if (parsedYearFrom === from && parsedYearTo === to) {
      setYearFromInput('');
      setYearToInput('');
    } else {
      setYearFromInput(String(from));
      setYearToInput(String(to));
    }
  };

  const resetAllFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setMediaType('all');
    setSelectedGenres([]);
    setYearFromInput('');
    setYearToInput('');
    setMinRating(0);
    setMaxRuntime(0);
    setOriginCountry('');
    setSort('popular');
    setHideTracked(false);
    setActionError(null);
  };

  const handleAddToQueue = async (item: MediaSearchResult) => {
    const key = itemIdentityKey(item);
    setActionError(null);
    setAddingKey(key);
    try {
      await onAdd({
        teamId,
        mediaType: item.mediaType,
        title: item.title,
        year: item.year,
        posterUrl: item.posterUrl,
        overview: item.overview,
        externalIds: item.externalIds,
        country,
        clientToday: getLocalIsoDate(),
      });
      setJustAddedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Could not add title to queue',
      );
    } finally {
      setAddingKey(null);
    }
  };

  const isLoadingInitial =
    discoverQuery.isPending ||
    (discoverQuery.isFetching && page === 1 && accumulatedItems.length === 0);
  const isRefreshingPage1 = discoverQuery.isFetching && page === 1;
  const isLoadingMore = discoverQuery.isFetching && page > 1;
  const hasMore = discoverQuery.data?.hasMore ?? false;

  return (
    <section aria-label="Discover Library" className="space-y-5">
      {/* Top Library Header & Search Bar */}
      <div className="rounded-2xl bg-[#161922] border border-zinc-800/90 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-zinc-100">
                {t('discover.title')}
              </h2>
              <p className="text-xs text-zinc-400">{t('discover.subtitle')}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFiltersExpanded((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0d0f14] hover:bg-zinc-800/80 border border-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            {t('discover.filters')}
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-bold">
                {activeFilterCount}
              </span>
            )}
            {filtersExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
            )}
          </button>
        </div>

        {/* Search Input + Type Switch + Sort */}
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1 group">
            <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-amber-400 pointer-events-none">
              {isRefreshingPage1 ? (
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              ) : (
                <Search className="w-4 h-4" />
              )}
            </div>
            <input
              type="text"
              role="searchbox"
              aria-label="Search library"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('discover.searchPlaceholder')}
              className="w-full pl-10 pr-9 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear library search"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedQuery('');
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Library media type"
            className="inline-flex p-1 bg-[#0d0f14] rounded-xl border border-zinc-800 shrink-0"
          >
            {TYPE_TABS.map(({ id, icon: Icon }) => {
              const active = mediaType === id;
              const tabLabel =
                id === 'all'
                  ? t('common.all')
                  : id === 'movie'
                    ? t('common.movies')
                    : t('common.series');
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMediaType(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tabLabel}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Sort titles"
            value={sort}
            onChange={(e) => setSort(e.target.value as MediaDiscoverSort)}
            className="px-3 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-xs font-medium text-zinc-200 focus:outline-none focus:border-amber-500/70 shrink-0 cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {t('discover.sortPrefix', {
                  label: t(`discover.sort.${opt.id}`),
                })}
              </option>
            ))}
          </select>
        </div>

        {/* Collapsible Niche Filters Panel */}
        {filtersExpanded && (
          <div className="pt-3 border-t border-zinc-800/80 space-y-4">
            {/* Multi-Genre Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Filter className="w-3 h-3 text-amber-400" />
                  {t('discover.genresLabel')}
                </span>
                {selectedGenres.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedGenres([])}
                    className="text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    {t('discover.clearGenres', {
                      count: selectedGenres.length,
                    })}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableGenres.map((genre) => {
                  const selected = selectedGenres.includes(genre);
                  return (
                    <button
                      key={genre}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleGenre(genre)}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium transition-all cursor-pointer border ${
                        selected
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm'
                          : 'bg-[#0d0f14] text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      {formatGenre(genre)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Year Range + Decades + Rating + Runtime + Country */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {/* Year / Decade */}
              <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block">
                  {t('discover.releaseYear')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1880}
                    max={2030}
                    aria-label="Year from"
                    placeholder={t('discover.yearFrom')}
                    value={yearFromInput}
                    onChange={(e) => setYearFromInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-[#161922] border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-600"
                  />
                  <span className="text-zinc-600 text-xs">–</span>
                  <input
                    type="number"
                    min={1880}
                    max={2030}
                    aria-label="Year to"
                    placeholder={t('discover.yearTo')}
                    value={yearToInput}
                    onChange={(e) => setYearToInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-[#161922] border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-600"
                  />
                </div>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {DECADE_PRESETS.map((dec) => {
                    const active =
                      parsedYearFrom === dec.from && parsedYearTo === dec.to;
                    return (
                      <button
                        key={dec.label}
                        type="button"
                        onClick={() => applyDecade(dec.from, dec.to)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-medium cursor-pointer border ${
                          active
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-[#161922] text-zinc-400 border-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {dec.label === 'Classic'
                          ? t('discover.decadeClassic')
                          : dec.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Minimum IMDb Rating */}
              <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                  <Star className="w-3 h-3 text-amber-400" />
                  {t('discover.minRating')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {RATING_OPTIONS.map((opt) => {
                    const active = minRating === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setMinRating(opt.value)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer border ${
                          active
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-[#161922] text-zinc-400 border-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {opt.value === 0 ? t('discover.ratingAny') : opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Max Runtime */}
              <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-amber-400" />
                  {t('discover.maxDuration')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {RUNTIME_OPTIONS.map((opt) => {
                    const active = maxRuntime === opt.value;
                    const optLabel =
                      opt.value === 0
                        ? t('discover.durationAny')
                        : opt.value === 90
                          ? t('discover.duration90')
                          : opt.value === 120
                            ? t('discover.duration120')
                            : t('discover.duration150');
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setMaxRuntime(opt.value)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer border ${
                          active
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-[#161922] text-zinc-400 border-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {optLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Country / Cinema Origin + Hide Tracked */}
              <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                <label
                  htmlFor="discover-country"
                  className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1"
                >
                  <Globe className="w-3 h-3 text-amber-400" />
                  {t('discover.originCountry')}
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="discover-country"
                    value={
                      COUNTRY_PRESETS.includes(
                        originCountry as (typeof COUNTRY_PRESETS)[number],
                      )
                        ? originCountry
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        setOriginCountry(e.target.value);
                      }
                    }}
                    className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#161922] border border-zinc-800 rounded-lg text-xs text-zinc-100"
                  >
                    <option value="">{t('discover.countryAny')}</option>
                    {COUNTRY_PRESETS.filter(Boolean).map((c) => (
                      <option key={c} value={c}>
                        {formatCountry(c)}
                      </option>
                    ))}
                    {originCountry &&
                      !COUNTRY_PRESETS.includes(
                        originCountry as (typeof COUNTRY_PRESETS)[number],
                      ) && <option value="__custom__">{originCountry}</option>}
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-1 text-xs text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hideTracked}
                    onChange={(e) => setHideTracked(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 accent-amber-500"
                  />
                  <EyeOff className="w-3.5 h-3.5 text-zinc-500" />
                  {t('discover.hideTracked')}
                </label>
              </div>
            </div>

            {/* Active Filters Strip */}
            {(activeFilterCount > 0 || debouncedQuery) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {selectedGenres.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => toggleGenre(g)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 cursor-pointer"
                    >
                      {formatGenre(g)} <X className="w-3 h-3" />
                    </button>
                  ))}
                  {(parsedYearFrom !== undefined ||
                    parsedYearTo !== undefined) && (
                    <button
                      type="button"
                      onClick={() => {
                        setYearFromInput('');
                        setYearToInput('');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
                    >
                      Year: {parsedYearFrom ?? '…'}–{parsedYearTo ?? '…'}{' '}
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {minRating > 0 && (
                    <button
                      type="button"
                      onClick={() => setMinRating(0)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
                    >
                      IMDb {minRating.toFixed(1)}+ <X className="w-3 h-3" />
                    </button>
                  )}
                  {maxRuntime > 0 && (
                    <button
                      type="button"
                      onClick={() => setMaxRuntime(0)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
                    >
                      ≤ {maxRuntime}m <X className="w-3 h-3" />
                    </button>
                  )}
                  {originCountry.trim() && (
                    <button
                      type="button"
                      onClick={() => setOriginCountry('')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
                    >
                      {originCountry} <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-amber-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('discover.resetAll')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Status / Count Bar */}
      <div className="flex items-center justify-between px-1 text-xs text-zinc-400">
        <span>
          {isLoadingInitial
            ? t('discover.loadingCatalog')
            : visibleItems.length === 1
              ? t('discover.showingOne')
              : t('discover.showingMany', { count: visibleItems.length })}
          {debouncedQuery
            ? t('discover.matchingQuery', { query: debouncedQuery })
            : ''}
        </span>
        {isRefreshingPage1 && !isLoadingInitial && (
          <span className="inline-flex items-center gap-1.5 text-amber-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {t('discover.updating')}
          </span>
        )}
      </div>

      {/* Error Banner */}
      {(actionError || discoverQuery.error) && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between"
        >
          <span>
            {actionError ??
              (discoverQuery.error instanceof ApiError
                ? discoverQuery.error.message
                : 'Failed to load catalog')}
          </span>
          <button
            type="button"
            onClick={() => {
              setActionError(null);
              void discoverQuery.refetch();
            }}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Skeleton Grid */}
      {isLoadingInitial && (
        <div
          aria-label="Loading library titles"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse"
        >
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-3.5 flex gap-3.5"
            >
              <div className="w-24 h-36 rounded-xl bg-zinc-800/80 shrink-0" />
              <div className="flex-1 space-y-2.5 py-1">
                <div className="h-4 w-3/4 rounded bg-zinc-800/80" />
                <div className="h-3 w-1/2 rounded bg-zinc-800/60" />
                <div className="h-3 w-full rounded bg-zinc-800/40" />
                <div className="h-3 w-5/6 rounded bg-zinc-800/40" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoadingInitial && visibleItems.length === 0 && (
        <div className="rounded-2xl bg-[#161922] border border-zinc-800 p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-200">
            {t('discover.emptyTitle')}
          </p>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            {t('discover.emptyDesc')}
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            {hasMore && (
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                className="px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold cursor-pointer"
              >
                {t('discover.scanDeeper')}
              </button>
            )}
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold cursor-pointer"
            >
              {t('discover.resetAllBtn')}
            </button>
          </div>
        </div>
      )}

      {/* Rich Multi-Title Browse Grid */}
      {visibleItems.length > 0 && (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 transition-opacity ${
            isRefreshingPage1 ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {visibleItems.map((item) => {
            const key = itemIdentityKey(item);
            const queueStatus = getQueueStatus(item);
            const isAdding = addingKey === key;
            const trailerHref =
              item.trailerUrl ??
              `https://www.youtube.com/results?search_query=${encodeURIComponent(
                `${item.title}${item.year ? ` ${item.year}` : ''} official trailer`,
              )}`;

            return (
              <article
                key={key}
                className="group rounded-2xl bg-[#161922] hover:bg-[#191d28] border border-zinc-800/90 hover:border-amber-500/40 p-3.5 flex flex-col justify-between gap-3 transition-all shadow-sm"
              >
                <div className="flex gap-3.5">
                  <button
                    type="button"
                    onClick={() => setDetailItem(item)}
                    className="relative shrink-0 rounded-xl overflow-hidden focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer self-start"
                    aria-label={`View details for ${item.title}`}
                  >
                    <MediaPoster
                      src={item.posterUrl}
                      title={item.title}
                      mediaType={item.mediaType}
                      year={item.year}
                      size="lg"
                      className="w-24 h-36 rounded-xl"
                    />
                    {item.imdbRating !== undefined && (
                      <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-sm text-[10px] font-bold text-amber-300 border border-amber-500/30">
                        <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                        {item.imdbRating.toFixed(1)}
                      </span>
                    )}
                  </button>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider ${
                          item.mediaType === 'series'
                            ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                        }`}
                      >
                        {item.mediaType === 'series'
                          ? t('common.series')
                          : t('common.movie')}
                      </span>
                      {item.year && (
                        <span className="text-[11px] font-medium text-zinc-400">
                          {item.year}
                        </span>
                      )}
                      {item.runtimeMinutes && (
                        <span className="text-[11px] text-zinc-500">
                          · {item.runtimeMinutes}m
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setDetailItem(item)}
                      className="text-left block w-full cursor-pointer"
                    >
                      <h3 className="text-sm font-bold text-zinc-100 group-hover:text-amber-200 transition-colors line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                    </button>

                    {item.genres && item.genres.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.genres.slice(0, 3).map((g) => (
                          <span
                            key={g}
                            className="px-1.5 py-0.5 rounded bg-[#0d0f14] border border-zinc-800 text-[10px] text-zinc-400"
                          >
                            {formatGenre(g)}
                          </span>
                        ))}
                      </div>
                    )}

                    {item.overview ? (
                      <p className="text-xs text-zinc-400 line-clamp-3 leading-relaxed">
                        {item.overview}
                      </p>
                    ) : (
                      <p className="text-[11px] text-zinc-600 italic">
                        {t('discover.tapDetails')}
                      </p>
                    )}
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="pt-2.5 border-t border-zinc-800/70 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <a
                      href={trailerHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-[11px] font-semibold transition-colors"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      {t('discover.trailer')}
                    </a>
                    <button
                      type="button"
                      onClick={() => setDetailItem(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 text-zinc-300 border border-zinc-800 text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      <Info className="w-3 h-3" />
                      {t('common.details')}
                    </button>
                  </div>

                  {queueStatus === 'queued' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold">
                      <Check className="w-3.5 h-3.5" />
                      {t('discover.inQueue')}
                    </span>
                  ) : queueStatus === 'completed' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[11px] font-semibold">
                      <Check className="w-3.5 h-3.5" />
                      {t('discover.watched')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isAdding}
                      onClick={() => void handleAddToQueue(item)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-95 disabled:opacity-60 text-zinc-950 font-semibold text-[11px] transition-all cursor-pointer"
                    >
                      {isAdding ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      {t('discover.queueBtn')}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Load More Pagination */}
      {hasMore && !isLoadingInitial && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={isLoadingMore}
            onClick={() => setPage((p) => p + 1)}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#161922] hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-100 disabled:opacity-60 cursor-pointer"
          >
            {isLoadingMore ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                {t('discover.loadingMore')}
              </>
            ) : (
              t('discover.loadMore')
            )}
          </button>
        </div>
      )}

      {/* Detail & Inline Trailer Modal */}
      <TitleDetailModal
        item={detailItem}
        queueStatus={detailItem ? getQueueStatus(detailItem) : 'none'}
        isAdding={
          detailItem ? addingKey === itemIdentityKey(detailItem) : false
        }
        onClose={() => setDetailItem(null)}
        onAdd={handleAddToQueue}
      />
    </section>
  );
}
