import { useEffect, useMemo, useState } from 'react';
import { format, isToday, isTomorrow, parseISO } from 'date-fns';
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
import { MediaPoster } from './MediaPoster';

interface ScheduleCalendarProps {
  teamId: string;
  activeItems: WatchItem[];
  savedPrefs?: SchedulePrefs;
  onSavePrefs: (prefs: SchedulePrefs) => Promise<void>;
  onEditItem: (item: WatchItem) => void;
}

const WEEKDAYS: Array<{ key: WeekdayKey; short: string; label: string }> = [
  { key: '1', short: 'Mon', label: 'Monday' },
  { key: '2', short: 'Tue', label: 'Tuesday' },
  { key: '3', short: 'Wed', label: 'Wednesday' },
  { key: '4', short: 'Thu', label: 'Thursday' },
  { key: '5', short: 'Fri', label: 'Friday' },
  { key: '6', short: 'Sat', label: 'Saturday' },
  { key: '0', short: 'Sun', label: 'Sunday' },
];

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function formatDayHeading(iso: string): { primary: string; badge?: string } {
  try {
    const parsed = parseISO(iso);
    const base = format(parsed, 'EEEE, MMM d');
    if (isToday(parsed)) return { primary: base, badge: 'Today' };
    if (isTomorrow(parsed)) return { primary: base, badge: 'Tomorrow' };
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

  const activeWatchDays = WEEKDAYS.filter((d) => prefs.weeklyHours[d.key] > 0);
  const totalWeeklyHours = WEEKDAYS.reduce(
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
                Watch Schedule &amp; Time Budget
              </h2>
            </div>
            <p className="text-xs text-zinc-400">
              {activeWatchDays.length > 0
                ? `${activeWatchDays.map((d) => `${d.short} (${prefs.weeklyHours[d.key]}h)`).join(', ')} · ${totalWeeklyHours}h/week`
                : 'Select at least one day of the week to build your schedule.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowConfig((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 text-xs font-medium text-zinc-200 border border-zinc-700/80 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            {showConfig ? 'Hide Routine' : 'Edit Routine'}
          </button>
        </div>

        {showConfig && (
          <div className="pt-3 border-t border-zinc-800/80 space-y-4">
            {/* Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-500 mr-1">
                Presets:
              </span>
              <button
                type="button"
                onClick={() => applyPreset('weekend_35')}
                className="px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
              >
                Sat &amp; Sun · 3.5h
              </button>
              <button
                type="button"
                onClick={() => applyPreset('weekend_4')}
                className="px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
              >
                Sat &amp; Sun · 4h
              </button>
              <button
                type="button"
                onClick={() => applyPreset('fri_sun')}
                className="px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
              >
                Fri–Sun
              </button>
              <button
                type="button"
                onClick={() => applyPreset('daily_2')}
                className="px-2.5 py-1 rounded-lg bg-[#0d0f14] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
              >
                Every day · 2h
              </button>
            </div>

            {/* Day-of-week selector + hours */}
            <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
              {WEEKDAYS.map((day) => {
                const hours = prefs.weeklyHours[day.key];
                const enabled = hours > 0;
                return (
                  <div
                    key={day.key}
                    className={`rounded-xl p-2.5 border transition-colors flex flex-col items-center gap-2 ${
                      enabled
                        ? 'bg-amber-500/10 border-amber-500/40'
                        : 'bg-[#0d0f14] border-zinc-800/80 opacity-70'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={enabled}
                      onClick={() => toggleWeekday(day.key)}
                      className={`w-full py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
                          className="w-12 px-1.5 py-1 bg-[#0d0f14] border border-zinc-700 rounded-md text-center text-xs font-semibold text-zinc-100"
                        />
                        <span className="text-[11px] text-zinc-400">h</span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-zinc-600 py-1">Off</span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Pacing Limits */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-zinc-400">
                  Max Movies / Day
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
                  className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-xs text-zinc-100"
                >
                  <option value="">Fit by hours (no cap)</option>
                  <option value="1">1 movie / day</option>
                  <option value="2">2 movies / day</option>
                  <option value="3">3 movies / day</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-zinc-400">
                  Max Movies / Week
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
                  className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-xs text-zinc-100"
                >
                  <option value="">Fit by hours (no cap)</option>
                  <option value="1">1 movie / week</option>
                  <option value="2">2 movies / week</option>
                  <option value="3">3 movies / week</option>
                  <option value="4">4 movies / week</option>
                  <option value="5">5 movies / week</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-zinc-400">
                  Episodes / Session (Series)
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
                  className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-xs text-zinc-100"
                >
                  <option value="1">1 episode / day</option>
                  <option value="2">2 episodes / day</option>
                  <option value="3">3 episodes / day</option>
                  <option value="4">4 episodes / day</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.alternateMediaTypes}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      alternateMediaTypes: e.target.checked,
                    }))
                  }
                  className="rounded border-zinc-700 bg-[#0d0f14] text-amber-500"
                />
                Alternate series episodes &amp; movies within each session
              </label>

              <div className="flex items-center gap-2.5">
                {savedNotice && (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                    <Check className="w-3.5 h-3.5" /> Synced with partner
                  </span>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Routine'}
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
            Nothing in your Watch Queue yet
          </p>
          <p className="text-xs text-zinc-400">
            Add movies or series to automatically pack them into your available
            watch days.
          </p>
        </div>
      ) : plan.days.length === 0 ? (
        <div className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-8 text-center space-y-2">
          <p className="text-sm font-medium text-zinc-200">
            No watch days enabled
          </p>
          <p className="text-xs text-zinc-400">
            Turn on at least one day of the week above (like Saturday &amp;
            Sunday) to generate your calendar.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-xs font-medium text-zinc-400">
              Upcoming Calendar · {plan.totalScheduledSlots} planned sessions (
              {formatMinutes(plan.totalScheduledMinutes)})
            </span>
            {plan.unscheduledCount > 0 && (
              <span className="text-xs text-amber-300/90">
                +{plan.unscheduledCount} movie(s) beyond 6-week window
              </span>
            )}
          </div>

          <ol className="space-y-3">
            {plan.days.map((day) => {
              const heading = formatDayHeading(day.date);
              const fillPct = Math.min(
                100,
                Math.round((day.usedMinutes / day.capacityMinutes) * 100),
              );

              return (
                <li
                  key={day.date}
                  className={`rounded-2xl bg-[#161922] border p-4 space-y-3 ${
                    heading.badge === 'Today'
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
                        {heading.badge && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                              heading.badge === 'Today'
                                ? 'bg-amber-500 text-zinc-950'
                                : 'bg-zinc-800 text-amber-300 border border-zinc-700'
                            }`}
                          >
                            {heading.badge}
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
                            ({formatMinutes(day.remainingMinutes)} free)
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
                      Open watch window — add more titles or wait for new
                      episodes.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {day.slots.map((slot) => (
                        <li
                          key={slot.slotKey}
                          className="p-2.5 rounded-xl bg-[#0d0f14] border border-zinc-800/80 flex items-center gap-3"
                        >
                          <MediaPoster
                            src={slot.item.posterUrl}
                            title={slot.item.title}
                            mediaType={slot.mediaType}
                            year={slot.item.year}
                            size="sm"
                            className="shrink-0 w-10 h-14 rounded-lg"
                          />

                          <div className="flex-1 min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-zinc-100 truncate">
                                {slot.item.title}
                              </span>
                              {slot.episodePointer && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 text-[10px] font-semibold">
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
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                                  <Sparkles className="w-2.5 h-2.5" /> New Ep
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-xs text-zinc-400">
                              <span className="inline-flex items-center gap-1 capitalize">
                                {slot.mediaType === 'series' ? (
                                  <Tv className="w-3 h-3 text-indigo-400" />
                                ) : (
                                  <Film className="w-3 h-3 text-amber-400" />
                                )}
                                {slot.mediaType}
                              </span>
                              <span>·</span>
                              <span>~{formatMinutes(slot.estimatedMinutes)}</span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => onEditItem(slot.item)}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-[11px] font-medium text-zinc-300 cursor-pointer"
                          >
                            Details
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
