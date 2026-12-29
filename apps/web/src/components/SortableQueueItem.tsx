import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  CheckCircle2,
  GripVertical,
  Pencil,
  Trash2,
} from 'lucide-react';
import { isSeriesCaughtUp, type WatchItem } from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { MediaPoster } from './MediaPoster';
import {
  dedupeProviders,
  formatEpisodeCode,
  getEpisodeStatusBadge,
} from '../lib/mediaHelpers';

interface SortableQueueItemProps {
  item: WatchItem;
  index: number;
  totalCount: number;
  isBusy: boolean;
  onMove: (itemId: string, toPosition: number) => void;
  onComplete: (item: WatchItem) => void;
  onEdit: (item: WatchItem) => void;
  onDelete: (item: WatchItem) => void;
}

export function SortableQueueItem({
  item,
  index,
  totalCount,
  isBusy,
  onMove,
  onComplete,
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
    transition,
  };

  const { t, language } = useI18n();
  const nextEp = item.mediaInfo?.nextEpisode;
  const epBadge = getEpisodeStatusBadge(nextEp?.releaseStatus, language);
  const epCode = formatEpisodeCode(nextEp);
  const providers = dedupeProviders(item.mediaInfo?.watchProviders);

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`group rounded-2xl bg-[#161922] border transition-colors p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${
        isDragging
          ? 'opacity-85 border-amber-500 shadow-2xl z-20'
          : index === 0
            ? 'border-amber-500/35'
            : 'border-zinc-800/80 hover:border-zinc-700'
      }`}
    >
      {/* Main Row: Poster + Rank + Full-width Metadata + Drag Handle */}
      <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
        {/* Drag Handle: top-right on mobile, far-left on desktop; touch-action: none ONLY on handle */}
        <button
          type="button"
          aria-label={`Drag to reorder ${item.title}`}
          style={{ touchAction: 'none' }}
          className="order-3 sm:order-1 self-start sm:self-center shrink-0 w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg text-zinc-500 hover:text-amber-400 hover:bg-zinc-800/80 active:bg-zinc-800 cursor-grab active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="w-4 h-4" />
        </button>

        {/* Poster + Rank Badge (overlaid corner badge on mobile, inline box on desktop) */}
        <div className="order-1 sm:order-2 relative shrink-0 sm:flex sm:items-center sm:gap-3">
          <div
            className={`absolute -top-1.5 -left-1.5 z-10 sm:static shrink-0 w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center text-[11px] sm:text-xs font-bold shadow-md sm:shadow-none ring-2 ring-[#161922] sm:ring-0 ${
              index === 0
                ? 'bg-amber-500 text-zinc-950'
                : 'bg-zinc-800 text-zinc-200 sm:text-zinc-300'
            }`}
          >
            {index + 1}
          </div>

          <MediaPoster
            src={item.posterUrl}
            title={item.title}
            mediaType={item.mediaType}
            year={item.year}
            size="sm"
            className="shrink-0 w-12 h-[72px] sm:w-11 sm:h-16 rounded-xl sm:rounded-lg"
          />
        </div>

        {/* Metadata */}
        <div className="order-2 sm:order-3 flex-1 min-w-0 space-y-1.5 sm:space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
            <h3 className="text-[15px] sm:text-base font-semibold text-zinc-100 leading-snug line-clamp-2 sm:line-clamp-1">
              {item.title}
            </h3>
            {item.year && (
              <span className="text-xs text-zinc-500 shrink-0">
                ({item.year})
              </span>
            )}
            {index === 0 && (
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {t('queue.active')}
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
                  : `S${String(item.seriesProgress.currentSeason).padStart(2, '0')}E${String(item.seriesProgress.currentEpisode).padStart(2, '0')}`}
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
                  className="inline-flex items-center max-w-full px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[11px] font-medium text-emerald-300/95 truncate"
                >
                  {p.providerName}
                </span>
              ))}
              {providers.length > 2 && (
                <span className="text-[11px] font-medium text-emerald-300/80 px-1">
                  +{providers.length - 2}
                </span>
              )}
            </div>
          )}

          {item.notes && (
            <p className="text-xs text-zinc-400 line-clamp-2 sm:line-clamp-1">
              {item.notes}
            </p>
          )}
        </div>
      </div>

      {/* Accessible Move & Item Actions: clean bottom toolbar on mobile, inline on desktop */}
      <div className="shrink-0 flex items-center justify-between sm:justify-end gap-2 sm:gap-1 pt-2.5 border-t border-zinc-800/70 sm:border-0 sm:pt-0">
        <div className="flex items-center gap-1.5 sm:gap-1">
          {index > 0 && (
            <>
              <button
                type="button"
                disabled={isBusy}
                aria-label={`Move ${item.title} to top`}
                title="Move to Top"
                onClick={() => onMove(item.id, 0)}
                className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-[#0d0f14] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-300 sm:text-zinc-400 hover:text-amber-300 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
              >
                <ArrowUpToLine className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={isBusy}
                aria-label={`Move ${item.title} up`}
                title="Move Up"
                onClick={() => onMove(item.id, index - 1)}
                className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-[#0d0f14] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-300 sm:text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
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
              className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-[#0d0f14] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-300 sm:text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-1">
          <button
            type="button"
            disabled={isBusy}
            aria-label={`Mark ${item.title} completed`}
            title="Complete"
            onClick={() => onComplete(item)}
            className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-emerald-500/10 sm:bg-transparent border border-emerald-500/25 sm:border-0 text-emerald-300 sm:text-zinc-400 hover:text-emerald-300 sm:hover:text-emerald-400 hover:bg-emerald-500/20 sm:hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label={`Edit ${item.title}`}
            title="Edit"
            onClick={() => onEdit(item)}
            className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-[#0d0f14] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-300 sm:text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isBusy}
            aria-label={`Delete ${item.title}`}
            title="Delete"
            onClick={() => onDelete(item)}
            className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 flex items-center justify-center rounded-xl sm:rounded-lg bg-[#0d0f14] sm:bg-transparent border border-zinc-800/80 sm:border-0 text-zinc-400 sm:text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 sm:hover:bg-zinc-800 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </li>
  );
}
