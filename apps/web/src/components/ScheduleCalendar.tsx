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
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  isTomorrow,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  CalendarDays,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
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
  buildWatchSchedule,
  DEFAULT_SCHEDULE_PREFS,
  getLocalIsoDate,
  isSeriesCaughtUp,
  type EpisodePointer,
  type ScheduledSlot,
  type SchedulePrefs,
  type UpdateWatchItemRequest,
  type WatchItem,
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

interface ScheduleCalendarProps {
  teamId: string;
  activeItems: WatchItem[];
  savedPrefs?: SchedulePrefs;
  isBusy?: boolean;
  hideEmptyQueueCard?: boolean;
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
      episodeCode: string;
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

function formatMonthHeading(date: Date, lang: ResolvedLanguage): string {
  try {
    const formatted = new Intl.DateTimeFormat(lang, {
      month: 'long',
      year: 'numeric',
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return format(date, 'MMMM yyyy');
  }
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

function formatEpisodeCode(season: number, episode: number): string {
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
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
  queueIndex: number;
  totalItems: number;
  isBusy: boolean;
  onMove?: (itemId: string, toPosition: number) => void;
  onCompleteSlot: (slot: ScheduledSlot) => void;
  onOpenDetail: (item: WatchItem) => void;
  onEditItem: (item: WatchItem) => void;
  onRequestDelete?: (item: WatchItem, ep?: EpisodePointer) => void;
}

function SortableScheduleSlot({
  slot,
  queueIndex,
  totalItems,
  isBusy,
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
    transition,
  };

  const { t } = useI18n();
  const providers = dedupeProviders(slot.item.mediaInfo?.watchProviders);
  const epCode = slot.episodePointer
    ? formatEpisodeCode(slot.episodePointer.season, slot.episodePointer.episode)
    : null;
  const completeLabel = epCode
    ? t('calendar.markEpWatched', { code: epCode })
    : t('calendar.markMovieCompleted');

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`rounded-xl bg-[#0d0f14] border transition-colors p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 ${
        isDragging
          ? 'opacity-85 border-amber-500 shadow-xl z-20'
          : 'border-zinc-800/80 hover:border-zinc-700/90'
      }`}
    >
      {/* Main Row: Drag Handle + Clickable Poster & Title + Metadata */}
      <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
        {onMove && (
          <button
            type="button"
            aria-label={`Drag to reorder ${slot.item.title}`}
            style={{ touchAction: 'none' }}
            className="order-3 sm:order-1 self-start sm:self-center shrink-0 w-8 h-8 sm:w-auto sm:h-auto sm:p-1 flex items-center justify-center rounded-lg text-zinc-500 hover:text-amber-400 hover:bg-zinc-800/80 cursor-grab active:cursor-grabbing"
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
          className="order-1 sm:order-2 relative shrink-0 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/70 group cursor-pointer"
        >
          {queueIndex >= 0 && (
            <span
              className={`absolute -top-1.5 -left-1.5 z-10 w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold ring-2 ring-[#0d0f14] ${
                queueIndex === 0
                  ? 'bg-amber-500 text-zinc-950'
                  : 'bg-zinc-800 text-zinc-200'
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
              className="text-left text-sm font-semibold text-zinc-100 hover:text-amber-300 leading-snug line-clamp-2 sm:line-clamp-1 transition-colors cursor-pointer"
            >
              {slot.item.title}
            </button>
            {slot.item.year && (
              <span className="text-[11px] text-zinc-500 shrink-0">
                ({slot.item.year})
              </span>
            )}
            {epCode && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 text-[10px] font-semibold">
                {epCode}
              </span>
            )}
            {slot.isNewReleaseDate && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                <Sparkles className="w-2.5 h-2.5" /> {t('calendar.newEp')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1">
              {slot.mediaType === 'series' ? (
                <Tv className="w-3 h-3 text-indigo-400" />
              ) : (
                <Film className="w-3 h-3 text-amber-400" />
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
                      className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-medium text-emerald-300/95"
                    >
                      {p.providerName}
                    </span>
                  ))}
                  {providers.length > 2 && (
                    <span className="text-[10px] text-emerald-300/80">
                      +{providers.length - 2}
                    </span>
                  )}
                </span>
              </>
            )}
          </div>

          {slot.item.notes && (
            <p className="text-xs text-zinc-500 line-clamp-1">
              {slot.item.notes}
            </p>
          )}
        </div>
      </div>

      {/* Action Toolbar: Reorder + Complete + Edit + Safe Delete */}
      <div className="shrink-0 flex items-center justify-between sm:justify-end gap-1.5 sm:gap-1 pt-2 border-t border-zinc-800/70 sm:border-0 sm:pt-0">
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
                  className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-[#161922] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-400 hover:text-amber-300 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
                >
                  <ArrowUpToLine className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  aria-label={`Move ${slot.item.title} up`}
                  title="Move Up"
                  onClick={() => onMove(slot.item.id, queueIndex - 1)}
                  className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-[#161922] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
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
                className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-[#161922] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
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
            aria-label={`${completeLabel} (${slot.item.title})`}
            title={completeLabel}
            onClick={() => onCompleteSlot(slot)}
            className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-emerald-500/10 sm:bg-transparent border border-emerald-500/25 sm:border-0 text-emerald-300 sm:text-zinc-400 hover:text-emerald-300 sm:hover:text-emerald-400 hover:bg-emerald-500/20 sm:hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label={`Edit ${slot.item.title}`}
            title={t('common.edit')}
            onClick={() => onEditItem(slot.item)}
            className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-[#161922] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-300 sm:text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>

          {onRequestDelete && (
            <button
              type="button"
              disabled={isBusy}
              aria-label={`Delete ${slot.item.title}`}
              title={t('common.delete')}
              onClick={() => onRequestDelete(slot.item, slot.episodePointer)}
              className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg bg-[#161922] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-400 sm:text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 sm:hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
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
  isBusy = false,
  hideEmptyQueueCard = false,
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
  const [draftPrefs, setDraftPrefs] = useState<SchedulePrefs>(() =>
    clonePrefs(savedPrefs ?? DEFAULT_SCHEDULE_PREFS),
  );
  const [isRoutineOpen, setIsRoutineOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const todayIso = getLocalIsoDate();
  const todayDate = useMemo(() => parseISO(todayIso), [todayIso]);
  const [modalMonth, setModalMonth] = useState<Date>(() =>
    startOfMonth(todayDate),
  );

  useEffect(() => {
    if (savedPrefs) {
      setPrefs(clonePrefs(savedPrefs));
      if (!isRoutineOpen) {
        setDraftPrefs(clonePrefs(savedPrefs));
      }
    }
  }, [savedPrefs, isRoutineOpen]);

  useEffect(() => {
    if (!isRoutineOpen && !deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        if (deleteTarget) {
          setDeleteTarget(null);
        } else if (isRoutineOpen) {
          setIsRoutineOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRoutineOpen, deleteTarget, saving]);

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

  const plan = useMemo(
    () =>
      buildWatchSchedule({
        activeItems: sortedActiveItems,
        prefs,
        startDate: todayIso,
        horizonDays: 42,
      }),
    [sortedActiveItems, prefs, todayIso],
  );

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

  const draftWeeklyHours = weekdays.reduce(
    (sum, d) => sum + draftPrefs.weeklyHours[d.key],
    0,
  );

  const draftOverridesEntries = useMemo(() => {
    const entries = Object.entries(draftPrefs.dateOverrides ?? {}).filter(
      ([iso]) => iso >= todayIso,
    );
    entries.sort(([a], [b]) => a.localeCompare(b));
    return entries;
  }, [draftPrefs.dateOverrides, todayIso]);

  const modalMonthDays = useMemo(() => {
    const monthStart = startOfMonth(modalMonth);
    const monthEnd = endOfMonth(modalMonth);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [modalMonth]);

  const openRoutineModal = () => {
    setDraftPrefs(clonePrefs(prefs));
    setModalMonth(startOfMonth(todayDate));
    setIsRoutineOpen(true);
  };

  const closeRoutineModal = () => {
    if (saving) return;
    setIsRoutineOpen(false);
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

  const handleRequestDelete = (item: WatchItem, ep?: EpisodePointer) => {
    if (item.mediaType === 'series' && ep) {
      setDeleteTarget({
        kind: 'series-episode',
        item,
        episodeCode: formatEpisodeCode(ep.season, ep.episode),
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

  const handleSkipEpisodeOnly = async (
    item: WatchItem,
    episodeCode: string,
  ) => {
    const next = clonePrefs(prefs);
    const existing = next.skippedEpisodes?.[item.id] ?? [];
    if (!existing.includes(episodeCode)) {
      next.skippedEpisodes = {
        ...(next.skippedEpisodes ?? {}),
        [item.id]: [...existing, episodeCode],
      };
    }
    setDeleteTarget(null);
    await persistPrefs(next, false);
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

  const toggleWeekday = (key: WeekdayKey) => {
    setDraftPrefs((prev) => ({
      ...prev,
      weeklyHours: {
        ...prev.weeklyHours,
        [key]: prev.weeklyHours[key] > 0 ? 0 : 3.5,
      },
    }));
  };

  const setDayHours = (key: WeekdayKey, hours: number) => {
    const clamped = Math.max(0, Math.min(16, Math.round(hours * 2) / 2));
    setDraftPrefs((prev) => ({
      ...prev,
      weeklyHours: {
        ...prev.weeklyHours,
        [key]: clamped,
      },
    }));
  };

  const toggleDateOverride = (dateObj: Date, iso: string) => {
    if (iso < todayIso) return;
    const weekdayKey = String(dateObj.getDay()) as WeekdayKey;
    const baseHours = draftPrefs.weeklyHours[weekdayKey] ?? 0;

    setDraftPrefs((prev) => {
      const nextOverrides = { ...(prev.dateOverrides ?? {}) };
      if (Object.prototype.hasOwnProperty.call(nextOverrides, iso)) {
        delete nextOverrides[iso];
      } else {
        nextOverrides[iso] = baseHours > 0 ? 0 : 3;
      }
      return {
        ...prev,
        dateOverrides: nextOverrides,
      };
    });
  };

  const setDateOverrideHours = (iso: string, hours: number) => {
    const clamped = Math.max(0, Math.min(16, Math.round(hours * 2) / 2));
    setDraftPrefs((prev) => ({
      ...prev,
      dateOverrides: {
        ...(prev.dateOverrides ?? {}),
        [iso]: clamped,
      },
    }));
  };

  const removeDateOverride = (iso: string) => {
    setDraftPrefs((prev) => {
      const nextOverrides = { ...(prev.dateOverrides ?? {}) };
      delete nextOverrides[iso];
      return {
        ...prev,
        dateOverrides: nextOverrides,
      };
    });
  };

  const applyPreset = (
    preset: 'weekend_35' | 'weekend_4' | 'fri_sun' | 'daily_2',
  ) => {
    if (preset === 'weekend_35') {
      setDraftPrefs((p) => ({
        ...p,
        weeklyHours: {
          '0': 3.5,
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 0,
          '6': 3.5,
        },
      }));
    } else if (preset === 'weekend_4') {
      setDraftPrefs((p) => ({
        ...p,
        weeklyHours: {
          '0': 4,
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 0,
          '6': 4,
        },
      }));
    } else if (preset === 'fri_sun') {
      setDraftPrefs((p) => ({
        ...p,
        weeklyHours: {
          '0': 3,
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 2.5,
          '6': 3.5,
        },
      }));
    } else {
      setDraftPrefs((p) => ({
        ...p,
        weeklyHours: {
          '0': 2,
          '1': 2,
          '2': 2,
          '3': 2,
          '4': 2,
          '5': 2,
          '6': 2,
        },
      }));
    }
  };

  const handleCompleteSlot = (slot: ScheduledSlot) => {
    if (slot.mediaType === 'series' && slot.episodePointer) {
      if (onQuickUpdateProgress) {
        onQuickUpdateProgress(slot.item, {
          status: 'watching',
          seriesProgress: {
            currentSeason: slot.episodePointer.season,
            currentEpisode: slot.episodePointer.episode,
            watchedEpisodes: (slot.item.seriesProgress?.watchedEpisodes ?? 0) + 1,
            totalEpisodes: slot.item.seriesProgress?.totalEpisodes,
          },
        });
        return;
      }
    }
    onComplete?.(slot.item);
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

  return (
    <section aria-label={t('calendar.title')} className="space-y-4">
      {/* Minimalist Top Bar: Upcoming Summary + Discreet Routine Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
            <CalendarDays className="w-4 h-4 text-amber-400 shrink-0" />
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
            <span className="text-[11px] text-amber-300/85">
              {t('calendar.beyondWindow', { count: plan.unscheduledCount })}
            </span>
          )}

          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
              <Check className="w-3 h-3" />
              {t('calendar.syncedPartner')}
            </span>
          )}
        </div>

        <button
          type="button"
          aria-label={t('calendar.editRoutine')}
          title={routineSummaryText}
          onClick={openRoutineModal}
          className="shrink-0 min-h-8 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#161922]/80 hover:bg-zinc-800/80 text-xs font-medium text-zinc-300 hover:text-zinc-100 border border-zinc-800/90 hover:border-zinc-700 transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400/90" />
          <span>{t('calendar.routineBtn')}</span>
          {activeUpcomingOverridesCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
              +{activeUpcomingOverridesCount}
            </span>
          )}
        </button>
      </div>

      {/* Main Content: Full Agenda Directly */}
      {sortedActiveItems.length === 0 ? (
        !hideEmptyQueueCard && (
          <div className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-8 text-center space-y-2">
            <p className="text-sm font-medium text-zinc-200">
              {t('calendar.emptyQueueTitle')}
            </p>
            <p className="text-xs text-zinc-400">
              {t('calendar.emptyQueueDesc')}
            </p>
          </div>
        )
      ) : plan.days.length === 0 ? (
        <div className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-8 text-center space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-zinc-200">
              {t('calendar.noDaysTitle')}
            </p>
            <p className="text-xs text-zinc-400">
              {t('calendar.noDaysDesc')}
            </p>
          </div>
          <button
            type="button"
            onClick={openRoutineModal}
            className="min-h-9 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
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
                const fillPct = Math.min(
                  100,
                  Math.round((day.usedMinutes / day.capacityMinutes) * 100),
                );

                return (
                  <li
                    key={day.date}
                    className={`rounded-2xl bg-[#161922] border p-4 space-y-3 ${
                      heading.badgeType === 'today'
                        ? 'border-amber-500/45 shadow-lg shadow-amber-500/5'
                        : isExtraDay
                          ? 'border-emerald-500/35'
                          : 'border-zinc-800/80'
                    }`}
                  >
                    {/* Day Header + Time Capacity Bar */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-zinc-100">
                            {heading.primary}
                          </h3>
                          {badgeLabel && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                                heading.badgeType === 'today'
                                  ? 'bg-amber-500 text-zinc-950'
                                  : 'bg-zinc-800 text-amber-300 border border-zinc-700'
                              }`}
                            >
                              {badgeLabel}
                            </span>
                          )}
                          {isExtraDay && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              {t('calendar.extraDayBadge')}
                            </span>
                          )}
                          {isCustomHoursDay && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              {t('calendar.customHoursBadge')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1.5 text-xs">
                            <Clock className="w-3.5 h-3.5 text-zinc-500" />
                            <span
                              className={
                                day.overBudget
                                  ? 'text-rose-300 font-medium'
                                  : 'text-zinc-200 font-medium'
                              }
                            >
                              {formatMinutes(day.usedMinutes)}
                            </span>
                            <span className="text-zinc-500">
                              / {formatMinutes(day.capacityMinutes)}
                            </span>
                            {!day.overBudget && day.remainingMinutes > 0 && (
                              <span className="text-[11px] text-zinc-500">
                                {t('calendar.freeSuffix', {
                                  duration: formatMinutes(day.remainingMinutes),
                                })}
                              </span>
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
                              className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 transition-colors cursor-pointer"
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
                              className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              <CalendarOff className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="h-1 w-full rounded-full bg-zinc-900 overflow-hidden">
                        <div
                          style={{ width: `${fillPct}%` }}
                          className={`h-full rounded-full transition-all ${
                            day.overBudget
                              ? 'bg-rose-500'
                              : fillPct >= 85
                                ? 'bg-amber-400'
                                : 'bg-emerald-400'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Slots with Full Queue-level Controls */}
                    {day.slots.length === 0 ? (
                      <p className="text-xs text-zinc-500 italic">
                        {t('calendar.openWindow')}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {day.slots.map((slot) => (
                          <SortableScheduleSlot
                            key={slot.slotKey}
                            slot={slot}
                            queueIndex={queueIndexById.get(slot.item.id) ?? -1}
                            totalItems={sortedActiveItems.length}
                            isBusy={isBusy}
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

      {/* Unscheduled / Caught-Up Items (ensures 100% of items remain visible without separate Queue tab) */}
      {unscheduledItems.length > 0 && (
        <div className="pt-2 space-y-2.5">
          <div className="px-0.5 space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
              <ListOrdered className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span>
                {t('calendar.waitingTitle', { count: unscheduledItems.length })}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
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
                  className="rounded-xl bg-[#161922] border border-zinc-800/80 p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3"
                >
                  <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(item)}
                      aria-label={t('calendar.openDetailsHint', {
                        title: item.title,
                      })}
                      className="relative shrink-0 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/70 cursor-pointer"
                    >
                      {queueIndex >= 0 && (
                        <span className="absolute -top-1.5 -left-1.5 z-10 w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold bg-zinc-800 text-zinc-200 ring-2 ring-[#161922]">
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
                          className="text-left text-sm font-semibold text-zinc-100 hover:text-amber-300 leading-snug line-clamp-2 sm:line-clamp-1 transition-colors cursor-pointer"
                        >
                          {item.title}
                        </button>
                        {item.year && (
                          <span className="text-[11px] text-zinc-500">
                            ({item.year})
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-zinc-400">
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
                            className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-medium text-emerald-300/95"
                          >
                            {p.providerName}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center justify-between sm:justify-end gap-1.5 sm:gap-1 pt-2 border-t border-zinc-800/70 sm:border-0 sm:pt-0">
                    {onMove && queueIndex >= 0 && (
                      <div className="flex items-center gap-1">
                        {queueIndex > 0 && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-label={`Move ${item.title} to top`}
                              onClick={() => onMove(item.id, 0)}
                              className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-amber-300 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowUpToLine className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-label={`Move ${item.title} up`}
                              onClick={() => onMove(item.id, queueIndex - 1)}
                              className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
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
                            className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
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
                          onClick={() => onComplete(item)}
                          className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Edit ${item.title}`}
                        onClick={() => onEditItem(item)}
                        className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {onDelete && (
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={`Delete ${item.title}`}
                          onClick={() => handleRequestDelete(item)}
                          className="w-8 h-8 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer"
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

      {/* Safe Delete Confirmation Modal (Episode vs Whole Series + Confirmation) */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            deleteTarget.kind === 'series-episode' &&
            !deleteTarget.confirmingSeries
              ? t('calendar.deleteSeriesTitle')
              : deleteTarget.kind === 'movie'
                ? t('calendar.confirmDeleteMovieTitle', {
                    title: deleteTarget.item.title,
                  })
                : t('calendar.confirmDeleteSeriesTitle')
          }
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setDeleteTarget(null);
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-[#161922] border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 space-y-4">
            {deleteTarget.kind === 'series-episode' &&
            !deleteTarget.confirmingSeries ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-zinc-100">
                      {t('calendar.deleteSeriesTitle')}
                    </h3>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {t('calendar.deleteSeriesDesc', {
                        code: deleteTarget.episodeCode,
                        title: deleteTarget.item.title,
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={t('common.close')}
                    onClick={() => setDeleteTarget(null)}
                    className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void handleSkipEpisodeOnly(
                        deleteTarget.item,
                        deleteTarget.episodeCode,
                      )
                    }
                    className="w-full text-left p-3.5 rounded-xl bg-[#0d0f14] hover:bg-zinc-800/80 border border-zinc-800 hover:border-amber-500/40 transition-colors space-y-0.5 cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-zinc-100">
                      {t('calendar.removeOnlyEpisode', {
                        code: deleteTarget.episodeCode,
                      })}
                    </div>
                    <div className="text-xs text-zinc-400">
                      {t('calendar.removeOnlyEpisodeHint')}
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
                    className="w-full text-left p-3.5 rounded-xl bg-rose-500/5 hover:bg-rose-500/15 border border-rose-500/25 hover:border-rose-500/45 transition-colors space-y-0.5 cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-rose-300">
                      {t('calendar.deleteEntireSeries')}
                    </div>
                    <div className="text-xs text-rose-300/75">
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
                    className="min-h-9 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            ) : deleteTarget.kind === 'movie' ? (
              <>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-zinc-100">
                    {t('calendar.confirmDeleteMovieTitle', {
                      title: deleteTarget.item.title,
                    })}
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {t('calendar.confirmDeleteMovieDesc', {
                      title: deleteTarget.item.title,
                    })}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="min-h-9 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleConfirmDeleteItem(deleteTarget.item)}
                    className="min-h-9 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-zinc-950 font-semibold text-xs cursor-pointer"
                  >
                    {t('calendar.confirmDeleteBtn')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-zinc-100">
                      {t('calendar.confirmDeleteSeriesTitle')}
                    </h3>
                    <p className="text-xs text-zinc-400 leading-relaxed">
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
                    className="min-h-9 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleConfirmDeleteItem(deleteTarget.item)}
                    className="min-h-9 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-zinc-950 font-semibold text-xs cursor-pointer"
                  >
                    {t('calendar.confirmDeleteSeriesBtn')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Routine & One-Off Dates Modal / Bottom Sheet (Hidden by Default) */}
      {isRoutineOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('calendar.routineModalTitle')}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeRoutineModal();
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-2xl bg-[#161922] border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
            {/* Sheet / Modal Header */}
            <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 sm:py-4 border-b border-zinc-800 flex flex-col gap-1.5">
              <div
                aria-hidden="true"
                className="sm:hidden w-10 h-1 rounded-full bg-zinc-700/90 mx-auto"
              />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-amber-400 shrink-0" />
                    <h2 className="text-base sm:text-lg font-semibold text-zinc-100 truncate">
                      {t('calendar.routineModalTitle')}
                    </h2>
                  </div>
                  <p className="text-xs text-zinc-400">
                    {t('calendar.routineModalDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={closeRoutineModal}
                  className="shrink-0 w-9 h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Body: Section 1 (Weekly Routine) + Section 2 (One-Off Dates Calendar) */}
            <div
              className="p-4 sm:p-5 space-y-6 overflow-y-auto overscroll-contain flex-1"
              style={{
                paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
              }}
            >
              {/* SECTION 1: Recurring Weekly Routine */}
              <div className="space-y-4">
                <div className="space-y-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    {t('calendar.weeklySectionTitle')}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {t('calendar.weeklySectionDesc')}
                  </p>
                </div>

                {/* Presets */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
                  <span className="text-[11px] font-medium text-zinc-500 mr-1 shrink-0">
                    {t('calendar.presets')}
                  </span>
                  <button
                    type="button"
                    onClick={() => applyPreset('weekend_35')}
                    className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
                  >
                    {t('calendar.presetWeekend35')}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('weekend_4')}
                    className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
                  >
                    {t('calendar.presetWeekend4')}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('fri_sun')}
                    className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
                  >
                    {t('calendar.presetFriSun')}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('daily_2')}
                    className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
                  >
                    {t('calendar.presetDaily2')}
                  </button>
                </div>

                {/* Day-of-week selector + hours */}
                <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
                  {weekdays.map((day) => {
                    const hours = draftPrefs.weeklyHours[day.key];
                    const enabled = hours > 0;
                    return (
                      <div
                        key={day.key}
                        className={`rounded-xl p-2 sm:p-2.5 border transition-colors flex flex-row sm:flex-col items-center justify-between sm:justify-center gap-2 ${
                          enabled
                            ? 'bg-amber-500/10 border-amber-500/40'
                            : 'bg-[#0d0f14] border-zinc-800/80 opacity-75'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={enabled}
                          onClick={() => toggleWeekday(day.key)}
                          className={`min-h-8 min-w-12 sm:w-full px-2.5 sm:px-0 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            enabled
                              ? 'bg-amber-500 text-zinc-950'
                              : 'bg-zinc-800/80 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {day.short}
                        </button>

                        {enabled ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              inputMode="decimal"
                              aria-label={`${day.label} hours`}
                              min={0.5}
                              max={16}
                              step={0.5}
                              value={hours}
                              onChange={(e) => {
                                const val = Number.parseFloat(e.target.value);
                                if (Number.isFinite(val)) {
                                  setDayHours(day.key, val);
                                }
                              }}
                              className="w-14 sm:w-12 min-h-8 px-1.5 py-1 bg-[#0d0f14] border border-zinc-700 rounded-md text-center text-base sm:text-xs font-semibold text-zinc-100"
                            />
                            <span className="text-[11px] text-zinc-400">h</span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-zinc-500 py-1 px-1">
                            {t('calendar.off')}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Pacing Limits */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-zinc-400">
                      {t('calendar.maxMoviesDay')}
                    </span>
                    <select
                      aria-label="Max Movies per Day"
                      value={draftPrefs.maxMoviesPerDay ?? ''}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({
                          ...p,
                          maxMoviesPerDay: e.target.value
                            ? Number(e.target.value)
                            : null,
                        }))
                      }
                      className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100"
                    >
                      <option value="">{t('calendar.fitByHours')}</option>
                      <option value="1">
                        {t('calendar.moviesPerDay', { n: 1 })}
                      </option>
                      <option value="2">
                        {t('calendar.moviesPerDay', { n: 2 })}
                      </option>
                      <option value="3">
                        {t('calendar.moviesPerDay', { n: 3 })}
                      </option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-zinc-400">
                      {t('calendar.maxMoviesWeek')}
                    </span>
                    <select
                      aria-label="Max Movies per Week"
                      value={draftPrefs.maxMoviesPerWeek ?? ''}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({
                          ...p,
                          maxMoviesPerWeek: e.target.value
                            ? Number(e.target.value)
                            : null,
                        }))
                      }
                      className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100"
                    >
                      <option value="">{t('calendar.fitByHours')}</option>
                      <option value="1">
                        {t('calendar.moviesPerWeek', { n: 1 })}
                      </option>
                      <option value="2">
                        {t('calendar.moviesPerWeek', { n: 2 })}
                      </option>
                      <option value="3">
                        {t('calendar.moviesPerWeek', { n: 3 })}
                      </option>
                      <option value="4">
                        {t('calendar.moviesPerWeek', { n: 4 })}
                      </option>
                      <option value="5">
                        {t('calendar.moviesPerWeek', { n: 5 })}
                      </option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-zinc-400">
                      {t('calendar.epsPerSession')}
                    </span>
                    <select
                      aria-label="Episodes per Session"
                      value={draftPrefs.episodesPerSession}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({
                          ...p,
                          episodesPerSession: Number(e.target.value) || 1,
                        }))
                      }
                      className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100"
                    >
                      <option value="1">
                        {t('calendar.epsPerDay', { n: 1 })}
                      </option>
                      <option value="2">
                        {t('calendar.epsPerDay', { n: 2 })}
                      </option>
                      <option value="3">
                        {t('calendar.epsPerDay', { n: 3 })}
                      </option>
                      <option value="4">
                        {t('calendar.epsPerDay', { n: 4 })}
                      </option>
                    </select>
                  </label>
                </div>

                <label className="inline-flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer min-h-9">
                  <input
                    type="checkbox"
                    checked={draftPrefs.alternateMediaTypes}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        alternateMediaTypes: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded border-zinc-700 bg-[#0d0f14] text-amber-500"
                  />
                  {t('calendar.alternateLabel')}
                </label>
              </div>

              {/* SECTION 2: Simple One-Off Calendar (Specific Date Overrides) */}
              <div className="pt-5 border-t border-zinc-800/80 space-y-3.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                      {t('calendar.oneOffSectionTitle')}
                    </h3>
                  </div>
                  <p className="text-xs text-zinc-500">
                    {t('calendar.oneOffSectionDesc')}
                  </p>
                </div>

                {/* Compact Mini-Calendar inside Routine Modal */}
                <div className="rounded-xl bg-[#0d0f14] border border-zinc-800/80 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      {formatMonthHeading(modalMonth, language)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={t('calendar.prevMonth')}
                        onClick={() => setModalMonth((m) => subMonths(m, 1))}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t('calendar.nextMonth')}
                        onClick={() => setModalMonth((m) => addMonths(m, 1))}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {weekdays.map((day) => (
                      <div
                        key={day.key}
                        className="text-center text-[10px] font-medium text-zinc-500 py-0.5 select-none"
                      >
                        {day.short}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {modalMonthDays.map((dateObj) => {
                      const iso = format(dateObj, 'yyyy-MM-dd');
                      const inMonth = isSameMonth(dateObj, modalMonth);
                      const isPast = iso < todayIso;
                      const isTodayCell = iso === todayIso;
                      const weekdayKey = String(dateObj.getDay()) as WeekdayKey;
                      const baseHours = draftPrefs.weeklyHours[weekdayKey] ?? 0;
                      const hasOverride = Object.prototype.hasOwnProperty.call(
                        draftPrefs.dateOverrides ?? {},
                        iso,
                      );
                      const overrideHours = draftPrefs.dateOverrides?.[iso];
                      const isExtra =
                        hasOverride && (overrideHours ?? 0) > 0;
                      const isSkipped = hasOverride && overrideHours === 0;
                      const isNormalRoutine = !hasOverride && baseHours > 0;

                      return (
                        <button
                          key={iso}
                          type="button"
                          disabled={isPast}
                          aria-pressed={hasOverride}
                          aria-label={formatCalendarDate(
                            dateObj,
                            language,
                            true,
                          )}
                          onClick={() => toggleDateOverride(dateObj, iso)}
                          className={`relative h-9 rounded-lg flex flex-col items-center justify-center gap-0.5 text-xs transition-colors ${
                            isPast
                              ? 'text-zinc-700 cursor-not-allowed'
                              : isExtra
                                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/50 font-semibold cursor-pointer hover:bg-emerald-500/30'
                                : isSkipped
                                  ? 'bg-rose-500/10 text-rose-300/80 border border-rose-500/30 line-through cursor-pointer hover:bg-rose-500/20'
                                  : isTodayCell
                                    ? 'bg-amber-500/10 text-amber-300 ring-1 ring-amber-500/40 font-semibold cursor-pointer hover:bg-amber-500/20'
                                    : inMonth
                                      ? isNormalRoutine
                                        ? 'bg-amber-500/10 text-zinc-100 cursor-pointer hover:bg-amber-500/20'
                                        : 'text-zinc-400 cursor-pointer hover:bg-zinc-800 hover:text-zinc-100'
                                      : 'text-zinc-600 cursor-pointer hover:bg-zinc-800/40'
                          }`}
                        >
                          <span className="leading-none">
                            {format(dateObj, 'd')}
                          </span>
                          {!isPast && (
                            <span className="h-1 flex items-center justify-center">
                              {isExtra ? (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                              ) : isNormalRoutine ? (
                                <span className="w-1 h-1 rounded-full bg-amber-400/85" />
                              ) : null}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Mini Legend */}
                  <div className="pt-2 border-t border-zinc-800/70 flex flex-wrap items-center gap-3 text-[10px] text-zinc-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400/85" />
                      {t('calendar.oneOffLegendRoutine')}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      {t('calendar.oneOffLegendExtra')}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-400/80" />
                      {t('calendar.oneOffLegendOff')}
                    </span>
                  </div>
                </div>

                {/* Active One-Off Override Chips */}
                {draftOverridesEntries.length > 0 && (
                  <ul className="space-y-2">
                    {draftOverridesEntries.map(([iso, hours]) => {
                      const parsed = parseISO(iso);
                      const weekdayKey = String(parsed.getDay()) as WeekdayKey;
                      const baseHours = draftPrefs.weeklyHours[weekdayKey] ?? 0;
                      const isOff = hours === 0;
                      const label = formatCalendarDate(parsed, language, false);

                      return (
                        <li
                          key={iso}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0d0f14] border border-zinc-800/80 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-medium text-zinc-200 truncate">
                              {label}
                            </span>
                            <span
                              className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isOff
                                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                  : baseHours === 0
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                              }`}
                            >
                              {isOff
                                ? t('calendar.skippedDayBadge')
                                : baseHours === 0
                                  ? t('calendar.extraDayBadge')
                                  : t('calendar.customHoursBadge')}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isOff ? (
                              <button
                                type="button"
                                onClick={() => setDateOverrideHours(iso, 3)}
                                className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                              >
                                +3h
                              </button>
                            ) : (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  aria-label={`${label} hours`}
                                  min={0.5}
                                  max={16}
                                  step={0.5}
                                  value={hours}
                                  onChange={(e) => {
                                    const val = Number.parseFloat(
                                      e.target.value,
                                    );
                                    if (Number.isFinite(val) && val > 0) {
                                      setDateOverrideHours(iso, val);
                                    }
                                  }}
                                  className="w-14 min-h-7 px-1.5 py-0.5 bg-[#161922] border border-zinc-700 rounded-md text-center text-xs font-semibold text-zinc-100"
                                />
                                <span className="text-[11px] text-zinc-400">
                                  h
                                </span>
                                {baseHours > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setDateOverrideHours(iso, 0)}
                                    className="ml-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                                  >
                                    {t('calendar.makeDayOff')}
                                  </button>
                                )}
                              </div>
                            )}

                            <button
                              type="button"
                              aria-label={`${t('calendar.restoreRoutineDay')} (${iso})`}
                              title={t('calendar.restoreRoutineDay')}
                              onClick={() => removeDateOverride(iso)}
                              className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Modal Footer Actions */}
              <div className="pt-3 border-t border-zinc-800/80 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center justify-center sm:justify-start gap-2 text-xs text-zinc-400">
                  <span>
                    {t('calendar.hoursPerWeek', { hours: draftWeeklyHours })}
                  </span>
                  {draftOverridesEntries.length > 0 && (
                    <span className="text-emerald-400 font-medium">
                      ·{' '}
                      {t('calendar.oneOffCount', {
                        count: draftOverridesEntries.length,
                      })}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={closeRoutineModal}
                    className="flex-1 sm:flex-none min-h-10 px-4 py-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200 font-medium text-xs transition-colors cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void persistPrefs(draftPrefs, true)}
                    className="flex-1 sm:flex-none min-h-10 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-all cursor-pointer"
                  >
                    {saving ? t('common.saving') : t('calendar.saveRoutine')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
