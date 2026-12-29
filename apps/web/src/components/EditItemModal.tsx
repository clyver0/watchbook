import { useEffect, useState, type FormEvent } from 'react';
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg bg-[#161922] border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 sm:py-4 border-b border-zinc-800 flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-zinc-700/90 mx-auto"
          />
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base sm:text-lg font-semibold text-zinc-100 truncate">
              {t('edit.title')}
            </h2>
            <button
              type="button"
              aria-label="Close edit modal"
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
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
                  className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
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
                  inputMode="numeric"
                  min={1880}
                  max={2100}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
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
                  className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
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
                  inputMode="decimal"
                  min={0}
                  max={10}
                  step="0.5"
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                  placeholder="e.g. 9.5"
                  className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>
            </div>

            {item.mediaType === 'series' ? (
              <div className="grid grid-cols-2 gap-3 items-end">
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
                    inputMode="numeric"
                    min={0}
                    value={season}
                    onChange={(e) => setSeason(e.target.value)}
                    className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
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
                    inputMode="numeric"
                    min={0}
                    value={episode}
                    onChange={(e) => setEpisode(e.target.value)}
                    className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 items-end">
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
                    inputMode="numeric"
                    min={0}
                    value={watchedMin}
                    onChange={(e) => setWatchedMin(e.target.value)}
                    className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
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
                    inputMode="numeric"
                    min={1}
                    value={totalMin}
                    onChange={(e) => setTotalMin(e.target.value)}
                    placeholder={t('edit.optional')}
                    className="w-full min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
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
                className="w-full px-3 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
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
          </div>

          <div
            className="shrink-0 px-4 sm:px-5 pt-3 border-t border-zinc-800 bg-[#161922] grid grid-cols-2 sm:flex sm:justify-end gap-2"
            style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 sm:min-h-10 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium text-zinc-200 cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isBusy || submitting}
              className="min-h-11 sm:min-h-10 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-all cursor-pointer"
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
