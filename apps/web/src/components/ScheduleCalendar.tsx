import { useEffect, useMemo, useState } from 'react';
import { isToday, isTomorrow, parseISO } from 'date-fns';
import {
  CalendarDays,
  Check,
  Clock,
  Film,
  SlidersHorizontal,
  Sparkles,
  Tv,
} from 'lucide-react';
import {
  buildWatchSchedule,
  DEFAULT_SCHEDULE_PREFS,
  getLocalIsoDate,
  type SchedulePrefs,
  type WatchItem,
  type WeekdayKey,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import {
  formatCalendarDate,
  getWeekdayLabels,
  type ResolvedLanguage,
} from '../lib/i18n';
import { MediaPoster } from './MediaPoster';

interface ScheduleCalendarProps {
  teamId: string;
  activeItems: WatchItem[];
  savedPrefs?: SchedulePrefs;
  onSavePrefs: (prefs: SchedulePrefs) => Promise<void>;
  onEditItem: (item: WatchItem) => void;
}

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

export function ScheduleCalendar({
  activeItems,
  savedPrefs,
  onSavePrefs,
  onEditItem,
}: ScheduleCalendarProps) {
  const { t, language } = useI18n();
  const weekdayMap = getWeekdayLabels(language);
  const weekdays = WEEKDAY_ORDER.map((key) => ({
    key,
    ...weekdayMap[key],
  }));

  const [prefs, setPrefs] = useState<SchedulePrefs>(
    savedPrefs ?? DEFAULT_SCHEDULE_PREFS,
  );
  const [showConfig, setShowConfig] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (savedPrefs) {
      setPrefs(savedPrefs);
    }
  }, [savedPrefs]);

  const todayIso = getLocalIsoDate();

  const plan = useMemo(
    () =>
      buildWatchSchedule({
        activeItems,
        prefs,
        startDate: todayIso,
        horizonDays: 42,
      }),
    [activeItems, prefs, todayIso],
  );

  const activeWatchDays = weekdays.filter((d) => prefs.weeklyHours[d.key] > 0);
  const totalWeeklyHours = weekdays.reduce(
    (sum, d) => sum + prefs.weeklyHours[d.key],
    0,
  );

  const toggleWeekday = (key: WeekdayKey) => {
    setPrefs((prev) => ({
      ...prev,
      weeklyHours: {
        ...prev.weeklyHours,
        [key]: prev.weeklyHours[key] > 0 ? 0 : 3.5,
      },
    }));
  };

  const setDayHours = (key: WeekdayKey, hours: number) => {
    const clamped = Math.max(0, Math.min(16, Math.round(hours * 2) / 2));
    setPrefs((prev) => ({
      ...prev,
      weeklyHours: {
        ...prev.weeklyHours,
        [key]: clamped,
      },
    }));
  };

  const applyPreset = (
    preset: 'weekend_35' | 'weekend_4' | 'fri_sun' | 'daily_2',
  ) => {
    if (preset === 'weekend_35') {
      setPrefs((p) => ({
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
      setPrefs((p) => ({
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
      setPrefs((p) => ({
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
      setPrefs((p) => ({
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

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSavePrefs(prefs);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="Watch Schedule Calendar" className="space-y-5">
      {/* Header & Routine Toggle */}
      <div className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-amber-400" />
              <h2 className="text-base font-semibold text-zinc-100">
                {t('calendar.title')}
              </h2>
            </div>
            <p className="text-xs text-zinc-400">
              {activeWatchDays.length > 0
                ? `${activeWatchDays.map((d) => `${d.short} (${prefs.weeklyHours[d.key]}h)`).join(', ')} · ${t('calendar.hoursPerWeek', { hours: totalWeeklyHours })}`
                : t('calendar.selectDayHint')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowConfig((s) => !s)}
            className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 text-xs font-medium text-zinc-200 border border-zinc-700/80 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            {showConfig ? t('calendar.hideRoutine') : t('calendar.editRoutine')}
          </button>
        </div>

        {showConfig && (
          <div className="pt-3 border-t border-zinc-800/80 space-y-4">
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
                const hours = prefs.weeklyHours[day.key];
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
                  value={prefs.maxMoviesPerDay ?? ''}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      maxMoviesPerDay: e.target.value
                        ? Number(e.target.value)
                        : null,
                    }))
                  }
                  className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100"
                >
                  <option value="">{t('calendar.fitByHours')}</option>
                  <option value="1">{t('calendar.moviesPerDay', { n: 1 })}</option>
                  <option value="2">{t('calendar.moviesPerDay', { n: 2 })}</option>
                  <option value="3">{t('calendar.moviesPerDay', { n: 3 })}</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-zinc-400">
                  {t('calendar.maxMoviesWeek')}
                </span>
                <select
                  aria-label="Max Movies per Week"
                  value={prefs.maxMoviesPerWeek ?? ''}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      maxMoviesPerWeek: e.target.value
                        ? Number(e.target.value)
                        : null,
                    }))
                  }
                  className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100"
                >
                  <option value="">{t('calendar.fitByHours')}</option>
                  <option value="1">{t('calendar.moviesPerWeek', { n: 1 })}</option>
                  <option value="2">{t('calendar.moviesPerWeek', { n: 2 })}</option>
                  <option value="3">{t('calendar.moviesPerWeek', { n: 3 })}</option>
                  <option value="4">{t('calendar.moviesPerWeek', { n: 4 })}</option>
                  <option value="5">{t('calendar.moviesPerWeek', { n: 5 })}</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-zinc-400">
                  {t('calendar.epsPerSession')}
                </span>
                <select
                  aria-label="Episodes per Session"
                  value={prefs.episodesPerSession}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      episodesPerSession: Number(e.target.value) || 1,
                    }))
                  }
                  className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100"
                >
                  <option value="1">{t('calendar.epsPerDay', { n: 1 })}</option>
                  <option value="2">{t('calendar.epsPerDay', { n: 2 })}</option>
                  <option value="3">{t('calendar.epsPerDay', { n: 3 })}</option>
                  <option value="4">{t('calendar.epsPerDay', { n: 4 })}</option>
                </select>
              </label>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer min-h-9">
                <input
                  type="checkbox"
                  checked={prefs.alternateMediaTypes}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      alternateMediaTypes: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-zinc-700 bg-[#0d0f14] text-amber-500"
                />
                {t('calendar.alternateLabel')}
              </label>

              <div className="flex flex-wrap items-center gap-2.5">
                {savedNotice && (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                    <Check className="w-3.5 h-3.5" /> {t('calendar.syncedPartner')}
                  </span>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="w-full sm:w-auto min-h-10 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-all cursor-pointer"
                >
                  {saving ? t('common.saving') : t('calendar.saveRoutine')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Planned Timeline */}
      {activeItems.length === 0 ? (
        <div className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-8 text-center space-y-2">
          <p className="text-sm font-medium text-zinc-200">
            {t('calendar.emptyQueueTitle')}
          </p>
          <p className="text-xs text-zinc-400">
            {t('calendar.emptyQueueDesc')}
          </p>
        </div>
      ) : plan.days.length === 0 ? (
        <div className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-8 text-center space-y-2">
          <p className="text-sm font-medium text-zinc-200">
            {t('calendar.noDaysTitle')}
          </p>
          <p className="text-xs text-zinc-400">
            {t('calendar.noDaysDesc')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-xs font-medium text-zinc-400">
              {t('calendar.upcomingSummary', {
                count: plan.totalScheduledSlots,
                duration: formatMinutes(plan.totalScheduledMinutes),
              })}
            </span>
            {plan.unscheduledCount > 0 && (
              <span className="text-xs text-amber-300/90">
                {t('calendar.beyondWindow', { count: plan.unscheduledCount })}
              </span>
            )}
          </div>

          <ol className="space-y-3">
            {plan.days.map((day) => {
              const heading = formatDayHeading(day.date, language);
              const badgeLabel =
                heading.badgeType === 'today'
                  ? t('common.today')
                  : heading.badgeType === 'tomorrow'
                    ? t('common.tomorrow')
                    : undefined;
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
                      : 'border-zinc-800/80'
                  }`}
                >
                  {/* Day Header + Time Capacity Bar */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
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
                      </div>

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
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden">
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

                  {/* Slots */}
                  {day.slots.length === 0 ? (
                    <p className="text-xs text-zinc-500 italic">
                      {t('calendar.openWindow')}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {day.slots.map((slot) => (
                        <li
                          key={slot.slotKey}
                          className="p-2.5 sm:p-3 rounded-xl bg-[#0d0f14] border border-zinc-800/80 flex items-center gap-3"
                        >
                          <MediaPoster
                            src={slot.item.posterUrl}
                            title={slot.item.title}
                            mediaType={slot.mediaType}
                            year={slot.item.year}
                            size="sm"
                            className="shrink-0 w-10 h-14 rounded-lg"
                          />

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-zinc-100 leading-snug line-clamp-2 sm:line-clamp-1">
                                {slot.item.title}
                              </span>
                              {slot.episodePointer && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 text-[10px] font-semibold">
                                  S
                                  {String(slot.episodePointer.season).padStart(
                                    2,
                                    '0',
                                  )}
                                  E
                                  {String(slot.episodePointer.episode).padStart(
                                    2,
                                    '0',
                                  )}
                                </span>
                              )}
                              {slot.isNewReleaseDate && (
                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                                  <Sparkles className="w-2.5 h-2.5" />{' '}
                                  {t('calendar.newEp')}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-xs text-zinc-400">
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
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => onEditItem(slot.item)}
                            className="shrink-0 min-h-9 px-3 py-1.5 rounded-xl sm:rounded-lg bg-zinc-800/80 hover:bg-zinc-700 active:scale-95 text-[11px] font-medium text-zinc-200 transition-all cursor-pointer"
                          >
                            {t('common.details')}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
