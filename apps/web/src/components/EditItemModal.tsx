import { useState, type FormEvent } from 'react';
import { Save, X } from 'lucide-react';
import type {
  UpdateWatchItemRequest,
  WatchItem,
  WatchStatus,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { ApiError, isVersionConflictError } from '../lib/api';

interface EditItemModalProps {
  item: WatchItem | null;
  isBusy: boolean;
  onClose: () => void;
  onSave: (itemId: string, patch: UpdateWatchItemRequest) => Promise<void>;
}

export function EditItemModal({
  item,
  isBusy,
  onClose,
  onSave,
}: EditItemModalProps) {
  if (!item) return null;

  return (
    <EditItemModalInner
      key={`${item.id}:${item.version}`}
      item={item}
      isBusy={isBusy}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

function EditItemModalInner({
  item,
  isBusy,
  onClose,
  onSave,
}: {
  item: WatchItem;
  isBusy: boolean;
  onClose: () => void;
  onSave: (itemId: string, patch: UpdateWatchItemRequest) => Promise<void>;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(item.title);
  const [year, setYear] = useState(item.year ? String(item.year) : '');
  const [status, setStatus] = useState<WatchStatus>(item.status);
  const [notes, setNotes] = useState(item.notes ?? '');
  const [rating, setRating] = useState(
    item.rating !== undefined && item.rating !== null
      ? String(item.rating)
      : '',
  );

  // Series progress
  const [season, setSeason] = useState(
    String(item.seriesProgress?.currentSeason ?? 1),
  );
  const [episode, setEpisode] = useState(
    String(item.seriesProgress?.currentEpisode ?? 1),
  );

  // Movie progress
  const [watchedMin, setWatchedMin] = useState(
    String(item.movieProgress?.watchedMinutes ?? 0),
  );
  const [totalMin, setTotalMin] = useState(
    item.movieProgress?.totalMinutes
      ? String(item.movieProgress.totalMinutes)
      : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const parsedYear = year.trim() ? Number.parseInt(year.trim(), 10) : null;
    const parsedRating = rating.trim()
      ? Number.parseFloat(rating.trim())
      : null;

    const patch: UpdateWatchItemRequest = {
      title: title.trim(),
      year: parsedYear !== null && Number.isFinite(parsedYear) ? parsedYear : null,
      status,
      notes: notes.trim() ? notes.trim() : null,
      rating:
        parsedRating !== null && Number.isFinite(parsedRating)
          ? Math.min(10, Math.max(0, parsedRating))
          : null,
      expectedItemVersion: item.version,
    };

    if (item.mediaType === 'series') {
      patch.seriesProgress = {
        currentSeason: Math.max(0, Number.parseInt(season, 10) || 0),
        currentEpisode: Math.max(0, Number.parseInt(episode, 10) || 0),
        watchedEpisodes: item.seriesProgress?.watchedEpisodes,
        totalEpisodes: item.seriesProgress?.totalEpisodes,
      };
    } else {
      const parsedTotal = totalMin.trim()
        ? Number.parseInt(totalMin.trim(), 10)
        : undefined;
      patch.movieProgress = {
        watchedMinutes: Math.max(0, Number.parseInt(watchedMin, 10) || 0),
        totalMinutes:
          parsedTotal && parsedTotal > 0 ? parsedTotal : undefined,
      };
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSave(item.id, patch);
      onClose();
    } catch (err) {
      if (isVersionConflictError(err)) {
        onClose();
        return;
      }
      setError(
        err instanceof ApiError ? err.message : 'Failed to save changes.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${item.title}`}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg bg-[#161922] border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <h2 className="text-lg font-semibold text-zinc-100">
            {t('edit.title')}
          </h2>
          <button
            type="button"
            aria-label="Close edit modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <label
                htmlFor="edit-title"
                className="block text-xs font-medium text-zinc-300"
              >
                {t('edit.fieldTitle')}
              </label>
              <input
                id="edit-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-year"
                className="block text-xs font-medium text-zinc-300"
              >
                {t('edit.fieldYear')}
              </label>
              <input
                id="edit-year"
                type="number"
                min={1880}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-status"
                className="block text-xs font-medium text-zinc-300"
              >
                {t('edit.fieldStatus')}
              </label>
              <select
                id="edit-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as WatchStatus)}
                className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
              >
                <option value="queued">{t('edit.statusQueued')}</option>
                <option value="watching">{t('edit.statusWatching')}</option>
                <option value="completed">{t('edit.statusCompleted')}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-rating"
                className="block text-xs font-medium text-zinc-300"
              >
                {t('edit.coupleRating')}
              </label>
              <input
                id="edit-rating"
                type="number"
                min={0}
                max={10}
                step="0.5"
                value={rating}
                onChange={(e) => setRating(e.target.value)}
                placeholder="e.g. 9.5"
                className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
              />
            </div>
          </div>

          {item.mediaType === 'series' ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-season"
                  className="block text-xs font-medium text-zinc-300"
                >
                  {t('edit.currentSeason')}
                </label>
                <input
                  id="edit-season"
                  type="number"
                  min={0}
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-episode"
                  className="block text-xs font-medium text-zinc-300"
                >
                  {t('edit.currentEpisode')}
                </label>
                <input
                  id="edit-episode"
                  type="number"
                  min={0}
                  value={episode}
                  onChange={(e) => setEpisode(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-watched-min"
                  className="block text-xs font-medium text-zinc-300"
                >
                  {t('edit.watchedMinutes')}
                </label>
                <input
                  id="edit-watched-min"
                  type="number"
                  min={0}
                  value={watchedMin}
                  onChange={(e) => setWatchedMin(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-total-min"
                  className="block text-xs font-medium text-zinc-300"
                >
                  {t('edit.totalMinutes')}
                </label>
                <input
                  id="edit-total-min"
                  type="number"
                  min={1}
                  value={totalMin}
                  onChange={(e) => setTotalMin(e.target.value)}
                  placeholder={t('edit.optional')}
                  className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="edit-notes"
              className="block text-xs font-medium text-zinc-300"
            >
              {t('edit.notes')}
            </label>
            <textarea
              id="edit-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('edit.notesPlaceholder')}
              className="w-full px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium text-zinc-200"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isBusy || submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {isBusy || submitting ? t('common.saving') : t('edit.saveChanges')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
