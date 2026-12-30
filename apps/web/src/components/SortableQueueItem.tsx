import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { isToday, isTomorrow, parseISO } from 'date-fns';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  CalendarDays,
  CheckCircle2,
  Film,
  GripVertical,
  Pencil,
  Trash2,
  Tv,
} from 'lucide-react';
import {
  formatEpisodeCode as formatEpPointerCode,
  isSeriesCaughtUp,
  stepSeriesEpisode,
  type FirstScheduledSlotInfo,
  type WatchItem,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { formatShortCalendarDate, type ResolvedLanguage } from '../lib/i18n';
import { MediaPoster } from './MediaPoster';
import {
  dedupeProviders,
  formatEpisodeCode,
  getEpisodeStatusBadge,
} from '../lib/mediaHelpers';

export interface SortableQueueItemProps {
  item: WatchItem;
  index: number;
  totalCount: number;
  isBusy: boolean;
  variant?: 'full' | 'sidebar';
  scheduleInfo?: FirstScheduledSlotInfo;
  hasActiveRoutine?: boolean;
  isHovered?: boolean;
  onHoverItem?: (itemId: string | null) => void;
  onMove: (itemId: string, toPosition: number) => void;
  onComplete: (item: WatchItem) => void;
  onOpenDetail?: (item: WatchItem) => void;
  onQuickStepEpisode?: (item: WatchItem) => void;
  onEdit: (item: WatchItem) => void;
  onDelete: (item: WatchItem) => void;
}

function formatSchedulePillLabel(
  isoDate: string,
  lang: ResolvedLanguage,
  todayLabel: string,
  tomorrowLabel: string,
): string {
  try {
    const parsed = parseISO(isoDate);
    if (isToday(parsed)) return todayLabel;
    if (isTomorrow(parsed)) return tomorrowLabel;
    return formatShortCalendarDate(parsed, lang);
  } catch {
    return isoDate;
  }
}

export function SortableQueueItem({
  item,
  index,
  totalCount,
  isBusy,
  variant = 'full',
  scheduleInfo,
  hasActiveRoutine = false,
  isHovered = false,
  onHoverItem,
  onMove,
  onComplete,
  onOpenDetail,
  onQuickStepEpisode,
  onEdit,
  onDelete,
}: SortableQueueItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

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

  const { t, language } = useI18n();
  const nextEp = item.mediaInfo?.nextEpisode;
  const epBadge = getEpisodeStatusBadge(nextEp?.releaseStatus, language);
  const epCode = formatEpisodeCode(nextEp);
  const providers = dedupeProviders(item.mediaInfo?.watchProviders);

  const forwardStep =
    item.mediaType === 'series'
      ? stepSeriesEpisode(item.seriesProgress, 1, nextEp)
      : null;

  const effectiveScheduledIso =
    scheduleInfo?.isoDate ?? item.scheduledDate ?? null;

  const schedulePillText = effectiveScheduledIso
    ? formatSchedulePillLabel(
        effectiveScheduledIso,
        language,
        t('common.today'),
        t('common.tomorrow'),
      )
    : hasActiveRoutine
      ? t('queue.scheduledWaiting')
      : null;

  const scheduledEpCode = scheduleInfo?.slot.episodePointer
    ? formatEpPointerCode(
        scheduleInfo.slot.episodePointer.season,
        scheduleInfo.slot.episodePointer.episode,
      )
    : null;

  if (variant === 'sidebar') {
    const progressShort =
      item.mediaType === 'series'
        ? item.seriesProgress && item.seriesProgress.currentEpisode > 0
          ? formatEpPointerCode(
              item.seriesProgress.currentSeason,
              item.seriesProgress.currentEpisode,
            )
          : 'S01E00'
        : item.movieProgress?.totalMinutes
          ? `${item.movieProgress.totalMinutes}m`
          : null;

    return (
      <li
        ref={setNodeRef}
        style={style}
        onMouseEnter={() => onHoverItem?.(item.id)}
        onMouseLeave={() => onHoverItem?.(null)}
        className={`group rounded-xl br-recessed br-recessed-hover p-2 flex items-center gap-2 ${
          isDragging
            ? 'opacity-85 border-br-cyan/60 shadow-xl z-20'
            : isHovered
              ? 'br-card-active'
              : index === 0
                ? 'border-br-red-line'
                : ''
        }`}
      >
        <button
          type="button"
          aria-label={`Drag to reorder ${item.title}`}
          style={{ touchAction: 'none' }}
          className="shrink-0 p-1 rounded-md text-br-ink-3 hover:text-br-cyan-text hover:bg-br-overlay cursor-grab active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>

        {/* Mini Poster + Corner Rank Badge */}
        {onOpenDetail ? (
          <button
            type="button"
            onClick={() => onOpenDetail(item)}
            aria-label={t('calendar.openDetailsHint', { title: item.title })}
            className="relative shrink-0 rounded-md br-focus cursor-pointer"
          >
            <span
              className={`absolute -top-1 -left-1 z-10 min-w-4 h-4 px-1 rounded flex items-center justify-center text-[9px] font-bold ring-1 ring-br-void ${
                index === 0
                  ? 'bg-br-red text-white'
                  : 'bg-br-overlay text-br-ink'
              }`}
            >
              {index + 1}
            </span>
            <MediaPoster
              src={item.posterUrl}
              title={item.title}
              mediaType={item.mediaType}
              year={item.year}
              size="sm"
              className="w-8 h-11 rounded-md"
            />
          </button>
        ) : (
          <div className="relative shrink-0">
            <span
              className={`absolute -top-1 -left-1 z-10 min-w-4 h-4 px-1 rounded flex items-center justify-center text-[9px] font-bold ring-1 ring-br-void ${
                index === 0
                  ? 'bg-br-red text-white'
                  : 'bg-br-overlay text-br-ink'
              }`}
            >
              {index + 1}
            </span>
            <MediaPoster
              src={item.posterUrl}
              title={item.title}
              mediaType={item.mediaType}
              year={item.year}
              size="sm"
              className="w-8 h-11 rounded-md"
            />
          </div>
        )}

        {/* 2-line Truncated Info */}
        <div className="flex-1 min-w-0 space-y-0.5">
          {onOpenDetail ? (
            <button
              type="button"
              onClick={() => onOpenDetail(item)}
              className="block w-full text-left text-xs font-semibold text-br-ink hover:text-br-cyan-text truncate transition-colors cursor-pointer"
            >
              {item.title}
            </button>
          ) : (
            <div className="text-xs font-semibold text-br-ink truncate">
              {item.title}
            </div>
          )}

          <div className="flex items-center gap-1.5 text-[10px] text-br-ink-2 min-w-0">
            {item.mediaType === 'series' ? (
              <Tv className="w-3 h-3 text-br-cyan-text shrink-0" />
            ) : (
              <Film className="w-3 h-3 text-br-red-text shrink-0" />
            )}
            {progressShort && (
              <span className="shrink-0 text-br-ink-2">{progressShort}</span>
            )}
            {schedulePillText && (
              <span
                className={`truncate px-1.5 py-0.2 rounded font-medium ${
                  effectiveScheduledIso
                    ? 'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line'
                    : 'bg-br-raised text-br-ink-3 border border-br-line-subtle'
                }`}
              >
                {schedulePillText}
              </span>
            )}
          </div>
        </div>

        {/* Compact Up/Down Reorder Controls */}
        <div className="shrink-0 flex flex-col gap-0.5">
          <button
            type="button"
            disabled={isBusy || index === 0}
            aria-label={`Move ${item.title} up`}
            title="Move Up"
            onClick={() => onMove(item.id, index - 1)}
            className="w-6 h-5 flex items-center justify-center rounded text-br-ink-2 hover:text-br-ink hover:bg-br-overlay disabled:opacity-25 cursor-pointer"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={isBusy || index >= totalCount - 1}
            aria-label={`Move ${item.title} down`}
            title="Move Down"
            onClick={() => onMove(item.id, index + 1)}
            className="w-6 h-5 flex items-center justify-center rounded text-br-ink-2 hover:text-br-ink hover:bg-br-overlay disabled:opacity-25 cursor-pointer"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
        </div>
      </li>
    );
  }

  return (
    <li
      ref={setNodeRef}
      style={style}
      onMouseEnter={() => onHoverItem?.(item.id)}
      onMouseLeave={() => onHoverItem?.(null)}
      className={`group rounded-2xl br-card p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${
        isDragging
          ? 'opacity-85 border-br-cyan/60 shadow-2xl z-20'
          : isHovered
            ? 'br-card-active'
            : index === 0
              ? 'border-br-red-line'
              : ''
      }`}
    >
      {/* Main Row: Poster + Rank + Full-width Metadata + Drag Handle */}
      <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
        {/* Drag Handle: top-right on mobile, far-left on desktop; touch-action: none ONLY on handle */}
        <button
          type="button"
          aria-label={`Drag to reorder ${item.title}`}
          style={{ touchAction: 'none' }}
          className="order-3 sm:order-1 self-start sm:self-center shrink-0 w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg text-br-ink-3 hover:text-br-cyan-text hover:bg-br-overlay active:bg-br-overlay cursor-grab active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="w-4 h-4" />
        </button>

        {/* Poster + Rank Badge (overlaid corner badge on mobile, inline box on desktop) */}
        <div className="order-1 sm:order-2 relative shrink-0 sm:flex sm:items-center sm:gap-3">
          <div
            className={`absolute -top-1.5 -left-1.5 z-10 sm:static shrink-0 w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center text-[11px] sm:text-xs font-bold shadow-md sm:shadow-none ring-2 ring-br-surface sm:ring-0 ${
              index === 0
                ? 'bg-br-red text-white shadow-[0_2px_10px_-2px_rgba(204,30,44,0.6)]'
                : 'bg-br-overlay text-br-ink border border-br-line'
            }`}
          >
            {index + 1}
          </div>

          {onOpenDetail ? (
            <button
              type="button"
              onClick={() => onOpenDetail(item)}
              aria-label={t('calendar.openDetailsHint', { title: item.title })}
              className="rounded-xl sm:rounded-lg br-focus group/poster cursor-pointer"
            >
              <MediaPoster
                src={item.posterUrl}
                title={item.title}
                mediaType={item.mediaType}
                year={item.year}
                size="sm"
                className="shrink-0 w-12 h-[72px] sm:w-11 sm:h-16 rounded-xl sm:rounded-lg group-hover/poster:brightness-110 transition-[filter]"
              />
            </button>
          ) : (
            <MediaPoster
              src={item.posterUrl}
              title={item.title}
              mediaType={item.mediaType}
              year={item.year}
              size="sm"
              className="shrink-0 w-12 h-[72px] sm:w-11 sm:h-16 rounded-xl sm:rounded-lg"
            />
          )}
        </div>

        {/* Metadata */}
        <div className="order-2 sm:order-3 flex-1 min-w-0 space-y-1.5 sm:space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
            {onOpenDetail ? (
              <button
                type="button"
                onClick={() => onOpenDetail(item)}
                className="text-left text-[15px] sm:text-base font-semibold text-br-ink hover:text-br-cyan-text leading-snug line-clamp-2 sm:line-clamp-1 transition-colors cursor-pointer"
              >
                {item.title}
              </button>
            ) : (
              <h3 className="text-[15px] sm:text-base font-semibold text-br-ink leading-snug line-clamp-2 sm:line-clamp-1">
                {item.title}
              </h3>
            )}
            {item.year && (
              <span className="text-xs text-br-ink-3 shrink-0">
                ({item.year})
              </span>
            )}
            {index === 0 && (
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-br-red-soft text-br-red-text border border-br-red-line">
                {t('queue.active')}
              </span>
            )}
            {schedulePillText && (
              <span
                className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  effectiveScheduledIso
                    ? 'bg-br-cyan-soft text-br-cyan-text border-br-cyan-line'
                    : 'bg-br-raised text-br-ink-3 border-br-line-subtle'
                }`}
              >
                <CalendarDays className="w-2.5 h-2.5 shrink-0" />
                {schedulePillText}
                {scheduledEpCode ? ` · ${scheduledEpCode}` : ''}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-br-ink-2">
            <span className="inline-flex items-center gap-1">
              {item.mediaType === 'series' ? (
                <Tv className="w-3 h-3 text-br-cyan-text" />
              ) : (
                <Film className="w-3 h-3 text-br-red-text" />
              )}
              {item.mediaType === 'series'
                ? t('common.series')
                : t('common.movie')}
            </span>

            {item.mediaType === 'series' && item.seriesProgress && (
              <span>
                ·{' '}
                {item.seriesProgress.currentEpisode === 0
                  ? t('upnext.notStarted')
                  : formatEpPointerCode(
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
                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap ${epBadge.className}`}
              >
                {epBadge.label}
                {epCode ? ` ${epCode}` : ''}
              </span>
            )}
          </div>

          {providers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              {providers.slice(0, 2).map((p) => (
                <span
                  key={`${p.shortName}-${p.monetizationType}`}
                  className="inline-flex items-center max-w-full px-2 py-0.5 rounded-md bg-br-success-soft border border-br-success-line text-[11px] font-medium text-br-success-text truncate"
                >
                  {p.providerName}
                </span>
              ))}
              {providers.length > 2 && (
                <span className="text-[11px] font-medium text-br-success-text/80 px-1">
                  +{providers.length - 2}
                </span>
              )}
            </div>
          )}

          {item.notes && (
            <p className="text-xs text-br-ink-2 line-clamp-2 sm:line-clamp-1">
              {item.notes}
            </p>
          )}
        </div>
      </div>

      {/* Accessible Move & Item Actions: clean bottom toolbar on mobile, inline on desktop */}
      <div className="shrink-0 flex items-center justify-between sm:justify-end gap-2 sm:gap-1 pt-2.5 border-t border-br-line-subtle sm:border-0 sm:pt-0">
        <div className="flex items-center gap-1.5 sm:gap-1">
          {index > 0 && (
            <>
              <button
                type="button"
                disabled={isBusy}
                aria-label={`Move ${item.title} to top`}
                title="Move to Top"
                onClick={() => onMove(item.id, 0)}
                className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-br-base sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-cyan-text hover:bg-br-overlay active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
              >
                <ArrowUpToLine className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={isBusy}
                aria-label={`Move ${item.title} up`}
                title="Move Up"
                onClick={() => onMove(item.id, index - 1)}
                className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-br-base sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </>
          )}

          {index < totalCount - 1 && (
            <button
              type="button"
              disabled={isBusy}
              aria-label={`Move ${item.title} down`}
              title="Move Down"
              onClick={() => onMove(item.id, index + 1)}
              className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-br-base sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-1">
          {item.mediaType === 'series' &&
            onQuickStepEpisode &&
            forwardStep &&
            !forwardStep.blocked && (
              <button
                type="button"
                disabled={isBusy}
                aria-label={`+1 Ep (${item.title})`}
                title={`+1 Ep (${formatEpPointerCode(forwardStep.progress.currentSeason, forwardStep.progress.currentEpisode)})`}
                onClick={() => onQuickStepEpisode(item)}
                className="h-9 sm:h-7 px-2.5 sm:px-2 flex items-center justify-center rounded-xl sm:rounded-lg bg-br-cyan-soft hover:bg-br-cyan-soft-hover border border-br-cyan-line text-xs font-semibold text-br-cyan-text active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
              >
                +1 Ep
              </button>
            )}

          <button
            type="button"
            disabled={isBusy}
            aria-label={`Mark ${item.title} completed`}
            title="Complete"
            onClick={() => onComplete(item)}
            className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-br-success-soft sm:bg-transparent border border-br-success-line sm:border-0 text-br-success-text sm:text-br-ink-2 hover:text-br-success-text hover:bg-br-success-soft-hover sm:hover:bg-br-overlay active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label={`Edit ${item.title}`}
            title={t('common.edit')}
            onClick={() => onEdit(item)}
            className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-br-base sm:bg-transparent border border-br-line sm:border-0 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay active:scale-95 transition-all cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isBusy}
            aria-label={`Delete ${item.title}`}
            title={t('common.delete')}
            onClick={() => onDelete(item)}
            className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-br-base sm:bg-transparent border border-br-line sm:border-0 text-br-ink-3 hover:text-br-danger-text hover:bg-br-danger-soft active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </li>
  );
}
