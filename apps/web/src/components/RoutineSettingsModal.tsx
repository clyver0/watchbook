import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Info,
  ListOrdered,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  EMPTY_SCHEDULE_PREFS,
  getLocalIsoDate,
  type SchedulePrefs,
  type WeekdayKey,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import {
  formatCalendarDate,
  getWeekdayLabels,
  type ResolvedLanguage,
} from '../lib/i18n';

export interface RoutineSettingsModalProps {
  isOpen: boolean;
  initialPrefs: SchedulePrefs;
  hasActiveRoutine: boolean;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (prefs: SchedulePrefs) => Promise<void> | void;
}

const WEEKDAY_ORDER: WeekdayKey[] = ['1', '2', '3', '4', '5', '6', '0'];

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

function cloneSchedulePrefs(source: SchedulePrefs): SchedulePrefs {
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

export function RoutineSettingsModal({
  isOpen,
  initialPrefs,
  hasActiveRoutine,
  isSaving = false,
  onClose,
  onSave,
}: RoutineSettingsModalProps) {
  const { t, language } = useI18n();
  const weekdayMap = getWeekdayLabels(language);
  const weekdays = WEEKDAY_ORDER.map((key) => ({
    key,
    ...weekdayMap[key],
  }));

  const todayIso = getLocalIsoDate();
  const todayDate = useMemo(() => parseISO(todayIso), [todayIso]);

  const [draftPrefs, setDraftPrefs] = useState<SchedulePrefs>(() =>
    cloneSchedulePrefs(initialPrefs),
  );
  const [modalMonth, setModalMonth] = useState<Date>(() =>
    startOfMonth(todayDate),
  );
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setDraftPrefs(cloneSchedulePrefs(initialPrefs));
      setModalMonth(startOfMonth(parseISO(getLocalIsoDate())));
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialPrefs]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, onClose]);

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

  const draftFuturePositiveOverrides = useMemo(
    () => draftOverridesEntries.filter(([, hours]) => hours > 0).length,
    [draftOverridesEntries],
  );

  const modalMonthDays = useMemo(() => {
    const monthStart = startOfMonth(modalMonth);
    const monthEnd = endOfMonth(modalMonth);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [modalMonth]);

  if (!isOpen) return null;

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

  const handleSave = () => {
    const sanitized: SchedulePrefs = {
      ...draftPrefs,
      weeklyHours: { ...draftPrefs.weeklyHours },
      dateOverrides: prunePastOverrides(draftPrefs.dateOverrides, todayIso),
      skippedEpisodes:
        draftPrefs.skippedEpisodes &&
        Object.keys(draftPrefs.skippedEpisodes).length > 0
          ? draftPrefs.skippedEpisodes
          : undefined,
    };
    void onSave(sanitized);
  };

  const handlePauseRoutine = () => {
    const paused: SchedulePrefs = {
      ...EMPTY_SCHEDULE_PREFS,
      maxMoviesPerDay: draftPrefs.maxMoviesPerDay,
      maxMoviesPerWeek: draftPrefs.maxMoviesPerWeek,
      episodesPerSession: draftPrefs.episodesPerSession,
      alternateMediaTypes: draftPrefs.alternateMediaTypes,
      defaultMovieMinutes: draftPrefs.defaultMovieMinutes,
      defaultEpisodeMinutes: draftPrefs.defaultEpisodeMinutes,
      weeklyHours: { ...EMPTY_SCHEDULE_PREFS.weeklyHours },
      dateOverrides: undefined,
      skippedEpisodes:
        draftPrefs.skippedEpisodes &&
        Object.keys(draftPrefs.skippedEpisodes).length > 0
          ? draftPrefs.skippedEpisodes
          : undefined,
    };
    void onSave(paused);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('calendar.routineModalTitle')}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
        {/* Sheet / Modal Header */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 sm:py-4 br-modal-header flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-br-cyan-text shrink-0" />
                <h2 className="text-base sm:text-lg font-semibold text-br-ink truncate">
                  {t('calendar.routineModalTitle')}
                </h2>
              </div>
              <p className="text-xs text-br-ink-2">
                {t('calendar.routineModalDesc')}
              </p>
            </div>
            <button
              type="button"
              aria-label={t('common.close')}
              disabled={isSaving}
              onClick={onClose}
              className="shrink-0 w-9 h-9 flex items-center justify-center rounded-xl text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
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
              <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink">
                {t('calendar.weeklySectionTitle')}
              </h3>
              <p className="text-xs text-br-ink-3">
                {t('calendar.weeklySectionDesc')}
              </p>
            </div>

            {/* Presets */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
              <span className="text-[11px] font-medium text-br-ink-3 mr-1 shrink-0">
                {t('calendar.presets')}
              </span>
              <button
                type="button"
                onClick={() => applyPreset('weekend_35')}
                className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg br-recessed hover:bg-br-cyan-soft hover:border-br-cyan-line hover:text-br-cyan-text text-[11px] text-br-ink-2 transition-colors cursor-pointer"
              >
                {t('calendar.presetWeekend35')}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('weekend_4')}
                className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg br-recessed hover:bg-br-cyan-soft hover:border-br-cyan-line hover:text-br-cyan-text text-[11px] text-br-ink-2 transition-colors cursor-pointer"
              >
                {t('calendar.presetWeekend4')}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('fri_sun')}
                className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg br-recessed hover:bg-br-cyan-soft hover:border-br-cyan-line hover:text-br-cyan-text text-[11px] text-br-ink-2 transition-colors cursor-pointer"
              >
                {t('calendar.presetFriSun')}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('daily_2')}
                className="shrink-0 min-h-8 px-2.5 py-1 rounded-lg br-recessed hover:bg-br-cyan-soft hover:border-br-cyan-line hover:text-br-cyan-text text-[11px] text-br-ink-2 transition-colors cursor-pointer"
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
                        ? 'bg-br-cyan-soft border-br-cyan-line'
                        : 'br-recessed opacity-75'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={enabled}
                      onClick={() => toggleWeekday(day.key)}
                      className={`min-h-8 min-w-12 sm:w-full px-2.5 sm:px-0 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        enabled
                          ? 'br-btn-cyan'
                          : 'bg-br-raised text-br-ink-2 hover:text-br-ink'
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
                          className="w-14 sm:w-12 min-h-8 px-1.5 py-1 br-input rounded-md text-center text-base sm:text-xs font-semibold"
                        />
                        <span className="text-[11px] text-br-ink-2">h</span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-br-ink-3 py-1 px-1">
                        {t('calendar.off')}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Reassuring info banner when 0h and no future positive overrides */}
            {draftWeeklyHours === 0 && draftFuturePositiveOverrides === 0 && (
              <div className="flex items-start gap-2.5 rounded-xl br-recessed px-3.5 py-2.5 text-xs text-br-ink-2">
                <Info className="w-4 h-4 text-br-cyan-text shrink-0 mt-0.5" />
                <span>{t('routine.zeroTimeHint')}</span>
              </div>
            )}

            {/* Pacing Limits */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-br-ink-2">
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
                  className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-xs"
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
                <span className="block text-[11px] font-medium text-br-ink-2">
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
                  className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-xs"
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
                <span className="block text-[11px] font-medium text-br-ink-2">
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
                  className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-xs"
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

            <label className="inline-flex items-center gap-2.5 text-xs text-br-ink-2 cursor-pointer min-h-9">
              <input
                type="checkbox"
                checked={draftPrefs.alternateMediaTypes}
                onChange={(e) =>
                  setDraftPrefs((p) => ({
                    ...p,
                    alternateMediaTypes: e.target.checked,
                  }))
                }
                className="w-4 h-4 rounded accent-[#22c3e6]"
              />
              {t('calendar.alternateLabel')}
            </label>
          </div>

          {/* SECTION 2: Simple One-Off Calendar (Specific Date Overrides) */}
          <div className="pt-5 border-t border-br-line-subtle space-y-3.5">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 text-br-success-text shrink-0" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink">
                  {t('calendar.oneOffSectionTitle')}
                </h3>
              </div>
              <p className="text-xs text-br-ink-3">
                {t('calendar.oneOffSectionDesc')}
              </p>
            </div>

            {/* Compact Mini-Calendar inside Routine Modal */}
            <div className="rounded-xl br-recessed p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-br-ink">
                  {formatMonthHeading(modalMonth, language)}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={t('calendar.prevMonth')}
                    onClick={() => setModalMonth((m) => subMonths(m, 1))}
                    className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('calendar.nextMonth')}
                    onClick={() => setModalMonth((m) => addMonths(m, 1))}
                    className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1">
                {weekdays.map((day) => (
                  <div
                    key={day.key}
                    className="text-center text-[10px] font-medium text-br-ink-3 py-0.5 select-none"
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
                  const isExtra = hasOverride && (overrideHours ?? 0) > 0;
                  const isSkipped = hasOverride && overrideHours === 0;
                  const isNormalRoutine = !hasOverride && baseHours > 0;

                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={isPast}
                      aria-pressed={hasOverride}
                      aria-label={formatCalendarDate(dateObj, language, true)}
                      onClick={() => toggleDateOverride(dateObj, iso)}
                      className={`relative h-9 rounded-lg flex flex-col items-center justify-center gap-0.5 text-xs transition-colors ${
                        isPast
                          ? 'text-br-ink-3/35 cursor-not-allowed'
                          : isExtra
                            ? 'bg-br-success-soft text-br-success-text border border-br-success-line font-semibold cursor-pointer hover:bg-br-success-soft-hover'
                            : isSkipped
                              ? 'bg-br-danger-soft text-br-danger-text border border-br-danger-line line-through cursor-pointer hover:bg-br-danger-soft-hover'
                              : isTodayCell
                                ? 'bg-br-red-soft text-br-red-text ring-1 ring-br-red-line font-semibold cursor-pointer hover:bg-br-red-soft-hover'
                                : inMonth
                                  ? isNormalRoutine
                                    ? 'bg-br-cyan-soft text-br-ink cursor-pointer hover:bg-br-cyan-soft-hover'
                                    : 'text-br-ink-2 cursor-pointer hover:bg-br-overlay hover:text-br-ink'
                                  : 'text-br-ink-3/50 cursor-pointer hover:bg-br-overlay/40'
                      }`}
                    >
                      <span className="leading-none">
                        {format(dateObj, 'd')}
                      </span>
                      {!isPast && (
                        <span className="h-1 flex items-center justify-center">
                          {isExtra ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-br-success" />
                          ) : isNormalRoutine ? (
                            <span className="w-1 h-1 rounded-full bg-br-cyan" />
                          ) : null}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Mini Legend */}
              <div className="pt-2 border-t border-br-line-subtle flex flex-wrap items-center gap-3 text-[10px] text-br-ink-3">
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-br-cyan" />
                  {t('calendar.oneOffLegendRoutine')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-br-success" />
                  {t('calendar.oneOffLegendExtra')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-br-danger-text" />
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
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl br-recessed text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-br-ink truncate">
                          {label}
                        </span>
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            isOff
                              ? 'bg-br-danger-soft text-br-danger-text border border-br-danger-line'
                              : baseHours === 0
                                ? 'bg-br-success-soft text-br-success-text border border-br-success-line'
                                : 'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line'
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
                            className="px-2 py-1 rounded-lg br-btn-secondary text-[11px] cursor-pointer"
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
                                const val = Number.parseFloat(e.target.value);
                                if (Number.isFinite(val) && val > 0) {
                                  setDateOverrideHours(iso, val);
                                }
                              }}
                              className="w-14 min-h-7 px-1.5 py-0.5 br-input rounded-md text-center text-xs font-semibold"
                            />
                            <span className="text-[11px] text-br-ink-2">h</span>
                            {baseHours > 0 && (
                              <button
                                type="button"
                                onClick={() => setDateOverrideHours(iso, 0)}
                                className="ml-1 px-2 py-1 rounded-lg br-btn-secondary text-[11px] cursor-pointer"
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
                          className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-br-ink-3 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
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

          {/* Optional Pause Routine Action when routine is active */}
          {hasActiveRoutine && (
            <div className="pt-3 border-t border-br-line-subtle flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={isSaving}
                onClick={handlePauseRoutine}
                className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl br-recessed hover:bg-br-overlay text-xs font-medium text-br-ink-2 hover:text-br-ink disabled:opacity-50 transition-colors cursor-pointer"
              >
                <ListOrdered className="w-3.5 h-3.5 text-br-ink-3" />
                {t('routine.pauseBtn')}
              </button>
            </div>
          )}

          {/* Modal Footer Actions */}
          <div className="pt-3 border-t border-br-line-subtle flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center justify-center sm:justify-start gap-2 text-xs text-br-ink-2">
              <span>
                {t('calendar.hoursPerWeek', { hours: draftWeeklyHours })}
              </span>
              {draftOverridesEntries.length > 0 && (
                <span className="text-br-success-text font-medium">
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
                disabled={isSaving}
                onClick={onClose}
                className="flex-1 sm:flex-none min-h-10 px-4 py-2 rounded-xl br-btn-secondary disabled:opacity-50 font-medium text-xs cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSave}
                className="flex-1 sm:flex-none min-h-10 px-4 py-2 rounded-xl br-btn-primary active:scale-[0.99] disabled:opacity-50 font-semibold text-xs cursor-pointer"
              >
                {isSaving ? t('common.saving') : t('calendar.saveRoutine')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
