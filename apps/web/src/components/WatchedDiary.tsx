import { isToday, isYesterday, parseISO } from 'date-fns';
import {
  BookOpenCheck,
  Calendar,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import type { WatchItem } from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { formatCalendarDate, type ResolvedLanguage } from '../lib/i18n';
import { MediaPoster } from './MediaPoster';

interface WatchedDiaryProps {
  items: WatchItem[];
  isBusy: boolean;
  onReopen: (item: WatchItem) => void;
  onEdit: (item: WatchItem) => void;
  onDelete: (item: WatchItem) => void;
}

function getItemDateKey(item: WatchItem): string {
  const raw = item.completedAt ?? item.updatedAt;
  if (!raw) return '0000-00-00';
  return raw.slice(0, 10);
}

function formatCalendarDayHeader(
  dateKey: string,
  lang: ResolvedLanguage,
  fallbackLabel: string,
): {
  label: string;
  badgeType?: 'today' | 'yesterday';
} {
  if (dateKey === '0000-00-00') return { label: fallbackLabel };
  try {
    const parsed = parseISO(dateKey);
    const formatted = formatCalendarDate(parsed, lang, true);
    if (isToday(parsed)) return { label: formatted, badgeType: 'today' };
    if (isYesterday(parsed))
      return { label: formatted, badgeType: 'yesterday' };
    return { label: formatted };
  } catch {
    return { label: dateKey };
  }
}

export function WatchedDiary({
  items,
  isBusy,
  onReopen,
  onEdit,
  onDelete,
}: WatchedDiaryProps) {
  const { t, language } = useI18n();

  if (items.length === 0) {
    return (
      <section className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-10 text-center space-y-3">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-zinc-800 text-zinc-400">
          <BookOpenCheck className="w-6 h-6" />
        </div>
        <h2 className="text-base font-semibold text-zinc-100">
          {t('diary.emptyTitle')}
        </h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto">
          {t('diary.emptyDesc')}
        </p>
      </section>
    );
  }

  // Sort most recent -> oldest (today at the top) and group by calendar day
  const sorted = [...items].sort((a, b) => {
    const da = a.completedAt ?? a.updatedAt ?? '';
    const db = b.completedAt ?? b.updatedAt ?? '';
    return db.localeCompare(da);
  });

  const groups: Array<{ dateKey: string; entries: WatchItem[] }> = [];
  for (const item of sorted) {
    const dateKey = getItemDateKey(item);
    const last = groups[groups.length - 1];
    if (last && last.dateKey === dateKey) {
      last.entries.push(item);
    } else {
      groups.push({ dateKey, entries: [item] });
    }
  }

  return (
    <section aria-label="Watched Diary" className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BookOpenCheck className="w-4 h-4 text-emerald-400" />
          <h2 className="text-base font-semibold text-zinc-100">
            {t('diary.title', { count: items.length })}
          </h2>
        </div>
        <span className="text-xs text-zinc-500">{t('diary.newestFirst')}</span>
      </div>

      <div className="space-y-5">
        {groups.map((group) => {
          const header = formatCalendarDayHeader(
            group.dateKey,
            language,
            t('diary.recentlyWatched'),
          );
          const badgeLabel =
            header.badgeType === 'today'
              ? t('common.today')
              : header.badgeType === 'yesterday'
                ? t('common.yesterday')
                : undefined;
          return (
            <div key={group.dateKey} className="space-y-2.5">
              <div className="flex items-center gap-2 px-1">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  {header.label}
                </h3>
                {badgeLabel && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                      header.badgeType === 'today'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'bg-zinc-800 text-zinc-300'
                    }`}
                  >
                    {badgeLabel}
                  </span>
                )}
              </div>

              <ul className="space-y-2.5">
                {group.entries.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-2xl bg-[#161922] border border-zinc-800/80 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-start gap-3"
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <MediaPoster
                        src={item.posterUrl}
                        title={item.title}
                        mediaType={item.mediaType}
                        year={item.year}
                        size="md"
                        className="shrink-0 w-12 h-[72px] rounded-xl sm:rounded-lg"
                      />

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <h4 className="text-[15px] sm:text-base font-semibold text-zinc-100 leading-snug">
                            {item.title}
                          </h4>
                          {item.year && (
                            <span className="text-xs text-zinc-500">
                              ({item.year})
                            </span>
                          )}
                          {item.rating !== undefined && item.rating !== null && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs font-medium">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              {item.rating}/10
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-zinc-400">
                          {item.mediaType === 'series'
                            ? t('common.series')
                            : t('common.movie')}
                          {item.mediaType === 'series' && item.seriesProgress
                            ? ` · S${String(item.seriesProgress.currentSeason).padStart(2, '0')}E${String(item.seriesProgress.currentEpisode).padStart(2, '0')}`
                            : ''}
                        </p>

                        {item.notes && (
                          <p className="text-xs text-zinc-300 bg-[#0d0f14] border border-zinc-800/80 rounded-lg px-3 py-2 leading-relaxed">
                            {item.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center justify-end gap-1.5 sm:gap-1 pt-2.5 border-t border-zinc-800/70 sm:border-0 sm:pt-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onReopen(item)}
                        title="Reopen to Queue"
                        className="min-h-9 sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-xs font-medium text-amber-300 border border-zinc-700 disabled:opacity-40 transition-all cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t('diary.reopen')}</span>
                      </button>

                      <button
                        type="button"
                        aria-label={`Edit ${item.title}`}
                        onClick={() => onEdit(item)}
                        className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-[#0d0f14] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-300 sm:text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Delete ${item.title}`}
                        onClick={() => onDelete(item)}
                        className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-[#0d0f14] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-400 sm:text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 sm:hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
