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
      className={`group rounded-2xl bg-[#161922] border transition-colors p-3.5 sm:p-4 flex items-center gap-3 ${
        isDragging
          ? 'opacity-80 border-amber-500 shadow-2xl z-20'
          : index === 0
            ? 'border-amber-500/35'
            : 'border-zinc-800/80 hover:border-zinc-700'
      }`}
    >
      {/* Drag Handle: touch-action: none ONLY on handle */}
      <button
        type="button"
        aria-label={`Drag to reorder ${item.title}`}
        style={{ touchAction: 'none' }}
        className="shrink-0 p-1.5 rounded-lg text-zinc-500 hover:text-amber-400 hover:bg-zinc-800/80 cursor-grab active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="w-4 h-4" />
      </button>

      {/* Rank */}
      <div
        className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold ${
          index === 0
            ? 'bg-amber-500 text-zinc-950'
            : 'bg-zinc-800 text-zinc-300'
        }`}
      >
        {index + 1}
      </div>

      {/* Poster thumb */}
      <MediaPoster
        src={item.posterUrl}
        title={item.title}
        mediaType={item.mediaType}
        year={item.year}
        size="sm"
        className="shrink-0 w-11 h-16 rounded-lg hidden xs:block sm:block"
      />

      {/* Metadata */}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-sm sm:text-base font-semibold text-zinc-100 truncate">
            {item.title}
          </h3>
          {item.year && (
            <span className="text-xs text-zinc-500">({item.year})</span>
          )}
          {index === 0 && (
            <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
              {t('queue.active')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
          <span>
            {item.mediaType === 'series' ? t('common.series') : t('common.movie')}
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
              className={`inline-flex items-center px-1.5 py-0.2 rounded text-[11px] font-medium ${epBadge.className}`}
            >
              {epBadge.label}
              {epCode ? ` ${epCode}` : ''}
            </span>
          )}

          {providers.length > 0 && (
            <span className="text-emerald-300/90">
              · {providers.slice(0, 2).map((p) => p.providerName).join(', ')}
              {providers.length > 2 ? ` +${providers.length - 2}` : ''}
            </span>
          )}
        </div>

        {item.notes && (
          <p className="text-xs text-zinc-400 truncate">{item.notes}</p>
        )}
      </div>

      {/* Accessible Move & Item Actions */}
      <div className="shrink-0 flex items-center gap-1">
        {index > 0 && (
          <>
            <button
              type="button"
              disabled={isBusy}
              aria-label={`Move ${item.title} to top`}
              title="Move to Top"
              onClick={() => onMove(item.id, 0)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-amber-300 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
            >
              <ArrowUpToLine className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBusy}
              aria-label={`Move ${item.title} up`}
              title="Move Up"
              onClick={() => onMove(item.id, index - 1)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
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
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          disabled={isBusy}
          aria-label={`Mark ${item.title} completed`}
          title="Complete"
          onClick={() => onComplete(item)}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label={`Edit ${item.title}`}
          title="Edit"
          onClick={() => onEdit(item)}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
        >
          <Pencil className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={isBusy}
          aria-label={`Delete ${item.title}`}
          title="Delete"
          onClick={() => onDelete(item)}
          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </li>
  );
}
