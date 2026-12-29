import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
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
  Sparkles,
  Star,
  Trash2,
  Tv,
  User,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  getLocalIsoDate,
  hasStructuredFilterIntent,
  parseDeterministicFilters,
  type AddWatchItemRequest,
  type AiParsedFilters,
  type MediaAwardFilter,
  type MediaDiscoverSort,
  type MediaPersonRole,
  type MediaSearchResult,
  type MediaSearchType,
  type PersonSuggestion,
  type WatchItem,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { ApiError, api } from '../lib/api';
import type { TranslationKey } from '../lib/i18n';
import { MediaPoster } from './MediaPoster';
import { TitleDetailModal } from './TitleDetailModal';

interface DiscoverLibraryProps {
  teamId: string;
  country: string;
  existingItems: WatchItem[];
  onAdd: (payload: AddWatchItemRequest) => Promise<unknown>;
  onRemove?: (itemId: string) => Promise<unknown> | void;
}

type FilterDrawerTab = 'genres' | 'people' | 'awards' | 'more';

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

const DURATION_PRESETS: Array<{
  id: string;
  labelKey: TranslationKey;
  min?: number;
  max?: number;
}> = [
  { id: 'any', labelKey: 'discover.durationAny' },
  { id: 'under90', labelKey: 'discover.durationUnder90', max: 90 },
  { id: '90to120', labelKey: 'discover.duration90to120', min: 90, max: 120 },
  { id: '120to150', labelKey: 'discover.duration120to150', min: 120, max: 150 },
  { id: 'over150', labelKey: 'discover.durationOver150', min: 150 },
];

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

const SORT_OPTIONS: Array<{ id: MediaDiscoverSort; labelKey: TranslationKey }> =
  [
    { id: 'popular', labelKey: 'discover.sort.popular' },
    { id: 'rating', labelKey: 'discover.sort.rating' },
    { id: 'awards', labelKey: 'discover.sort.awards' },
    { id: 'newest', labelKey: 'discover.sort.newest' },
    { id: 'oldest', labelKey: 'discover.sort.oldest' },
    { id: 'runtime_asc', labelKey: 'discover.sort.runtime_asc' },
    { id: 'runtime_desc', labelKey: 'discover.sort.runtime_desc' },
    { id: 'title', labelKey: 'discover.sort.title' },
  ];

const TYPE_TABS: Array<{
  id: MediaSearchType;
  labelKey: TranslationKey;
  icon: typeof LayoutGrid;
}> = [
  { id: 'all', labelKey: 'common.all', icon: LayoutGrid },
  { id: 'movie', labelKey: 'common.movies', icon: Film },
  { id: 'series', labelKey: 'common.series', icon: Tv },
];

const PERSON_ROLES: Array<{ id: MediaPersonRole; labelKey: TranslationKey }> = [
  { id: 'any', labelKey: 'discover.role.any' },
  { id: 'director', labelKey: 'discover.role.director' },
  { id: 'cast', labelKey: 'discover.role.cast' },
  { id: 'writer', labelKey: 'discover.role.writer' },
];

const AWARD_OPTIONS: Array<{ id: MediaAwardFilter; labelKey: TranslationKey }> =
  [
    { id: 'any_award', labelKey: 'discover.award.any_award' },
    { id: 'oscar_winner', labelKey: 'discover.award.oscar_winner' },
    { id: 'oscar_nominated', labelKey: 'discover.award.oscar_nominated' },
    { id: 'golden_globe', labelKey: 'discover.award.golden_globe' },
    { id: 'emmy', labelKey: 'discover.award.emmy' },
    { id: 'bafta', labelKey: 'discover.award.bafta' },
    { id: 'highly_awarded', labelKey: 'discover.award.highly_awarded' },
  ];

