import { useMemo, useRef, useState } from 'react';
import { addDays, format, getDay, parseISO } from 'date-fns';
import { enUS, ptBR } from 'date-fns/locale';
import {
  ArrowUpToLine,
  Calendar,
  Check,
  Loader2,
  Pin,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  DEFAULT_SCHEDULE_PREFS,
  getLocalIsoDate,
  type IsoDateString,
  type MediaType,
  type SchedulePrefs,
  type WeekdayKey,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import type { ResolvedLanguage } from '../lib/i18n';

export interface QuickAddOptions {
  scheduledDate: IsoDateString | null;
  placeAtTop?: boolean;
  status?: 'queued' | 'watching';
  currentSeason?: number;
  currentEpisode?: number;
  notes?: string;
}

export function buildQuickAddFields(
  mediaType: MediaType,
  opts?: QuickAddOptions,
) {
  if (!opts) return {};
  return {
    ...(opts.scheduledDate ? { scheduledDate: opts.scheduledDate } : {}),
    ...(opts.placeAtTop ? { placeAtTop: true } : {}),
    ...(opts.status === 'watching' ? { status: 'watching' as const } : {}),
    ...(opts.notes?.trim() ? { notes: opts.notes.trim() } : {}),
    ...(mediaType === 'series' &&
    ((opts.currentSeason ?? 1) > 1 || (opts.currentEpisode ?? 0) > 0)
      ? {
          seriesProgress: {
            currentSeason: Math.max(1, opts.currentSeason ?? 1),
            currentEpisode: Math.max(0, opts.currentEpisode ?? 0),
          },
        }
      : {}),
  };
}

export function formatShortPinDate(
  isoDate: string,
  lang: ResolvedLanguage,
): string {
  try {
    const parsed = parseISO(isoDate);
    return format(parsed, lang === 'pt-BR' ? 'dd/MM' : 'MM/dd', {
      locale: lang === 'pt-BR' ? ptBR : enUS,
    });
  } catch {
    return isoDate;
  }
}

export function formatWeekdayShortDate(
  isoDate: string,
  lang: ResolvedLanguage,
): string {
  try {
    const parsed = parseISO(isoDate);
    const pattern = lang === 'pt-BR' ? 'EEE dd/MM' : 'EEE MM/dd';
    const raw = format(parsed, pattern, {
      locale: lang === 'pt-BR' ? ptBR : enUS,
    });
    const cleaned = raw.replace('.', '');
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  } catch {
    return isoDate;
  }
}

export function getNextRoutineDay(
  schedulePrefs: SchedulePrefs | undefined,
  todayIso: IsoDateString,
): IsoDateString | null {
  const prefs = schedulePrefs ?? DEFAULT_SCHEDULE_PREFS;
  const base = parseISO(todayIso);
  // Start at offset 2 (skipping Today and Tomorrow which already have dedicated chips)
  for (let offset = 2; offset <= 8; offset++) {
    const candidate = addDays(base, offset);
    const iso = format(candidate, 'yyyy-MM-dd') as IsoDateString;
    const weekday = String(getDay(candidate)) as WeekdayKey;
    const hasOverride =
      prefs.dateOverrides !== undefined &&
      Object.prototype.hasOwnProperty.call(prefs.dateOverrides, iso);
    const hours = hasOverride
      ? prefs.dateOverrides![iso]!
      : (prefs.weeklyHours[weekday] ?? 0);
    if (hours > 0) {
      return iso;
    }
  }
  return null;
}

interface QuickScheduleBarProps {
  value: QuickAddOptions;
  onChange: (next: QuickAddOptions) => void;
  mediaType?: MediaType;
  schedulePrefs?: SchedulePrefs;
  mode?: 'full' | 'date-only';
  compact?: boolean;
  isBusy?: boolean;
  isAtTop?: boolean;
  /** When provided, clicking a date chip also triggers this immediate save callback (used post-add). */
  onSelectDateImmediate?: (date: IsoDateString | null) => Promise<void> | void;
  /** When provided, clicking "Top of queue" triggers an immediate reorder (used post-add). */
  onMoveToTopImmediate?: () => Promise<void> | void;
  /** When provided, renders a "Save details" button inside the More Options drawer (used post-add). */
  onSaveExtrasImmediate?: (extras: {
    status: 'queued' | 'watching';
    currentSeason?: number;
    currentEpisode?: number;
    notes?: string;
  }) => Promise<void> | void;
}

export function QuickScheduleBar({
  value,
  onChange,
  mediaType = 'movie',
  schedulePrefs,
  mode = 'full',
  compact = false,
  isBusy = false,
  isAtTop = false,
  onSelectDateImmediate,
  onMoveToTopImmediate,
  onSaveExtrasImmediate,
}: QuickScheduleBarProps) {
  const { t, language: lang } = useI18n();
  const [showMore, setShowMore] = useState(false);
  const [savingExtras, setSavingExtras] = useState(false);
  const [savedExtrasFeedback, setSavedExtrasFeedback] = useState(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = useMemo(() => getLocalIsoDate(), []);
  const tomorrowIso = useMemo(
    () => format(addDays(parseISO(todayIso), 1), 'yyyy-MM-dd') as IsoDateString,
    [todayIso],
  );
  const nextRoutineIso = useMemo(
    () => getNextRoutineDay(schedulePrefs, todayIso),
    [schedulePrefs, todayIso],
  );

  const selectedDate = value.scheduledDate ?? null;
  const isCustomDate =
    selectedDate !== null &&
    selectedDate !== todayIso &&
    selectedDate !== tomorrowIso &&
    selectedDate !== nextRoutineIso;

  const handlePickDate = (nextDate: IsoDateString | null) => {
    onChange({ ...value, scheduledDate: nextDate });
    if (onSelectDateImmediate) {
      void onSelectDateImmediate(nextDate);
    }
  };

  const openNativeDatePicker = () => {
    const el = dateInputRef.current;
    if (!el || isBusy) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
        return;
      }
    } catch {
      // Fallback for browsers where showPicker() throws or isn't supported
    }
    el.focus();
    el.click();
  };

  const handleToggleTop = () => {
    if (onMoveToTopImmediate) {
      if (!isAtTop) {
        onChange({ ...value, placeAtTop: true });
        void onMoveToTopImmediate();
      }
      return;
    }
    onChange({ ...value, placeAtTop: !value.placeAtTop });
  };

  const handleSaveExtras = async () => {
    if (!onSaveExtrasImmediate) return;
    setSavingExtras(true);
    setSavedExtrasFeedback(false);
    try {
      await onSaveExtrasImmediate({
        status: value.status ?? 'queued',
        currentSeason: value.currentSeason,
        currentEpisode: value.currentEpisode,
        notes: value.notes,
      });
      setSavedExtrasFeedback(true);
      window.setTimeout(() => setSavedExtrasFeedback(false), 1800);
    } finally {
      setSavingExtras(false);
    }
  };

  const chipBase =
    'shrink-0 min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all cursor-pointer disabled:opacity-50';
  const chipActive =
    'bg-br-cyan-soft text-br-cyan-text border-br-cyan-line shadow-sm';
  const chipInactive =
    'bg-br-base text-br-ink-2 border-br-line hover:text-br-ink hover:border-br-line-strong';

  const hasExtrasActive =
    value.status === 'watching' ||
    Boolean(value.notes?.trim()) ||
    (mediaType === 'series' &&
      ((value.currentSeason ?? 1) > 1 || (value.currentEpisode ?? 0) > 0));

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={compact ? 'space-y-2' : 'space-y-2.5'}
    >
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible no-scrollbar">
        <span className="shrink-0 text-[11px] font-medium text-br-ink-3 mr-0.5 hidden sm:inline">
          {t('quickSchedule.label')}
        </span>

        {/* Automatic (Routine) */}
        <button
          type="button"
          disabled={isBusy}
          onClick={() => handlePickDate(null)}
          className={`${chipBase} ${selectedDate === null ? chipActive : chipInactive}`}
        >
          {selectedDate === null && <Check className="w-3 h-3" />}
          {t('quickSchedule.auto')}
        </button>

        {/* Today */}
        <button
          type="button"
          disabled={isBusy}
          onClick={() => handlePickDate(todayIso)}
          className={`${chipBase} ${selectedDate === todayIso ? chipActive : chipInactive}`}
        >
          {selectedDate === todayIso && <Pin className="w-3 h-3" />}
          {t('quickSchedule.today')}
        </button>

        {/* Tomorrow */}
        <button
          type="button"
          disabled={isBusy}
          onClick={() => handlePickDate(tomorrowIso)}
          className={`${chipBase} ${selectedDate === tomorrowIso ? chipActive : chipInactive}`}
        >
          {selectedDate === tomorrowIso && <Pin className="w-3 h-3" />}
          {t('quickSchedule.tomorrow')}
        </button>

        {/* Next routine day (computed from team's weeklyHours) */}
        {nextRoutineIso && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handlePickDate(nextRoutineIso)}
            className={`${chipBase} ${selectedDate === nextRoutineIso ? chipActive : chipInactive}`}
          >
            {selectedDate === nextRoutineIso && <Pin className="w-3 h-3" />}
            {formatWeekdayShortDate(nextRoutineIso, lang)}
          </button>
        )}

        {/* Custom calendar date picker */}
        <div className="relative shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={openNativeDatePicker}
            className={`${chipBase} ${isCustomDate ? chipActive : chipInactive}`}
          >
            <Calendar className="w-3 h-3 shrink-0" />
            <span>
              {isCustomDate
                ? formatWeekdayShortDate(selectedDate, lang)
                : t('quickSchedule.pickDay')}
            </span>
          </button>
          <input
            ref={dateInputRef}
            type="date"
            aria-label={t('quickSchedule.pickDay')}
            tabIndex={-1}
            min={todayIso}
            value={selectedDate ?? ''}
            disabled={isBusy}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
                handlePickDate(raw as IsoDateString);
              }
            }}
            className="absolute inset-0 opacity-0 pointer-events-none w-full h-full"
          />
        </div>

        {mode === 'date-only' && selectedDate && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handlePickDate(null)}
            aria-label={t('quickSchedule.clearDate')}
            title={t('quickSchedule.clearDate')}
            className="shrink-0 min-h-8 px-2 inline-flex items-center justify-center rounded-lg text-[11px] text-br-ink-2 hover:text-br-ink hover:bg-br-overlay border border-transparent cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Queue placement: Top of queue */}
        {mode === 'full' && (
          <button
            type="button"
            disabled={isBusy || isAtTop}
            onClick={handleToggleTop}
            className={`${chipBase} ${
              value.placeAtTop || isAtTop
                ? 'bg-br-red-soft text-br-red-text border-br-red-line'
                : chipInactive
            }`}
          >
            <ArrowUpToLine className="w-3 h-3" />
            {isAtTop
              ? t('quickSchedule.atTop')
              : t('quickSchedule.topOfQueue')}
          </button>
        )}

        {/* More options toggle */}
        {mode === 'full' && (
          <button
            type="button"
            disabled={isBusy}
            aria-expanded={showMore}
            onClick={() => setShowMore((prev) => !prev)}
            className={`${chipBase} ${
              showMore || hasExtrasActive
                ? 'bg-br-overlay text-br-ink border-br-line-strong'
                : chipInactive
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            {t('quickSchedule.moreOptions')}
          </button>
        )}
      </div>

      {/* Collapsible More Options panel */}
      {mode === 'full' && showMore && (
        <div className="p-2.5 rounded-xl br-recessed space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-br-ink-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={value.status === 'watching'}
                onChange={(e) =>
                  onChange({
                    ...value,
                    status: e.target.checked ? 'watching' : 'queued',
                  })
                }
                className="w-4 h-4 rounded accent-[#22c3e6] cursor-pointer"
              />
              {t('quickSchedule.alreadyWatching')}
            </label>

            {mediaType === 'series' && (
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 text-[11px] text-br-ink-2">
                  <span>{t('quickSchedule.seasonShort')}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={99}
                    value={value.currentSeason ?? 1}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        currentSeason: Math.max(
                          1,
                          Number.parseInt(e.target.value, 10) || 1,
                        ),
                      })
                    }
                    className="w-13 min-h-8 px-2 py-1 br-input rounded-lg text-xs text-center"
                  />
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] text-br-ink-2">
                  <span>{t('quickSchedule.episodeShort')}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={999}
                    value={value.currentEpisode ?? 0}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        currentEpisode: Math.max(
                          0,
                          Number.parseInt(e.target.value, 10) || 0,
                        ),
                      })
                    }
                    className="w-13 min-h-8 px-2 py-1 br-input rounded-lg text-xs text-center"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              value={value.notes ?? ''}
              onChange={(e) => onChange({ ...value, notes: e.target.value })}
              placeholder={t('quickSchedule.notePlaceholder')}
              maxLength={2000}
              className="flex-1 min-h-8 px-2.5 py-1.5 br-input rounded-lg text-xs placeholder:text-br-ink-3"
            />
            {onSaveExtrasImmediate && (
              <button
                type="button"
                disabled={savingExtras || isBusy}
                onClick={() => void handleSaveExtras()}
                className="shrink-0 min-h-8 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg br-btn-primary disabled:opacity-60 font-semibold text-xs cursor-pointer"
              >
                {savingExtras ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {t('quickSchedule.saving')}
                  </>
                ) : savedExtrasFeedback ? (
                  <>
                    <Check className="w-3 h-3" />
                    {t('quickSchedule.saved')}
                  </>
                ) : (
                  t('quickSchedule.saveExtras')
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
