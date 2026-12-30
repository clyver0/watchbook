import { useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { isToday, isTomorrow, parseISO } from 'date-fns';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  CalendarDays,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock,
  Film,
  GripVertical,
  ListOrdered,
  Pencil,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import {
  analyzeEpisodeConfirmation,
  buildWatchSchedule,
  DEFAULT_SCHEDULE_PREFS,
  formatEpisodeCode,
  getLocalIsoDate,
  getRemainingUnwatchedEpisodes,
  hasActiveScheduleRoutine,
  isSeriesCaughtUp,
  type EpisodePointer,
  type ScheduledSlot,
  type SchedulePrefs,
  type UpdateWatchItemRequest,
  type WatchItem,
  type WatchSchedulePlan,
  type WeekdayKey,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import {
  formatCalendarDate,
  getWeekdayLabels,
  type ResolvedLanguage,
} from '../lib/i18n';
import {
  dedupeProviders,
  formatEpisodeCode as formatNextEpCode,
  getEpisodeStatusBadge,
} from '../lib/mediaHelpers';
import { MediaPoster } from './MediaPoster';
import { RoutineSettingsModal } from './RoutineSettingsModal';
import {
  WatchConfirmModal,
  type WatchConfirmRequest,
} from './WatchConfirmModal';

interface ScheduleCalendarProps {
  teamId: string;
  activeItems: WatchItem[];
  savedPrefs?: SchedulePrefs;
  plan?: WatchSchedulePlan;
  isBusy?: boolean;
  hideEmptyQueueCard?: boolean;
  hideHeaderRoutineButton?: boolean;
  hideUnscheduledListOnDesktop?: boolean;
  hoveredItemId?: string | null;
  onHoverItem?: (itemId: string | null) => void;
  onOpenRoutine?: () => void;
  onRequestWatchConfirm?: (request: WatchConfirmRequest) => void;
  onSavePrefs: (prefs: SchedulePrefs) => Promise<void>;
  onMove?: (itemId: string, toPosition: number) => void;
  onComplete?: (item: WatchItem) => void;
  onQuickUpdateProgress?: (
    item: WatchItem,
    patch: UpdateWatchItemRequest,
  ) => void;
  onOpenDetail?: (item: WatchItem) => void;
  onEditItem: (item: WatchItem) => void;
  onDelete?: (item: WatchItem) => void;
}

type DeleteTarget =
  | {
      kind: 'series-episode';
      item: WatchItem;
      episodePointer: EpisodePointer;
      episodeCode: string;
      isoDate: string;
      confirmingSeries: boolean;
    }
  | {
      kind: 'series-full';
      item: WatchItem;
    }
  | {
      kind: 'movie';
      item: WatchItem;
    };

const WEEKDAY_ORDER: WeekdayKey[] = ['1', '2', '3', '4', '5', '6', '0'];

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function formatDayHeading(
  iso: string,
  lang: ResolvedLanguage,
): { primary: string; badgeType?: 'today' | 'tomorrow' } {
  try {
    const parsed = parseISO(iso);
    const base = formatCalendarDate(parsed, lang, false);
    if (isToday(parsed)) return { primary: base, badgeType: 'today' };
    if (isTomorrow(parsed)) return { primary: base, badgeType: 'tomorrow' };
    return { primary: base };
  } catch {
    return { primary: iso };
  }
}

function clonePrefs(source: SchedulePrefs): SchedulePrefs {
  const skippedCopy: Record<string, string[]> = {};
  if (source.skippedEpisodes) {
    for (const [k, list] of Object.entries(source.skippedEpisodes)) {
      if (list.length > 0) skippedCopy[k] = [...list];
    }
  }
  return {
    ...source,
    weeklyHours: { ...source.weeklyHours },
    dateOverrides: source.dateOverrides ? { ...source.dateOverrides } : {},
    skippedEpisodes:
      Object.keys(skippedCopy).length > 0 ? skippedCopy : undefined,
  };
}

function prunePastOverrides(
  overrides: Record<string, number> | undefined,
  todayIso: string,
): Record<string, number> | undefined {
  if (!overrides) return undefined;
  const cleaned: Record<string, number> = {};
  for (const [dateIso, hours] of Object.entries(overrides)) {
    if (dateIso >= todayIso && Number.isFinite(hours)) {
      cleaned[dateIso] = hours;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

interface SortableScheduleSlotProps {
  slot: ScheduledSlot;
  dayIso: string;
  queueIndex: number;
  totalItems: number;
  isBusy: boolean;
  isHighlighted: boolean;
  onHoverItem?: (itemId: string | null) => void;
  onMove?: (itemId: string, toPosition: number) => void;
  onCompleteSlot: (slot: ScheduledSlot) => void;
  onOpenDetail: (item: WatchItem) => void;
  onEditItem: (item: WatchItem) => void;
  onRequestDelete?: (
    item: WatchItem,
    ep?: EpisodePointer,
    isoDate?: string,
  ) => void;
}

function SortableScheduleSlot({
  slot,
  dayIso,
  queueIndex,
  totalItems,
  isBusy,
  isHighlighted,
  onHoverItem,
  onMove,
  onCompleteSlot,
  onOpenDetail,
  onEditItem,
  onRequestDelete,
}: SortableScheduleSlotProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: slot.slotKey });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: [
      transition,
      'background-color 140ms ease-out',
      'border-color 140ms ease-out',
      'box-shadow 140ms ease-out',
      'opacity 140ms ease-out',
    ]
      .filter(Boolean)
      .join(', '),
  };

  const { t } = useI18n();
  const providers = dedupeProviders(slot.item.mediaInfo?.watchProviders);
  const epCode = slot.episodePointer
    ? formatEpisodeCode(slot.episodePointer.season, slot.episodePointer.episode)
    : null;

  const epAnalysis =
    slot.mediaType === 'series' && slot.episodePointer
      ? analyzeEpisodeConfirmation(
          slot.item.seriesProgress,
          slot.episodePointer,
          slot.item.mediaInfo?.nextEpisode,
        )
      : null;

  const hasPendingEarlier = Boolean(
    epAnalysis &&
      !epAnalysis.isAlreadyWatched &&
      (epAnalysis.pendingBefore.length > 0 || epAnalysis.hasUnknownSeasonGap),
  );

  const completeAriaLabel =
    epCode && hasPendingEarlier
      ? t('watchConfirm.pendingBadgeTitle', {
          code: epCode,
          title: slot.item.title,
        })
      : epCode
        ? `${t('calendar.markEpWatched', { code: epCode })} (${slot.item.title})`
        : `${t('calendar.markMovieCompleted')} (${slot.item.title})`;

  return (
    <li
      ref={setNodeRef}
      style={style}
      onMouseEnter={() => onHoverItem?.(slot.item.id)}
      onMouseLeave={() => onHoverItem?.(null)}
      className={`group rounded-xl br-recessed br-recessed-hover p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 ${
        isDragging
          ? 'opacity-85 border-br-cyan/60 shadow-xl z-20'
          : isHighlighted
            ? 'br-card-active'
            : ''
      }`}
    >
      {/* Main Row: Drag Handle + Clickable Poster & Title + Metadata */}
      <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
        {onMove && (
          <button
            type="button"
            aria-label={`Drag to reorder ${slot.item.title}`}
            style={{ touchAction: 'none' }}
            className="order-3 sm:order-1 self-start sm:self-center shrink-0 w-8 h-8 sm:w-auto sm:h-auto sm:p-1 flex items-center justify-center rounded-lg text-br-ink-3 hover:text-br-cyan-text hover:bg-br-overlay cursor-grab active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}

        {/* Clickable Poster + Queue Rank */}
        <button
          type="button"
          onClick={() => onOpenDetail(slot.item)}
          aria-label={t('calendar.openDetailsHint', { title: slot.item.title })}
          className="order-1 sm:order-2 relative shrink-0 rounded-lg br-focus group cursor-pointer"
        >
          {queueIndex >= 0 && (
            <span
              className={`absolute -top-1.5 -left-1.5 z-10 w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold ring-2 ring-br-void ${
                queueIndex === 0
                  ? 'bg-br-red text-white'
                  : 'bg-br-overlay text-br-ink'
              }`}
            >
              {queueIndex + 1}
            </span>
          )}
          <MediaPoster
            src={slot.item.posterUrl}
            title={slot.item.title}
            mediaType={slot.mediaType}
            year={slot.item.year}
            size="sm"
            className="shrink-0 w-10 h-14 rounded-lg group-hover:brightness-110 transition-[filter]"
          />
        </button>

        {/* Title (clickable), Episode, Providers & Notes */}
        <div className="order-2 sm:order-3 flex-1 min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenDetail(slot.item)}
              className="text-left text-sm font-semibold text-br-ink hover:text-br-cyan-text leading-snug line-clamp-2 sm:line-clamp-1 transition-colors cursor-pointer"
            >
              {slot.item.title}
            </button>
            {slot.item.year && (
              <span className="text-[11px] text-br-ink-3 shrink-0">
                ({slot.item.year})
              </span>
            )}
            {epCode && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line text-[10px] font-semibold">
                {epCode}
              </span>
            )}
            {slot.isNewReleaseDate && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-br-red-soft text-br-red-text border border-br-red-line text-[10px] font-semibold">
                <Sparkles className="w-2.5 h-2.5" /> {t('calendar.newEp')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-br-ink-2">
            <span className="inline-flex items-center gap-1">
              {slot.mediaType === 'series' ? (
                <Tv className="w-3 h-3 text-br-cyan-text" />
              ) : (
                <Film className="w-3 h-3 text-br-red-text" />
              )}
              {slot.mediaType === 'series'
                ? t('common.series')
                : t('common.movie')}
            </span>
            <span>·</span>
            <span>~{formatMinutes(slot.estimatedMinutes)}</span>

            {providers.length > 0 && (
              <>
                <span className="hidden sm:inline">·</span>
                <span className="inline-flex flex-wrap items-center gap-1">
                  {providers.slice(0, 2).map((p) => (
                    <span
                      key={`${p.shortName}-${p.monetizationType}`}
                      className="px-1.5 py-0.5 rounded bg-br-success-soft border border-br-success-line text-[10px] font-medium text-br-success-text"
                    >
                      {p.providerName}
                    </span>
                  ))}
                  {providers.length > 2 && (
                    <span className="text-[10px] text-br-success-text/80">
                      +{providers.length - 2}
                    </span>
                  )}
                </span>
              </>
            )}
          </div>

          {slot.item.notes && (
            <p className="text-xs text-br-ink-3 line-clamp-1">
              {slot.item.notes}
            </p>
          )}
        </div>
      </div>

      {/* Action Toolbar: Reorder + Complete + Edit + Safe Delete */}
      <div className="shrink-0 flex items-center justify-between sm:justify-end gap-1.5 sm:gap-1 pt-2 border-t border-br-line-subtle sm:border-0 sm:pt-0">
        {onMove && queueIndex >= 0 && (
          <div className="flex items-center gap-1">
            {queueIndex > 0 && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  aria-label={`Move ${slot.item.title} to top`}
                  title="Move to Top"
                  onClick={() => onMove(slot.item.id, 0)}
                  className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-br-surface sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-cyan-text hover:bg-br-overlay active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
                >
                  <ArrowUpToLine className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  aria-label={`Move ${slot.item.title} up`}
                  title="Move Up"
                  onClick={() => onMove(slot.item.id, queueIndex - 1)}
                  className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-br-surface sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {queueIndex < totalItems - 1 && (
              <button
                type="button"
                disabled={isBusy}
                aria-label={`Move ${slot.item.title} down`}
                title="Move Down"
                onClick={() => onMove(slot.item.id, queueIndex + 1)}
                className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-br-surface sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={isBusy}
            aria-label={completeAriaLabel}
            title={completeAriaLabel}
            onClick={() => onCompleteSlot(slot)}
            className={`w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg active:scale-95 disabled:opacity-40 transition-all cursor-pointer ${
              hasPendingEarlier
                ? 'bg-br-gold-soft border border-dashed border-br-gold-line text-br-gold-text hover:bg-br-gold-soft-hover'
                : 'bg-br-success-soft sm:bg-transparent border border-br-success-line sm:border-0 text-br-success-text sm:text-br-ink-2 hover:text-br-success-text hover:bg-br-success-soft-hover sm:hover:bg-br-overlay'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label={`Edit ${slot.item.title}`}
            title={t('common.edit')}
            onClick={() => onEditItem(slot.item)}
            className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-br-surface sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay active:scale-95 transition-all cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>

          {onRequestDelete && (
            <button
              type="button"
              disabled={isBusy}
              aria-label={`Delete ${slot.item.title}`}
              title={t('common.delete')}
              onClick={() =>
                onRequestDelete(slot.item, slot.episodePointer, dayIso)
              }
              className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-br-surface sm:bg-transparent border border-br-line sm:border-0 text-br-ink-3 hover:text-br-danger-text hover:bg-br-danger-soft active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

export function ScheduleCalendar({
  activeItems,
  savedPrefs,
  plan: externalPlan,
  isBusy = false,
  hideEmptyQueueCard = false,
  hideHeaderRoutineButton = false,
  hideUnscheduledListOnDesktop = false,
  hoveredItemId = null,
  onHoverItem,
  onOpenRoutine,
  onRequestWatchConfirm,
  onSavePrefs,
  onMove,
  onComplete,
  onQuickUpdateProgress,
  onOpenDetail,
  onEditItem,
  onDelete,
}: ScheduleCalendarProps) {
  const { t, language } = useI18n();
  const weekdayMap = getWeekdayLabels(language);
  const weekdays = WEEKDAY_ORDER.map((key) => ({
    key,
    ...weekdayMap[key],
  }));

  const [prefs, setPrefs] = useState<SchedulePrefs>(() =>
    clonePrefs(savedPrefs ?? DEFAULT_SCHEDULE_PREFS),
  );
  const [isRoutineOpen, setIsRoutineOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [localWatchConfirm, setLocalWatchConfirm] =
    useState<WatchConfirmRequest | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const todayIso = getLocalIsoDate();

  useEffect(() => {
    if (savedPrefs) {
      setPrefs(clonePrefs(savedPrefs));
    }
  }, [savedPrefs]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, saving]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const sortedActiveItems = useMemo(
    () =>
      [...activeItems]
        .filter((i) => i.status !== 'completed')
        .sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999)),
    [activeItems],
  );

  const queueIndexById = useMemo(() => {
    const map = new Map<string, number>();
    sortedActiveItems.forEach((item, idx) => map.set(item.id, idx));
    return map;
  }, [sortedActiveItems]);

  const computedPlan = useMemo(
    () =>
      externalPlan ??
      buildWatchSchedule({
        activeItems: sortedActiveItems,
        prefs,
        startDate: todayIso,
        horizonDays: 42,
      }),
    [externalPlan, sortedActiveItems, prefs, todayIso],
  );

  const plan = externalPlan ?? computedPlan;

  const allSlots = useMemo(
    () => plan.days.flatMap((d) => d.slots),
    [plan.days],
  );

  const slotByKey = useMemo(() => {
    const map = new Map<string, ScheduledSlot>();
    for (const slot of allSlots) {
      map.set(slot.slotKey, slot);
    }
    return map;
  }, [allSlots]);

  const unscheduledItems = useMemo(() => {
    const scheduledIds = new Set(allSlots.map((s) => s.item.id));
    return sortedActiveItems.filter((item) => !scheduledIds.has(item.id));
  }, [allSlots, sortedActiveItems]);

  const activeWatchDays = weekdays.filter((d) => prefs.weeklyHours[d.key] > 0);
  const totalWeeklyHours = weekdays.reduce(
    (sum, d) => sum + prefs.weeklyHours[d.key],
    0,
  );
  const activeUpcomingOverridesCount = useMemo(() => {
    if (!prefs.dateOverrides) return 0;
    return Object.keys(prefs.dateOverrides).filter((d) => d >= todayIso).length;
  }, [prefs.dateOverrides, todayIso]);

  const routineSummaryText =
    activeWatchDays.length > 0
      ? `${activeWatchDays.map((d) => `${d.short} (${prefs.weeklyHours[d.key]}h)`).join(', ')} · ${t('calendar.hoursPerWeek', { hours: totalWeeklyHours })}`
      : t('calendar.selectDayHint');

  const requestWatchConfirm = (req: WatchConfirmRequest) => {
    if (onRequestWatchConfirm) {
      onRequestWatchConfirm(req);
    } else {
      setLocalWatchConfirm(req);
    }
  };

  const openRoutine = () => {
    if (onOpenRoutine) {
      onOpenRoutine();
    } else {
      setIsRoutineOpen(true);
    }
  };

  const persistPrefs = async (next: SchedulePrefs, closeModal = false) => {
    const sanitized: SchedulePrefs = {
      ...next,
      weeklyHours: { ...next.weeklyHours },
      dateOverrides: prunePastOverrides(next.dateOverrides, todayIso),
      skippedEpisodes:
        next.skippedEpisodes && Object.keys(next.skippedEpisodes).length > 0
          ? next.skippedEpisodes
          : undefined,
    };
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSavePrefs(sanitized);
      setPrefs(clonePrefs(sanitized));
      if (closeModal) {
        setIsRoutineOpen(false);
      }
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickSkipDay = async (dateIso: string) => {
    const next = clonePrefs(prefs);
    next.dateOverrides = {
      ...(next.dateOverrides ?? {}),
      [dateIso]: 0,
    };
    await persistPrefs(next, false);
  };

  const handleQuickRemoveOverride = async (dateIso: string) => {
    const next = clonePrefs(prefs);
    if (next.dateOverrides) {
      delete next.dateOverrides[dateIso];
    }
    await persistPrefs(next, false);
  };

  const handleRequestDelete = (
    item: WatchItem,
    ep?: EpisodePointer,
    isoDate?: string,
  ) => {
    if (item.mediaType === 'series' && ep && isoDate) {
      setDeleteTarget({
        kind: 'series-episode',
        item,
        episodePointer: ep,
        episodeCode: formatEpisodeCode(ep.season, ep.episode),
        isoDate,
        confirmingSeries: false,
      });
    } else if (item.mediaType === 'series') {
      setDeleteTarget({
        kind: 'series-full',
        item,
      });
    } else {
      setDeleteTarget({
        kind: 'movie',
        item,
      });
    }
  };

  const handleDeleteWatchedConfirm = (
    item: WatchItem,
    episodePointer: EpisodePointer,
  ) => {
    setDeleteTarget(null);
    const analysis = analyzeEpisodeConfirmation(
      item.seriesProgress,
      episodePointer,
      item.mediaInfo?.nextEpisode,
    );
    if (analysis.isAlreadyWatched) return;

    const hasPendingGap =
      analysis.pendingBefore.length > 0 || analysis.hasUnknownSeasonGap;

    if (!hasPendingGap) {
      onQuickUpdateProgress?.(item, {
        status: 'watching',
        seriesProgress: analysis.nextProgress,
      });
      return;
    }

    requestWatchConfirm({
      kind: 'skip_warning',
      item,
      target: episodePointer,
      analysis,
      source: 'schedule',
      onConfirmAll: () => {
        onQuickUpdateProgress?.(item, {
          status: 'watching',
          seriesProgress: analysis.nextProgress,
        });
      },
      onConfirmNextOnly: analysis.nextOnlyProgress
        ? () => {
            onQuickUpdateProgress?.(item, {
              status: 'watching',
              seriesProgress: analysis.nextOnlyProgress!,
            });
          }
        : undefined,
    });
  };

  const handleDeleteSkipDay = async (isoDate: string) => {
    setDeleteTarget(null);
    await handleQuickSkipDay(isoDate);
  };

  const handleConfirmDeleteItem = (item: WatchItem) => {
    setDeleteTarget(null);
    onDelete?.(item);
  };

  const handleOpenDetail = (item: WatchItem) => {
    if (onOpenDetail) {
      onOpenDetail(item);
    } else {
      onEditItem(item);
    }
  };

  const handleCompleteSlot = (slot: ScheduledSlot) => {
    if (slot.mediaType === 'series' && slot.episodePointer) {
      const analysis = analyzeEpisodeConfirmation(
        slot.item.seriesProgress,
        slot.episodePointer,
        slot.item.mediaInfo?.nextEpisode,
      );
      if (analysis.isAlreadyWatched) return;

      const hasPendingGap =
        analysis.pendingBefore.length > 0 || analysis.hasUnknownSeasonGap;

      if (!hasPendingGap) {
        requestWatchConfirm({
          kind: 'next_episode',
          item: slot.item,
          target: slot.episodePointer,
          nextProgress: analysis.nextProgress,
          onConfirmWatched: () => {
            onQuickUpdateProgress?.(slot.item, {
              status: 'watching',
              seriesProgress: analysis.nextProgress,
            });
          },
        });
        return;
      }

      requestWatchConfirm({
        kind: 'skip_warning',
        item: slot.item,
        target: slot.episodePointer,
        analysis,
        source: 'schedule',
        onConfirmAll: () => {
          onQuickUpdateProgress?.(slot.item, {
            status: 'watching',
            seriesProgress: analysis.nextProgress,
          });
        },
        onConfirmNextOnly: analysis.nextOnlyProgress
          ? () => {
              onQuickUpdateProgress?.(slot.item, {
                status: 'watching',
                seriesProgress: analysis.nextOnlyProgress!,
              });
            }
          : undefined,
      });
      return;
    }

    requestWatchConfirm({
      kind: 'complete_movie',
      item: slot.item,
      onConfirmComplete: () => {
        onComplete?.(slot.item);
      },
    });
  };

  const handleCompleteUnscheduled = (item: WatchItem) => {
    if (item.mediaType === 'series') {
      const remaining = getRemainingUnwatchedEpisodes(
        item.seriesProgress,
        item.mediaInfo?.nextEpisode,
      );
      requestWatchConfirm({
        kind: 'finish_series',
        item,
        remaining,
        onConfirmFinish: () => onComplete?.(item),
      });
      return;
    }

    requestWatchConfirm({
      kind: 'complete_movie',
      item,
      onConfirmComplete: () => onComplete?.(item),
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    if (!onMove) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeSlot = slotByKey.get(String(active.id));
    const overSlot = slotByKey.get(String(over.id));
    if (!activeSlot || !overSlot) return;
    if (activeSlot.item.id === overSlot.item.id) return;

    const targetIndex = queueIndexById.get(overSlot.item.id);
    if (targetIndex !== undefined) {
      onMove(activeSlot.item.id, targetIndex);
    }
  };

  if (
    hideEmptyQueueCard &&
    hideHeaderRoutineButton &&
    sortedActiveItems.length === 0
  ) {
    return null;
  }

  return (
    <section aria-label={t('calendar.title')} className="space-y-4">
      {/* Minimalist Top Bar: Upcoming Summary + Optional Routine Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-br-ink">
            <CalendarDays className="w-4 h-4 text-br-cyan-text shrink-0" />
            <span>
              {plan.days.length > 0 && sortedActiveItems.length > 0
                ? t('calendar.upcomingSummary', {
                    count: plan.totalScheduledSlots,
                    duration: formatMinutes(plan.totalScheduledMinutes),
                  })
                : t('calendar.title')}
            </span>
          </div>

          {plan.unscheduledCount > 0 && (
            <span className="text-[11px] text-br-gold-text">
              {t('calendar.beyondWindow', { count: plan.unscheduledCount })}
            </span>
          )}

          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-[11px] text-br-success-text font-medium">
              <Check className="w-3 h-3" />
              {t('calendar.syncedPartner')}
            </span>
          )}
        </div>

        {!hideHeaderRoutineButton && (
          <button
            type="button"
            aria-label={t('calendar.editRoutine')}
            title={routineSummaryText}
            onClick={openRoutine}
            className="shrink-0 min-h-8 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl br-btn-secondary text-xs font-medium text-br-ink-2 hover:text-br-ink hover:border-br-cyan-line cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-br-cyan-text" />
            <span>{t('calendar.routineBtn')}</span>
            {activeUpcomingOverridesCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-md bg-br-success-soft text-br-success-text border border-br-success-line text-[10px] font-semibold">
                +{activeUpcomingOverridesCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Main Content: Full Agenda Directly */}
      {sortedActiveItems.length === 0 ? (
        !hideEmptyQueueCard && (
          <div className="rounded-2xl br-panel p-8 text-center space-y-2">
            <p className="text-sm font-medium text-br-ink">
              {t('calendar.emptyQueueTitle')}
            </p>
            <p className="text-xs text-br-ink-2">
              {t('calendar.emptyQueueDesc')}
            </p>
          </div>
        )
      ) : plan.days.length === 0 ? (
        <div className="rounded-2xl br-panel p-8 text-center space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-br-ink">
              {t('calendar.noDaysTitle')}
            </p>
            <p className="text-xs text-br-ink-2">
              {t('calendar.noDaysDesc')}
            </p>
          </div>
          <button
            type="button"
            onClick={openRoutine}
            className="min-h-9 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl br-btn-cyan font-semibold text-xs cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {t('calendar.configureRoutineCta')}
          </button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={allSlots.map((s) => s.slotKey)}
            strategy={verticalListSortingStrategy}
          >
            <ol className="space-y-3">
              {plan.days.map((day) => {
                const heading = formatDayHeading(day.date, language);
                const badgeLabel =
                  heading.badgeType === 'today'
                    ? t('common.today')
                    : heading.badgeType === 'tomorrow'
                      ? t('common.tomorrow')
                      : undefined;
                const baseWeeklyHours =
                  prefs.weeklyHours[String(day.weekday) as WeekdayKey] ?? 0;
                const isExtraDay = day.isOverride && baseWeeklyHours === 0;
                const isCustomHoursDay = day.isOverride && baseWeeklyHours > 0;
                const fillPct =
                  day.capacityMinutes > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (day.usedMinutes / day.capacityMinutes) * 100,
                        ),
                      )
                    : 100;

                return (
                  <li
                    key={day.date}
                    className={`rounded-2xl p-4 space-y-3 ${
                      heading.badgeType === 'today'
                        ? 'br-card-today'
                        : isExtraDay
                          ? 'br-panel border-br-success-line'
                          : 'br-panel'
                    }`}
                  >
                    {/* Day Header + Time Capacity Bar */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-br-ink">
                            {heading.primary}
                          </h3>
                          {badgeLabel && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                                heading.badgeType === 'today'
                                  ? 'bg-br-red text-white shadow-[0_2px_10px_-2px_rgba(204,30,44,0.6)]'
                                  : 'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line'
                              }`}
                            >
                              {badgeLabel}
                            </span>
                          )}
                          {isExtraDay && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-br-success-soft text-br-success-text border border-br-success-line">
                              {t('calendar.extraDayBadge')}
                            </span>
                          )}
                          {isCustomHoursDay && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line">
                              {t('calendar.customHoursBadge')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1.5 text-xs">
                            <Clock className="w-3.5 h-3.5 text-br-ink-3" />
                            <span
                              className={
                                day.overBudget
                                  ? 'text-br-danger-text font-medium'
                                  : 'text-br-ink font-medium'
                              }
                            >
                              {formatMinutes(day.usedMinutes)}
                            </span>
                            {day.capacityMinutes > 0 && (
                              <>
                                <span className="text-br-ink-3">
                                  / {formatMinutes(day.capacityMinutes)}
                                </span>
                                {!day.overBudget && day.remainingMinutes > 0 && (
                                  <span className="text-[11px] text-br-ink-3">
                                    {t('calendar.freeSuffix', {
                                      duration: formatMinutes(
                                        day.remainingMinutes,
                                      ),
                                    })}
                                  </span>
                                )}
                              </>
                            )}
                          </div>

                          {day.isOverride ? (
                            <button
                              type="button"
                              disabled={saving}
                              aria-label={`${t('calendar.removeExtraDay')} (${day.date})`}
                              title={t('calendar.removeExtraDay')}
                              onClick={() =>
                                void handleQuickRemoveOverride(day.date)
                              }
                              className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-br-ink-3 hover:text-br-danger-text hover:bg-br-danger-soft disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={saving}
                              aria-label={`${t('calendar.skipThisDay')} (${day.date})`}
                              title={t('calendar.skipThisDay')}
                              onClick={() => void handleQuickSkipDay(day.date)}
                              className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-br-ink-3 hover:text-br-ink hover:bg-br-overlay disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              <CalendarOff className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="h-1 w-full rounded-full bg-br-void overflow-hidden">
                        <div
                          style={{ width: `${fillPct}%` }}
                          className={`h-full rounded-full transition-all ${
                            day.overBudget
                              ? 'bg-br-danger'
                              : fillPct >= 85
                                ? 'bg-br-gold'
                                : 'bg-br-success'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Slots with Full Queue-level Controls */}
                    {day.slots.length === 0 ? (
                      <p className="text-xs text-br-ink-3 italic">
                        {t('calendar.openWindow')}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {day.slots.map((slot) => (
                          <SortableScheduleSlot
                            key={slot.slotKey}
                            slot={slot}
                            dayIso={day.date}
                            queueIndex={queueIndexById.get(slot.item.id) ?? -1}
                            totalItems={sortedActiveItems.length}
                            isBusy={isBusy}
                            isHighlighted={hoveredItemId === slot.item.id}
                            onHoverItem={onHoverItem}
                            onMove={onMove}
                            onCompleteSlot={handleCompleteSlot}
                            onOpenDetail={handleOpenDetail}
                            onEditItem={onEditItem}
                            onRequestDelete={
                              onDelete ? handleRequestDelete : undefined
                            }
                          />
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      {/* Unscheduled / Caught-Up Items (hidden on lg+ when desktop right-hand Queue sidebar is shown) */}
      {unscheduledItems.length > 0 && (
        <div
          className={`pt-2 space-y-2.5 ${hideUnscheduledListOnDesktop ? 'lg:hidden' : ''}`}
        >
          <div className="px-0.5 space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-br-ink-2">
              <ListOrdered className="w-3.5 h-3.5 text-br-cyan-text shrink-0" />
              <span>
                {t('calendar.waitingTitle', { count: unscheduledItems.length })}
              </span>
            </div>
            <p className="text-[11px] text-br-ink-3">
              {t('calendar.waitingDesc')}
            </p>
          </div>

          <ul className="space-y-2">
            {unscheduledItems.map((item) => {
              const queueIndex = queueIndexById.get(item.id) ?? -1;
              const nextEp = item.mediaInfo?.nextEpisode;
              const epBadge = getEpisodeStatusBadge(
                nextEp?.releaseStatus,
                language,
              );
              const epCode = formatNextEpCode(nextEp);
              const providers = dedupeProviders(item.mediaInfo?.watchProviders);

              return (
                <li
                  key={item.id}
                  onMouseEnter={() => onHoverItem?.(item.id)}
                  onMouseLeave={() => onHoverItem?.(null)}
                  className={`group rounded-xl br-card !transition-[border-color,box-shadow,opacity] !duration-150 !ease-out p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 ${
                    hoveredItemId === item.id ? 'br-card-active' : ''
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(item)}
                      aria-label={t('calendar.openDetailsHint', {
                        title: item.title,
                      })}
                      className="relative shrink-0 rounded-lg br-focus cursor-pointer"
                    >
                      {queueIndex >= 0 && (
                        <span className="absolute -top-1.5 -left-1.5 z-10 w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold bg-br-overlay text-br-ink ring-2 ring-br-surface">
                          {queueIndex + 1}
                        </span>
                      )}
                      <MediaPoster
                        src={item.posterUrl}
                        title={item.title}
                        mediaType={item.mediaType}
                        year={item.year}
                        size="sm"
                        className="shrink-0 w-10 h-14 rounded-lg"
                      />
                    </button>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenDetail(item)}
                          className="text-left text-sm font-semibold text-br-ink hover:text-br-cyan-text leading-snug line-clamp-2 sm:line-clamp-1 transition-colors cursor-pointer"
                        >
                          {item.title}
                        </button>
                        {item.year && (
                          <span className="text-[11px] text-br-ink-3">
                            ({item.year})
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-br-ink-2">
                        <span>
                          {item.mediaType === 'series'
                            ? t('common.series')
                            : t('common.movie')}
                        </span>
                        {item.mediaType === 'series' && item.seriesProgress && (
                          <span>
                            ·{' '}
                            {item.seriesProgress.currentEpisode === 0
                              ? t('upnext.notStarted')
                              : formatEpisodeCode(
                                  item.seriesProgress.currentSeason,
                                  item.seriesProgress.currentEpisode,
                                )}
                            {isSeriesCaughtUp(item.seriesProgress, nextEp)
                              ? ` ${t('queue.caughtUpShort')}`
                              : ''}
                          </span>
                        )}
                        {item.mediaType === 'series' && nextEp && (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium ${epBadge.className}`}
                          >
                            {epBadge.label}
                            {epCode ? ` ${epCode}` : ''}
                          </span>
                        )}
                        {providers.slice(0, 2).map((p) => (
                          <span
                            key={`${p.shortName}-${p.monetizationType}`}
                            className="px-1.5 py-0.5 rounded bg-br-success-soft border border-br-success-line text-[10px] font-medium text-br-success-text"
                          >
                            {p.providerName}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center justify-between sm:justify-end gap-1.5 sm:gap-1 pt-2 border-t border-br-line-subtle sm:border-0 sm:pt-0">
                    {onMove && queueIndex >= 0 && (
                      <div className="flex items-center gap-1">
                        {queueIndex > 0 && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-label={`Move ${item.title} to top`}
                              onClick={() => onMove(item.id, 0)}
                              className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-cyan-text hover:bg-br-overlay disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowUpToLine className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-label={`Move ${item.title} up`}
                              onClick={() => onMove(item.id, queueIndex - 1)}
                              className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {queueIndex < sortedActiveItems.length - 1 && (
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Move ${item.title} down`}
                            onClick={() => onMove(item.id, queueIndex + 1)}
                            className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1">
                      {onComplete && (
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={`Mark ${item.title} completed`}
                          onClick={() => handleCompleteUnscheduled(item)}
                          className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-success-text hover:bg-br-overlay disabled:opacity-40 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Edit ${item.title}`}
                        onClick={() => onEditItem(item)}
                        className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {onDelete && (
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={`Delete ${item.title}`}
                          onClick={() => handleRequestDelete(item)}
                          className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-br-ink-3 hover:text-br-danger-text hover:bg-br-danger-soft disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Safe Non-Skipping Delete Modal (Watched vs Skip Day vs Delete Series + Confirmation) */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            deleteTarget.kind === 'series-episode' &&
            !deleteTarget.confirmingSeries
              ? t('watchConfirm.removeEpWarningTitle')
              : deleteTarget.kind === 'movie'
                ? t('calendar.confirmDeleteMovieTitle', {
                    title: deleteTarget.item.title,
                  })
                : t('calendar.confirmDeleteSeriesTitle')
          }
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setDeleteTarget(null);
          }}
          className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl p-5 space-y-4">
            {deleteTarget.kind === 'series-episode' &&
            !deleteTarget.confirmingSeries ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-br-gold-soft border border-br-gold-line text-br-gold-text flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-semibold text-br-ink">
                      {t('watchConfirm.removeEpWarningTitle')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={t('common.close')}
                    onClick={() => setDeleteTarget(null)}
                    className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div
                  role="alert"
                  className="rounded-xl bg-br-gold-soft border border-br-gold-line px-3.5 py-2.5 text-xs text-br-gold-text leading-relaxed"
                >
                  {t('watchConfirm.removeEpWarning', {
                    code: deleteTarget.episodeCode,
                    title: deleteTarget.item.title,
                  })}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={saving || isBusy}
                    onClick={() =>
                      handleDeleteWatchedConfirm(
                        deleteTarget.item,
                        deleteTarget.episodePointer,
                      )
                    }
                    className="w-full text-left p-3.5 rounded-xl bg-br-success-soft hover:bg-br-success-soft-hover border border-br-success-line transition-colors space-y-0.5 cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-br-success-text">
                      {t('watchConfirm.removeEpWatchedBtn', {
                        code: deleteTarget.episodeCode,
                      })}
                    </div>
                    <div className="text-xs text-br-ink-2">
                      {t('watchConfirm.removeEpWatchedHint')}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDeleteSkipDay(deleteTarget.isoDate)}
                    className="w-full text-left p-3.5 rounded-xl br-recessed hover:bg-br-overlay/70 hover:border-br-cyan-line transition-colors space-y-0.5 cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-br-ink">
                      {t('watchConfirm.removeEpSkipDayBtn')}
                    </div>
                    <div className="text-xs text-br-ink-2">
                      {t('watchConfirm.removeEpSkipDayHint', {
                        code: deleteTarget.episodeCode,
                      })}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      setDeleteTarget({
                        ...deleteTarget,
                        confirmingSeries: true,
                      })
                    }
                    className="w-full text-left p-3.5 rounded-xl bg-br-danger-soft hover:bg-br-danger-soft-hover border border-br-danger-line transition-colors space-y-0.5 cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-br-danger-text">
                      {t('calendar.deleteEntireSeries')}
                    </div>
                    <div className="text-xs text-br-danger-text/80">
                      {t('calendar.deleteEntireSeriesHint', {
                        title: deleteTarget.item.title,
                      })}
                    </div>
                  </button>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="min-h-9 px-4 py-2 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            ) : deleteTarget.kind === 'movie' ? (
              <>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-br-ink">
                    {t('calendar.confirmDeleteMovieTitle', {
                      title: deleteTarget.item.title,
                    })}
                  </h3>
                  <p className="text-xs text-br-ink-2 leading-relaxed">
                    {t('calendar.confirmDeleteMovieDesc', {
                      title: deleteTarget.item.title,
                    })}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="min-h-9 px-4 py-2 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleConfirmDeleteItem(deleteTarget.item)}
                    className="min-h-9 px-4 py-2 rounded-xl br-btn-danger font-semibold text-xs cursor-pointer"
                  >
                    {t('calendar.confirmDeleteBtn')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-br-danger-soft border border-br-danger-line text-br-danger-text flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-br-ink">
                      {t('calendar.confirmDeleteSeriesTitle')}
                    </h3>
                    <p className="text-xs text-br-ink-2 leading-relaxed">
                      {t('calendar.confirmDeleteSeriesDesc', {
                        title: deleteTarget.item.title,
                      })}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="min-h-9 px-4 py-2 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleConfirmDeleteItem(deleteTarget.item)}
                    className="min-h-9 px-4 py-2 rounded-xl br-btn-danger font-semibold text-xs cursor-pointer"
                  >
                    {t('calendar.confirmDeleteSeriesBtn')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Standalone Routine Settings Modal fallback when parent doesn't supply onOpenRoutine */}
      {!onOpenRoutine && (
        <RoutineSettingsModal
          isOpen={isRoutineOpen}
          initialPrefs={prefs}
          hasActiveRoutine={hasActiveScheduleRoutine(prefs, todayIso)}
          isSaving={saving}
          onClose={() => setIsRoutineOpen(false)}
          onSave={(nextPrefs) => persistPrefs(nextPrefs, true)}
        />
      )}

      {/* Standalone WatchConfirmModal fallback when parent doesn't supply onRequestWatchConfirm */}
      {!onRequestWatchConfirm && (
        <WatchConfirmModal
          request={localWatchConfirm}
          isBusy={isBusy}
          onCancel={() => setLocalWatchConfirm(null)}
        />
      )}
    </section>
  );
}