function itemIdentityKey(
  item: Pick<MediaSearchResult, 'mediaType' | 'title' | 'year' | 'externalIds'>,
): string {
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
  onRemove,
}: DiscoverLibraryProps) {
  const { language, t, formatGenre, formatCountry } = useI18n();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [mediaType, setMediaType] = useState<MediaSearchType>('all');
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [excludedGenres, setExcludedGenres] = useState<string[]>([]);
  const [genreMode, setGenreMode] = useState<'include' | 'exclude'>('include');
  const [selectedPeople, setSelectedPeople] = useState<PersonSuggestion[]>([]);
  const [personInput, setPersonInput] = useState('');
  const [debouncedPersonQuery, setDebouncedPersonQuery] = useState('');
  const [brokenAvatarIds, setBrokenAvatarIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [personRole, setPersonRole] = useState<MediaPersonRole>('any');
  const [awardFilter, setAwardFilter] = useState<MediaAwardFilter | undefined>(
    undefined,
  );
  const [yearFromInput, setYearFromInput] = useState('');
  const [yearToInput, setYearToInput] = useState('');
  const [minRating, setMinRating] = useState<number>(0);
  const [minRuntime, setMinRuntime] = useState<number | undefined>(undefined);
  const [maxRuntime, setMaxRuntime] = useState<number | undefined>(undefined);
  const [originCountry, setOriginCountry] = useState('');
  const [sort, setSort] = useState<MediaDiscoverSort>('popular');
  const [hideTracked, setHideTracked] = useState(false);

  // Compact drawer state — collapsed by default!
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [activeFilterTab, setActiveFilterTab] =
    useState<FilterDrawerTab>('genres');

  // Hybrid AI Smart Filter state
  const [isParsingSmart, setIsParsingSmart] = useState(false);
  const [smartBadgeSource, setSmartBadgeSource] = useState<
    'llm' | 'deterministic' | null
  >(null);

  const [pageState, setPageState] = useState<{ sig: string; page: number }>({
    sig: '',
    page: 1,
  });
  const [accumulatedItems, setAccumulatedItems] = useState<MediaSearchResult[]>(
    [],
  );
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [justAddedKeys, setJustAddedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [addedItemIds, setAddedItemIds] = useState<Map<string, string>>(
    () => new Map(),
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

  // Debounce person profile autocomplete input
  useEffect(() => {
    const trimmed = personInput.trim();
    if (trimmed.length < 2) {
      setDebouncedPersonQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedPersonQuery(trimmed);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [personInput]);

  const peopleLookupQuery = useQuery({
    queryKey: ['media-people-lookup', debouncedPersonQuery],
    queryFn: ({ signal }) => api.searchPeople(debouncedPersonQuery, 8, signal),
    enabled: debouncedPersonQuery.length >= 2,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const selectedPeopleNames = useMemo(
    () => selectedPeople.map((p) => p.name),
    [selectedPeople],
  );

  const parsedYearFrom = useMemo(() => {
    const n = Number.parseInt(yearFromInput.trim(), 10);
    return Number.isFinite(n) && n >= 1880 && n <= 2100 ? n : undefined;
  }, [yearFromInput]);

  const parsedYearTo = useMemo(() => {
    const n = Number.parseInt(yearToInput.trim(), 10);
    return Number.isFinite(n) && n >= 1880 && n <= 2100 ? n : undefined;
  }, [yearToInput]);

  // Detect natural-language filter intent for the Smart/AI button
  const smartIntentPreview = useMemo(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      return { showButton: false, hasIntent: false };
    }
    const deterministic = parseDeterministicFilters(trimmed);
    const hasIntent = hasStructuredFilterIntent(deterministic);
    return {
      showButton: hasIntent || trimmed.includes(' '),
      hasIntent,
    };
  }, [searchInput]);

  const filterSignature = JSON.stringify({
    q: debouncedQuery,
    mediaType,
    genres: selectedGenres,
    excludeGenres: excludedGenres,
    people: selectedPeopleNames,
    personRole: selectedPeopleNames.length > 0 ? personRole : 'any',
    award: awardFilter,
    yearFrom: parsedYearFrom,
    yearTo: parsedYearTo,
    minRating,
    minRuntime,
    maxRuntime,
    originCountry: originCountry.trim(),
    sort,
  });

  const page = pageState.sig === filterSignature ? pageState.page : 1;

  const discoverQuery = useQuery({
    queryKey: ['media-discover', filterSignature, page],
    queryFn: ({ signal }) =>
      api.discoverMedia(
        {
          q: debouncedQuery || undefined,
          type: mediaType,
          genres: selectedGenres,
          excludeGenres: excludedGenres,
          people: selectedPeopleNames.length > 0 ? selectedPeopleNames : undefined,
          personRole: selectedPeopleNames.length > 0 ? personRole : undefined,
          award: awardFilter,
          yearFrom: parsedYearFrom,
          yearTo: parsedYearTo,
          minRating: minRating > 0 ? minRating : undefined,
          minRuntime,
          maxRuntime,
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

  // Accumulate pages smoothly, resetting immediately on filter change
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
  }, [discoverQuery.data, page, filterSignature]);

  // Lookup map of titles already in couple's queue / diary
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

  const findTrackedEntry = (
    item: MediaSearchResult,
  ): { id?: string; status: 'none' | 'queued' | 'completed' } => {
    const key = itemIdentityKey(item);
    if (item.externalIds.imdbId) {
      const found = trackedItemMap.byImdb.get(
        `${item.mediaType}:${item.externalIds.imdbId}`,
      );
      if (found) return found;
    }
    const byTitle = trackedItemMap.byTitle.get(
      `${item.mediaType}:${item.title.trim().toLowerCase()}:${item.year ?? ''}`,
    );
    if (byTitle) return byTitle;
    if (justAddedKeys.has(key)) {
      return { id: addedItemIds.get(key), status: 'queued' };
    }
    return { status: 'none' };
  };

  const getQueueStatus = (
    item: MediaSearchResult,
  ): 'none' | 'queued' | 'completed' => {
    return findTrackedEntry(item).status;
  };

  const visibleItems = useMemo(() => {
    if (!hideTracked) return accumulatedItems;
    return accumulatedItems.filter((it) => getQueueStatus(it) === 'none');
  }, [accumulatedItems, hideTracked, trackedItemMap, justAddedKeys, addedItemIds]);

  const availableGenres = discoverQuery.data?.availableGenres?.length
    ? discoverQuery.data.availableGenres
    : [...DEFAULT_GENRES];

  const peopleSuggestions: PersonSuggestion[] =
    discoverQuery.data?.people ?? [];

  // Per-tab and total active filter counts
  const genresTabCount = selectedGenres.length + excludedGenres.length;
  const peopleTabCount = selectedPeople.length;
  const awardsTabCount = awardFilter ? 1 : 0;
  const moreTabCount =
    (parsedYearFrom !== undefined || parsedYearTo !== undefined ? 1 : 0) +
    (minRating > 0 ? 1 : 0) +
    (minRuntime !== undefined || maxRuntime !== undefined ? 1 : 0) +
    (originCountry.trim() ? 1 : 0);

  const activeFilterCount =
    genresTabCount + peopleTabCount + awardsTabCount + moreTabCount;

  const hasAnyActiveChips = activeFilterCount > 0;
  const showSmartPresets =
    !searchInput.trim() &&
    !debouncedQuery &&
    !hasAnyActiveChips &&
    mediaType === 'all' &&
    sort === 'popular';

  const handleGenreClick = (genre: string) => {
    if (genreMode === 'include') {
      setExcludedGenres((prev) => prev.filter((g) => g !== genre));
      setSelectedGenres((prev) =>
        prev.includes(genre)
          ? prev.filter((g) => g !== genre)
          : [...prev, genre],
      );
    } else {
      setSelectedGenres((prev) => prev.filter((g) => g !== genre));
      setExcludedGenres((prev) =>
        prev.includes(genre)
          ? prev.filter((g) => g !== genre)
          : [...prev, genre],
      );
    }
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

  const applyDurationPreset = (min?: number, max?: number) => {
    if (minRuntime === min && maxRuntime === max) {
      setMinRuntime(undefined);
      setMaxRuntime(undefined);
    } else {
      setMinRuntime(min);
      setMaxRuntime(max);
    }
  };

  const addSelectedPerson = (
    person: PersonSuggestion,
    role?: MediaPersonRole,
  ) => {
    const cleanName = person.name.trim();
    if (!cleanName) return;
    setSelectedPeople((prev) => {
      const exists = prev.some(
        (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase(),
      );
      if (exists) return prev;
      if (prev.length >= 5) return prev;
      return [...prev, { ...person, name: cleanName }];
    });
    if (role) {
      setPersonRole(role);
    }
    setPersonInput('');
    setDebouncedPersonQuery('');
    setSmartBadgeSource(null);
  };

  const removeSelectedPerson = (name: string) => {
    setSelectedPeople((prev) => {
      const next = prev.filter(
        (p) => p.name.trim().toLowerCase() !== name.trim().toLowerCase(),
      );
      if (next.length === 0) {
        setPersonRole('any');
      }
      return next;
    });
  };

  const selectPersonFilter = (
    personOrName: string | PersonSuggestion,
    role?: MediaPersonRole,
  ) => {
    const profile: PersonSuggestion =
      typeof personOrName === 'string'
        ? {
            id: `custom:${personOrName.trim().toLowerCase()}`,
            name: personOrName.trim(),
            source: 'imdb',
          }
        : personOrName;
    addSelectedPerson(profile, role);
    setSearchInput('');
    setDebouncedQuery('');
  };

  const applyParsedFilters = (
    parsed: AiParsedFilters,
    source: 'llm' | 'deterministic',
  ) => {
    setMediaType(parsed.mediaType ?? 'all');
    setSelectedGenres(parsed.genres ?? []);
    setExcludedGenres(parsed.excludeGenres ?? []);
    setSelectedPeople(
      parsed.person
        ? [
            {
              id: `ai:${parsed.person.trim().toLowerCase()}`,
              name: parsed.person.trim(),
              source: 'imdb',
            },
          ]
        : [],
    );
    setPersonInput('');
    setDebouncedPersonQuery('');
    setPersonRole(parsed.person ? (parsed.personRole ?? 'any') : 'any');
    setAwardFilter(parsed.award);
    setYearFromInput(
      parsed.yearFrom !== undefined ? String(parsed.yearFrom) : '',
    );
    setYearToInput(parsed.yearTo !== undefined ? String(parsed.yearTo) : '');
    setMinRating(parsed.minRating ?? 0);
    setMinRuntime(parsed.minRuntime);
    setMaxRuntime(parsed.maxRuntime);
    setOriginCountry(parsed.country ?? '');
    setSort(parsed.sort ?? 'popular');
    const nextResidual = parsed.residualQuery ?? '';
    setSearchInput(nextResidual);
    setDebouncedQuery(nextResidual);
    setSmartBadgeSource(source);
  };

  const handleSmartFilter = async () => {
    const query = searchInput.trim();
    if (!query || isParsingSmart) return;
    setIsParsingSmart(true);
    setActionError(null);
    try {
      const response = await api.parseAiFilters({
        query,
        locale: language,
        currentType: mediaType,
      });
      if (hasStructuredFilterIntent(response.filters)) {
        applyParsedFilters(response.filters, response.source);
      } else {
        setDebouncedQuery(query);
      }
    } catch {
      const fallback = parseDeterministicFilters(query);
      if (hasStructuredFilterIntent(fallback)) {
        applyParsedFilters(fallback, 'deterministic');
      } else {
        setDebouncedQuery(query);
      }
    } finally {
      setIsParsingSmart(false);
    }
  };

  const resetAllFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setMediaType('all');
    setSelectedGenres([]);
    setExcludedGenres([]);
    setSelectedPeople([]);
    setPersonInput('');
    setDebouncedPersonQuery('');
    setPersonRole('any');
    setAwardFilter(undefined);
    setYearFromInput('');
    setYearToInput('');
    setMinRating(0);
    setMinRuntime(undefined);
    setMaxRuntime(undefined);
    setOriginCountry('');
    setSort('popular');
    setHideTracked(false);
    setSmartBadgeSource(null);
    setActionError(null);
  };

  const handleAddToQueue = async (item: MediaSearchResult) => {
    const key = itemIdentityKey(item);
    setActionError(null);
    setAddingKey(key);
    try {
      const res = (await onAdd({
        teamId,
        mediaType: item.mediaType,
        title: item.title,
        year: item.year,
        posterUrl: item.posterUrl,
        overview: item.overview,
        externalIds: item.externalIds,
        country,
        clientToday: getLocalIsoDate(),
      })) as { item?: { id?: string } } | undefined;
      const createdId = res?.item?.id;
      if (createdId) {
        setAddedItemIds((prev) => {
          const next = new Map(prev);
          next.set(key, createdId);
          return next;
        });
      }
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

  const handleRemoveFromQueue = async (item: MediaSearchResult) => {
    if (!onRemove) return;
    const key = itemIdentityKey(item);
    const trackedId = findTrackedEntry(item).id ?? addedItemIds.get(key);
    if (!trackedId) return;
    setActionError(null);
    setRemovingKey(key);
    try {
      await onRemove(trackedId);
      setJustAddedKeys((prev) => {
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
        err instanceof ApiError
          ? err.message
          : 'Could not remove title from queue',
      );
    } finally {
      setRemovingKey(null);
    }
  };

  const formatRuntimeChip = () => {
    if (minRuntime !== undefined && maxRuntime !== undefined) {
      return `${minRuntime}–${maxRuntime}m`;
    }
    if (maxRuntime !== undefined) {
      return `≤ ${maxRuntime}m`;
    }
    if (minRuntime !== undefined) {
      return `${minRuntime}m+`;
    }
    return '';
  };

  const getAwardLabel = (award: MediaAwardFilter) => {
    const found = AWARD_OPTIONS.find((a) => a.id === award);
    return found ? t(found.labelKey) : award;
  };

  const getRoleLabel = (role: MediaPersonRole) => {
    const found = PERSON_ROLES.find((r) => r.id === role);
    return found ? t(found.labelKey) : role;
  };

  const isLoadingInitial =
    discoverQuery.isPending ||
    (discoverQuery.isFetching && page === 1 && accumulatedItems.length === 0);
  const isRefreshingPage1 = discoverQuery.isFetching && page === 1;
  const isLoadingMore = discoverQuery.isFetching && page > 1;
  const hasMore = discoverQuery.data?.hasMore ?? false;

  return (
    <section aria-label="Discover Library" className="space-y-4">
      {/* Compact Slim Top Bar */}
      <div className="rounded-2xl bg-[#161922] border border-zinc-800/90 p-3.5 sm:p-4 space-y-3">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-zinc-100 truncate">
                {t('discover.title')}
              </h2>
              <p className="text-[11px] text-zinc-400 truncate hidden sm:block">
                {t('discover.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-pressed={hideTracked}
              aria-label={t('discover.hideTracked')}
              title={t('discover.hideTracked')}
              onClick={() => setHideTracked((prev) => !prev)}
              className={`min-h-9 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                hideTracked
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-[#0d0f14] text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('discover.hideTracked')}</span>
            </button>

            <button
              type="button"
              aria-expanded={filtersExpanded}
              onClick={() => setFiltersExpanded((prev) => !prev)}
              className={`min-h-9 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                filtersExpanded || activeFilterCount > 0
                  ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                  : 'bg-[#0d0f14] hover:bg-zinc-800/80 border-zinc-800 text-zinc-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              {t('discover.filters')}
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-bold leading-none">
                  {activeFilterCount}
                </span>
              )}
              {filtersExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              )}
            </button>
          </div>
        </div>

        {/* Primary Search Row: Search + Smart AI Button + Type Tabs + Sort */}
        <div className="flex flex-col md:flex-row gap-2">
          <div className="relative flex-1 min-w-0 group">
            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-amber-400 pointer-events-none">
              {isRefreshingPage1 || isParsingSmart ? (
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
              onKeyDown={(e) => {
                if (e.key === 'Enter' && smartIntentPreview.hasIntent) {
                  e.preventDefault();
                  void handleSmartFilter();
                }
              }}
              placeholder={t('discover.searchPlaceholder')}
              className={`w-full min-h-10 pl-9 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15 ${
                smartIntentPreview.showButton ? 'pr-32' : 'pr-10'
              }`}
            />

            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {smartIntentPreview.showButton && (
                <button
                  type="button"
                  aria-label="Smart AI filter"
                  disabled={isParsingSmart}
                  onClick={() => void handleSmartFilter()}
                  className={`min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer disabled:opacity-60 ${
                    smartIntentPreview.hasIntent
                      ? 'bg-amber-500 text-zinc-950 hover:bg-amber-400 shadow-sm'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25'
                  }`}
                >
                  {isParsingSmart ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  {t('discover.smartFilter')}
                </button>
              )}

              {searchInput && (
                <button
                  type="button"
                  aria-label="Clear library search"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQuery('');
                  }}
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            <div
              role="tablist"
              aria-label="Library media type"
              className="flex p-1 bg-[#0d0f14] rounded-xl border border-zinc-800 w-full sm:w-auto shrink-0"
            >
              {TYPE_TABS.map(({ id, labelKey, icon: Icon }) => {
                const active = mediaType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMediaType(id)}
                    className={`flex-1 sm:flex-none min-h-8 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    {t(labelKey)}
                  </button>
                );
              })}
            </div>

            <select
              aria-label="Sort titles"
              value={sort}
              onChange={(e) => setSort(e.target.value as MediaDiscoverSort)}
              className="w-full sm:w-auto min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs font-medium text-zinc-200 focus:outline-none focus:border-amber-500/70 shrink-0 cursor-pointer"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {t('discover.sortPrefix', { label: t(opt.labelKey) })}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Person Suggestion Chips */}
        {peopleSuggestions.length > 0 && (
          <div
            aria-label="Matching people"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            <Users className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            {peopleSuggestions.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPersonFilter(p)}
                className="min-h-8 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0d0f14] hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/40 text-xs text-zinc-200 transition-colors cursor-pointer shrink-0"
              >
                {p.imageUrl ? (
                  <img
                    src={p.imageUrl}
                    alt=""
                    className="w-4 h-4 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span className="font-medium">{p.name}</span>
                {p.knownFor && (
                  <span className="text-[10px] text-zinc-500 truncate max-w-[140px]">
                    · {p.knownFor}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* One-click Smart Presets (horizontal strip on mobile, wrapped on sm+) */}
        {showSmartPresets && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
            <button
              type="button"
              onClick={() => {
                setAwardFilter('oscar_winner');
                setSort('awards');
              }}
              className="shrink-0 min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0d0f14] hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/40 text-[11px] font-medium text-zinc-300 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <span>🏆</span>
              {t('discover.presetOscar')}
            </button>
            <button
              type="button"
              onClick={() => {
                selectPersonFilter('Christopher Nolan', 'director');
              }}
              className="shrink-0 min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0d0f14] hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/40 text-[11px] font-medium text-zinc-300 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <span>🎥</span>
              {t('discover.presetNolan')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMinRuntime(undefined);
                setMaxRuntime(90);
                setMinRating(7.5);
                setSort('rating');
              }}
              className="shrink-0 min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0d0f14] hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/40 text-[11px] font-medium text-zinc-300 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <span>⚡</span>
              {t('discover.presetShortGreat')}
            </button>
            <button
              type="button"
              onClick={() => {
                setOriginCountry('South Korea');
                setSelectedGenres(['Thriller']);
                setSort('rating');
              }}
              className="shrink-0 min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0d0f14] hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/40 text-[11px] font-medium text-zinc-300 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <span>🇰🇷</span>
              {t('discover.presetKoreanThriller')}
            </button>
          </div>
        )}

        {/* Active Filter Chips Row (always visible when any filter is active) */}
        {hasAnyActiveChips && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {smartBadgeSource && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[11px] font-semibold">
                  {smartBadgeSource === 'llm' ? (
                    <>
                      <Sparkles className="w-3 h-3" />
                      {t('discover.smartAiBadge')}
                    </>
                  ) : (
                    <>
                      <Zap className="w-3 h-3" />
                      {t('discover.smartLocalBadge')}
                    </>
                  )}
                </span>
              )}

              {selectedPeople.map((person) => (
                <button
                  key={`person-${person.id}`}
                  type="button"
                  aria-label={`Remove ${person.name}`}
                  onClick={() => removeSelectedPerson(person.name)}
                  className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 cursor-pointer"
                >
                  {person.imageUrl && !brokenAvatarIds.has(person.id) ? (
                    <img
                      src={person.imageUrl}
                      alt=""
                      onError={() =>
                        setBrokenAvatarIds((prev) => new Set(prev).add(person.id))
                      }
                      className="w-4 h-4 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <User className="w-3.5 h-3.5 ml-1 shrink-0" />
                  )}
                  <span>
                    {personRole !== 'any'
                      ? `${getRoleLabel(personRole)}: ${person.name}`
                      : person.name}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              ))}

              {awardFilter && (
                <button
                  type="button"
                  onClick={() => setAwardFilter(undefined)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 cursor-pointer"
                >
                  <Award className="w-3 h-3" />
                  {getAwardLabel(awardFilter)}
                  <X className="w-3 h-3" />
                </button>
              )}

              {selectedGenres.map((g) => (
                <button
                  key={`inc-${g}`}
                  type="button"
                  onClick={() =>
                    setSelectedGenres((prev) => prev.filter((x) => x !== g))
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 cursor-pointer"
                >
                  {formatGenre(g)} <X className="w-3 h-3" />
                </button>
              ))}

              {excludedGenres.map((g) => (
                <button
                  key={`exc-${g}`}
                  type="button"
                  onClick={() =>
                    setExcludedGenres((prev) => prev.filter((x) => x !== g))
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 cursor-pointer"
                >
                  {t('discover.noGenrePrefix', { genre: formatGenre(g) })}{' '}
                  <X className="w-3 h-3" />
                </button>
              ))}

              {(parsedYearFrom !== undefined || parsedYearTo !== undefined) && (
                <button
                  type="button"
                  onClick={() => {
                    setYearFromInput('');
                    setYearToInput('');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
                >
                  {parsedYearFrom ?? '…'}–{parsedYearTo ?? '…'}{' '}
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

              {(minRuntime !== undefined || maxRuntime !== undefined) && (
                <button
                  type="button"
                  onClick={() => {
                    setMinRuntime(undefined);
                    setMaxRuntime(undefined);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
                >
                  <Clock className="w-3 h-3" />
                  {formatRuntimeChip()} <X className="w-3 h-3" />
                </button>
              )}

              {originCountry.trim() && (
                <button
                  type="button"
                  onClick={() => setOriginCountry('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
                >
                  <Globe className="w-3 h-3" />
                  {formatCountry(originCountry)} <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={resetAllFilters}
              className="min-h-8 px-2 py-1 inline-flex items-center gap-1 rounded-lg text-xs text-zinc-400 hover:text-amber-300 hover:bg-zinc-800/60 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('discover.resetAll')}
            </button>
          </div>
        )}

        {/* Compact Tabbed Filter Drawer */}
        {filtersExpanded && (
          <div className="pt-3 border-t border-zinc-800/80 space-y-3">
            {/* 4 Category Tabs */}
            <div
              role="tablist"
              aria-label="Filter categories"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap"
            >
              {(
                [
                  {
                    id: 'genres',
                    label: t('discover.tab.genres'),
                    count: genresTabCount,
                    icon: Filter,
                  },
                  {
                    id: 'people',
                    label: t('discover.tab.people'),
                    count: peopleTabCount,
                    icon: Users,
                  },
                  {
                    id: 'awards',
                    label: t('discover.tab.awards'),
                    count: awardsTabCount,
                    icon: Award,
                  },
                  {
                    id: 'more',
                    label: t('discover.tab.more'),
                    count: moreTabCount,
                    icon: SlidersHorizontal,
                  },
                ] as const
              ).map(({ id, label, count, icon: Icon }) => {
                const active = activeFilterTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveFilterTab(id)}
                    className={`shrink-0 min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer border ${
                      active
                        ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                        : 'bg-[#0d0f14] text-zinc-400 border-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                    {count > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-bold leading-none">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Genres (Include / Exclude) */}
            {activeFilterTab === 'genres' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex p-0.5 rounded-lg bg-[#0d0f14] border border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setGenreMode('include')}
                      className={`min-h-8 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        genreMode === 'include'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {t('discover.genreModeInclude')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setGenreMode('exclude')}
                      className={`min-h-8 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        genreMode === 'exclude'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {t('discover.genreModeExclude')}
                    </button>
                  </div>

                  {genresTabCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGenres([]);
                        setExcludedGenres([]);
                      }}
                      className="min-h-8 px-2 py-1 rounded-lg text-xs text-amber-400 hover:text-amber-300 hover:bg-zinc-800/60 cursor-pointer"
                    >
                      {t('discover.clearGenres', { count: genresTabCount })}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {availableGenres.map((genre) => {
                    const isIncluded = selectedGenres.includes(genre);
                    const isExcluded = excludedGenres.includes(genre);
                    return (
                      <button
                        key={genre}
                        type="button"
                        aria-pressed={isIncluded || isExcluded}
                        onClick={() => handleGenreClick(genre)}
                        className={`min-h-8 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer border ${
                          isIncluded
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm'
                            : isExcluded
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-sm'
                              : 'bg-[#0d0f14] text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        {isExcluded ? `− ${formatGenre(genre)}` : formatGenre(genre)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab 2: People (Multi-person Profile Picker with Photos + Role) */}
            {activeFilterTab === 'people' && (
              <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="discover-person-input"
                    className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    {t('discover.peopleLabel')}
                  </label>
                  {selectedPeople.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPeople([]);
                        setPersonRole('any');
                      }}
                      className="text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
                    >
                      {t('discover.peopleClearAll', {
                        count: selectedPeople.length,
                      })}
                    </button>
                  )}
                </div>

                {/* Selected People Tags with Photos */}
                {selectedPeople.length > 0 && (
                  <div className="space-y-1.5">
                    <div
                      aria-label="Selected people"
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      {selectedPeople.map((person) => (
                        <span
                          key={person.id}
                          className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-medium text-amber-200"
                        >
                          {person.imageUrl && !brokenAvatarIds.has(person.id) ? (
                            <img
                              src={person.imageUrl}
                              alt=""
                              onError={() =>
                                setBrokenAvatarIds((prev) =>
                                  new Set(prev).add(person.id),
                                )
                              }
                              className="w-5 h-5 rounded-full object-cover shrink-0 border border-amber-500/30"
                            />
                          ) : (
                            <span className="w-5 h-5 rounded-full bg-amber-500/20 flex items-center justify-center shrink-0">
                              <User className="w-3 h-3 text-amber-300" />
                            </span>
                          )}
                          <span>{person.name}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${person.name}`}
                            onClick={() => removeSelectedPerson(person.name)}
                            className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-amber-500/25 text-amber-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                    {selectedPeople.length > 1 && (
                      <p className="text-[11px] text-zinc-500">
                        {t('discover.peopleMultiHint', {
                          count: selectedPeople.length,
                        })}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="discover-person-input"
                      type="text"
                      value={personInput}
                      onChange={(e) => setPersonInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && personInput.trim()) {
                          e.preventDefault();
                          const firstMatch = peopleLookupQuery.data?.people?.[0];
                          if (firstMatch) {
                            addSelectedPerson(firstMatch);
                          } else {
                            addSelectedPerson({
                              id: `custom:${personInput.trim().toLowerCase()}`,
                              name: personInput.trim(),
                              source: 'imdb',
                            });
                          }
                        } else if (e.key === 'Escape') {
                          setPersonInput('');
                          setDebouncedPersonQuery('');
                        }
                      }}
                      placeholder={t('discover.peoplePlaceholder')}
                      className="w-full min-h-10 pl-8 pr-9 py-1.5 bg-[#161922] border border-zinc-800 rounded-lg text-base sm:text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70"
                    />
                    {personInput && (
                      <button
                        type="button"
                        aria-label="Clear person search"
                        onClick={() => {
                          setPersonInput('');
                          setDebouncedPersonQuery('');
                        }}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div
                    role="group"
                    aria-label="Person role"
                    className="grid grid-cols-2 sm:inline-flex gap-1 sm:gap-0 p-1 sm:p-0.5 bg-[#161922] rounded-lg border border-zinc-800 shrink-0"
                  >
                    {PERSON_ROLES.map((role) => {
                      const active = personRole === role.id;
                      return (
                        <button
                          key={role.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setPersonRole(role.id)}
                          className={`min-h-8 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {t(role.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live People Profile Results (with Photos) */}
                {personInput.trim().length >= 2 && (
                  <div
                    aria-label="Person profile suggestions"
                    className="pt-1 space-y-1.5"
                  >
                    {peopleLookupQuery.isFetching &&
                    !(peopleLookupQuery.data?.people?.length) ? (
                      <div className="flex items-center gap-2 text-xs text-zinc-400 py-1.5 px-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                        <span>{t('discover.peopleSearching')}</span>
                      </div>
                    ) : peopleLookupQuery.data?.people &&
                      peopleLookupQuery.data.people.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto overscroll-contain pr-0.5">
                        {peopleLookupQuery.data.people.map((profile) => {
                          const isSelected = selectedPeople.some(
                            (p) =>
                              p.name.trim().toLowerCase() ===
                              profile.name.trim().toLowerCase(),
                          );
                          return (
                            <button
                              key={profile.id}
                              type="button"
                              onClick={() =>
                                isSelected
                                  ? removeSelectedPerson(profile.name)
                                  : addSelectedPerson(profile)
                              }
                              className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-100'
                                  : 'bg-[#161922] border-zinc-800 hover:border-amber-500/40 hover:bg-[#1a1e29] text-zinc-100'
                              }`}
                            >
                              {profile.imageUrl &&
                              !brokenAvatarIds.has(profile.id) ? (
                                <img
                                  src={profile.imageUrl}
                                  alt={profile.name}
                                  onError={() =>
                                    setBrokenAvatarIds((prev) =>
                                      new Set(prev).add(profile.id),
                                    )
                                  }
                                  className="w-9 h-9 rounded-full object-cover shrink-0 border border-zinc-700"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
                                  <User className="w-4 h-4 text-zinc-400" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold truncate">
                                  {profile.name}
                                </div>
                                {profile.knownFor && (
                                  <div className="text-[11px] text-zinc-400 truncate">
                                    {profile.knownFor}
                                  </div>
                                )}
                              </div>
                              <span
                                className={`shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-semibold ${
                                  isSelected
                                    ? 'bg-amber-500/25 text-amber-300'
                                    : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                {isSelected ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Plus className="w-3.5 h-3.5" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : !peopleLookupQuery.isFetching &&
                      debouncedPersonQuery.length >= 2 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#161922] border border-zinc-800/80 text-xs text-zinc-400">
                        <span>
                          {t('discover.peopleNoMatches', {
                            query: personInput.trim(),
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            addSelectedPerson({
                              id: `custom:${personInput.trim().toLowerCase()}`,
                              name: personInput.trim(),
                              source: 'imdb',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 font-medium cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          {t('discover.peopleAddCustom', {
                            query: personInput.trim(),
                          })}
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Awards */}
            {activeFilterTab === 'awards' && (
              <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-amber-400" />
                  {t('discover.awardsLabel')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {AWARD_OPTIONS.map((opt) => {
                    const active = awardFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setAwardFilter((prev) =>
                            prev === opt.id ? undefined : opt.id,
                          )
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer border ${
                          active
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm'
                            : 'bg-[#161922] text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        <span>🏆</span>
                        {t(opt.labelKey)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab 4: More (Compact 2×2 Grid) */}
            {activeFilterTab === 'more' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {/* Release Year */}
                <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block">
                    {t('discover.releaseYear')}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1880}
                      max={2030}
                      aria-label="Year from"
                      placeholder={t('discover.yearFrom')}
                      value={yearFromInput}
                      onChange={(e) => setYearFromInput(e.target.value)}
                      className="w-full min-h-9 px-2.5 py-1.5 bg-[#161922] border border-zinc-800 rounded-lg text-base sm:text-xs text-zinc-100 placeholder:text-zinc-600"
                    />
                    <span className="text-zinc-600 text-xs">–</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1880}
                      max={2030}
                      aria-label="Year to"
                      placeholder={t('discover.yearTo')}
                      value={yearToInput}
                      onChange={(e) => setYearToInput(e.target.value)}
                      className="w-full min-h-9 px-2.5 py-1.5 bg-[#161922] border border-zinc-800 rounded-lg text-base sm:text-xs text-zinc-100 placeholder:text-zinc-600"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {DECADE_PRESETS.map((dec) => {
                      const active =
                        parsedYearFrom === dec.from && parsedYearTo === dec.to;
                      return (
                        <button
                          key={dec.label}
                          type="button"
                          onClick={() => applyDecade(dec.from, dec.to)}
                          className={`min-h-7 px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer border ${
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

                {/* Min IMDb Rating */}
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
                          className={`min-h-8 px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer border ${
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

                {/* Duration Presets */}
                <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-amber-400" />
                    {t('discover.duration')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {DURATION_PRESETS.map((opt) => {
                      const active =
                        minRuntime === opt.min && maxRuntime === opt.max;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => applyDurationPreset(opt.min, opt.max)}
                          className={`min-h-8 px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer border ${
                            active
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-[#161922] text-zinc-400 border-zinc-800 hover:text-zinc-200'
                          }`}
                        >
                          {t(opt.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Origin Country */}
                <div className="p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2">
                  <label
                    htmlFor="discover-country"
                    className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1"
                  >
                    <Globe className="w-3 h-3 text-amber-400" />
                    {t('discover.originCountry')}
                  </label>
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
                    className="w-full min-h-9 px-2.5 py-1.5 bg-[#161922] border border-zinc-800 rounded-lg text-base sm:text-xs text-zinc-100"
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
                onClick={() =>
              setPageState((prev) => ({
                sig: filterSignature,
                page: prev.sig === filterSignature ? prev.page + 1 : 2,
              }))
            }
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
            const tracked = findTrackedEntry(item);
            const queueStatus = tracked.status;
            const isAdding = addingKey === key;
            const isRemoving = removingKey === key;
            const trailerHref =
              item.trailerUrl ??
              `https://www.youtube.com/results?search_query=${encodeURIComponent(
                `${item.title}${item.year ? ` ${item.year}` : ''} official trailer`,
              )}`;

            return (
              <article
                key={key}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('a, button')) return;
                  setDetailItem(item);
                }}
                className="group rounded-2xl bg-[#161922] hover:bg-[#191d28] border border-zinc-800/90 hover:border-amber-500/40 p-3.5 flex flex-col justify-between gap-3 transition-all shadow-sm cursor-pointer"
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

                    {item.awardsSummary?.highlight && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-[10px] font-semibold text-amber-300">
                        🏆 {item.awardsSummary.highlight}
                      </span>
                    )}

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
                <div className="pt-2.5 border-t border-zinc-800/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <a
                      href={trailerHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="min-h-9 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl sm:rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-xs sm:text-[11px] font-semibold whitespace-nowrap transition-colors"
                    >
                      <Play className="w-3 h-3 fill-current shrink-0" />
                      {t('discover.trailer')}
                    </a>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailItem(item);
                      }}
                      className="min-h-9 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl sm:rounded-lg bg-[#0d0f14] hover:bg-zinc-800 text-zinc-300 border border-zinc-800 text-xs sm:text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Info className="w-3 h-3 shrink-0" />
                      {t('common.details')}
                    </button>
                  </div>

                  {queueStatus === 'queued' ? (
                    <div className="flex items-center gap-1.5">
                      <span className="min-h-9 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl sm:rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs sm:text-[11px] font-semibold whitespace-nowrap">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        {t('discover.inQueue')}
                      </span>
                      {onRemove && tracked.id && (
                        <button
                          type="button"
                          disabled={isRemoving}
                          aria-label={t('discover.removeFromQueue')}
                          title={t('discover.removeFromQueue')}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleRemoveFromQueue(item);
                          }}
                          className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 inline-flex items-center justify-center rounded-xl sm:rounded-lg bg-rose-500/10 hover:bg-rose-500/25 active:scale-95 disabled:opacity-60 text-rose-300 border border-rose-500/25 transition-all cursor-pointer"
                        >
                          {isRemoving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  ) : queueStatus === 'completed' ? (
                    <span className="min-h-9 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl sm:rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-xs sm:text-[11px] font-semibold whitespace-nowrap">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      {t('discover.watched')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isAdding}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleAddToQueue(item);
                      }}
                      className="min-h-9 inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl sm:rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-95 disabled:opacity-60 text-zinc-950 font-semibold text-xs sm:text-[11px] whitespace-nowrap transition-all cursor-pointer"
                    >
                      {isAdding ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Plus className="w-3.5 h-3.5 shrink-0" />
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
            onClick={() =>
              setPageState((prev) => ({
                sig: filterSignature,
                page: prev.sig === filterSignature ? prev.page + 1 : 2,
              }))
            }
            className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#161922] hover:bg-zinc-800 active:scale-[0.99] border border-zinc-700 text-xs font-semibold text-zinc-100 disabled:opacity-60 transition-all cursor-pointer"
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
        isRemoving={
          detailItem ? removingKey === itemIdentityKey(detailItem) : false
        }
        onClose={() => setDetailItem(null)}
        onAdd={handleAddToQueue}
        onRemove={onRemove ? handleRemoveFromQueue : undefined}
        onSelectPerson={(name, role) => {
          selectPersonFilter(name, role ?? 'any');
          setDetailItem(null);
        }}
      />
    </section>
  );
}
