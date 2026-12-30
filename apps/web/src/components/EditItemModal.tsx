import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Save, X } from 'lucide-react';
import {
  analyzeEpisodeConfirmation,
  formatEpisodeCode,
  getRemainingUnwatchedEpisodes,
  type IsoDateString,
  type SchedulePrefs,
  type UpdateWatchItemRequest,
  type WatchItem,
  type WatchStatus,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { ApiError, isVersionConflictError } from '../lib/api';
import { QuickScheduleBar } from './QuickScheduleBar';

interface EditItemModalProps {
  item: WatchItem | null;
  schedulePrefs?: SchedulePrefs;
  isBusy: boolean;
  onClose: () => void;
  onSave: (itemId: string, patch: UpdateWatchItemRequest) => Promise<void>;
}

export function EditItemModal({
  item,
  schedulePrefs,
  isBusy,
  onClose,
  onSave,
}: EditItemModalProps) {
  if (!item) return null;

  return (
    <EditItemModalInner
      key={`${item.id}:${item.version}`}
      item={item}
      schedulePrefs={schedulePrefs}
      isBusy={isBusy}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

function EditItemModalInner({
  item,
  schedulePrefs,
  isBusy,
  onClose,
  onSave,
}: {
  item: WatchItem;
  schedulePrefs?: SchedulePrefs;
  isBusy: boolean;
  onClose: () => void;
  onSave: (itemId: string, patch: UpdateWatchItemRequest) => Promise<void>;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(item.title);
  const [year, setYear] = useState(item.year ? String(item.year) : '');
  const [status, setStatus] = useState<WatchStatus>(item.status);
  const [scheduledDate, setScheduledDate] = useState<IsoDateString | null>(
    item.scheduledDate ?? null,
  );
  const [notes, setNotes] = useState(item.notes ?? '');
  const [rating, setRating] = useState(
    item.rating !== undefined && item.rating !== null
      ? String(item.rating)
      : '',
  );

  // Series progress
  const [season, setSeason] = useState(
    String(Math.max(1, item.seriesProgress?.currentSeason ?? 1)),
  );
  const [episode, setEpisode] = useState(
    String(item.seriesProgress?.currentEpisode ?? 0),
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
  const [confirmJump, setConfirmJump] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);

  const prevSeason = Math.max(1, item.seriesProgress?.currentSeason ?? 1);
  const parsedSeason = Math.max(1, Number.parseInt(season, 10) || 1);
  const parsedEpisode = Math.max(0, Number.parseInt(episode, 10) || 0);

  const jumpAnalysis = useMemo(() => {
    if (item.mediaType !== 'series') return null;
    if (parsedEpisode <= 0 && parsedSeason <= prevSeason) return null;
    const effectiveEpisode =
      parsedEpisode <= 0 && parsedSeason > prevSeason ? 1 : parsedEpisode;
    return analyzeEpisodeConfirmation(
      item.seriesProgress,
      { season: parsedSeason, episode: effectiveEpisode },
      item.mediaInfo?.nextEpisode,
    );
  }, [
    item.mediaType,
    item.seriesProgress,
    item.mediaInfo?.nextEpisode,
    prevSeason,
    parsedSeason,
    parsedEpisode,
  ]);

  const hasSkippedEpisodes = Boolean(
    jumpAnalysis &&
      !jumpAnalysis.isAlreadyWatched &&
      (jumpAnalysis.pendingBefore.length > 0 ||
        jumpAnalysis.hasUnknownSeasonGap),
  );

  const finishRemaining = useMemo(() => {
    if (
      item.mediaType !== 'series' ||
      item.status === 'completed' ||
      status !== 'completed'
    ) {
      return null;
    }
    return getRemainingUnwatchedEpisodes(
      item.seriesProgress,
      item.mediaInfo?.nextEpisode,
    );
  }, [
    item.mediaType,
    item.status,
    item.seriesProgress,
    item.mediaInfo?.nextEpisode,
    status,
  ]);

  const hasUnconfirmedFinish = Boolean(
    finishRemaining && !finishRemaining.isCaughtUp,
  );

  useEffect(() => {
    setConfirmJump(false);
  }, [season, episode]);

  useEffect(() => {
    setConfirmFinish(false);
  }, [status]);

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
    if (hasSkippedEpisodes && !confirmJump) return;
    if (hasUnconfirmedFinish && !confirmFinish) return;

    const parsedYear = year.trim() ? Number.parseInt(year.trim(), 10) : null;
    const parsedRating = rating.trim()
      ? Number.parseFloat(rating.trim())
      : null;

    const patch: UpdateWatchItemRequest = {
      title: title.trim(),
      year: parsedYear !== null && Number.isFinite(parsedYear) ? parsedYear : null,
      status,
      scheduledDate: status === 'completed' ? null : scheduledDate,
      notes: notes.trim() ? notes.trim() : null,
      rating:
        parsedRating !== null && Number.isFinite(parsedRating)
          ? Math.min(10, Math.max(0, parsedRating))
          : null,
      expectedItemVersion: item.version,
    };

    if (item.mediaType === 'series') {
      patch.seriesProgress = {
        currentSeason: Math.max(1, Number.parseInt(season, 10) || 1),
        currentEpisode: Math.max(0, Number.parseInt(episode, 10) || 0),
        watchedEpisodes:
          hasSkippedEpisodes && jumpAnalysis
            ? jumpAnalysis.nextProgress.watchedEpisodes
            : item.seriesProgress?.watchedEpisodes,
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
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 sm:py-4 br-modal-header flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base sm:text-lg font-semibold text-br-ink truncate">
              {t('edit.title')}
            </h2>
            <button
              type="button"
              aria-label="Close edit modal"
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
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
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('edit.fieldTitle')}
                </label>
                <input
                  id="edit-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-year"
                  className="block text-xs font-medium text-br-ink-2"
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
                  className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-status"
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('edit.fieldStatus')}
                </label>
                <select
                  id="edit-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as WatchStatus)}
                  className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm"
                >
                  <option value="queued">{t('edit.statusQueued')}</option>
                  <option value="watching">{t('edit.statusWatching')}</option>
                  <option value="completed">{t('edit.statusCompleted')}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-rating"
                  className="block text-xs font-medium text-br-ink-2"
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
                  className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
                />
              </div>
            </div>

            {status !== 'completed' && (
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="block text-xs font-medium text-br-ink-2">
                    {t('quickSchedule.fieldPlannedDay')}
                  </span>
                  <span className="text-[11px] text-br-ink-3">
                    {t('edit.optional')}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl br-recessed space-y-1.5">
                  <QuickScheduleBar
                    value={{ scheduledDate }}
                    onChange={(next) => setScheduledDate(next.scheduledDate)}
                    schedulePrefs={schedulePrefs}
                    mode="date-only"
                    compact
                    isBusy={isBusy || submitting}
                  />
                  <p className="text-[11px] text-br-ink-3">
                    {t('quickSchedule.fieldPlannedDayHint')}
                  </p>
                </div>
              </div>
            )}

            {hasUnconfirmedFinish && finishRemaining && (() => {
              const nextCode = finishRemaining.nextExpected
                ? formatEpisodeCode(
                    finishRemaining.nextExpected.season,
                    finishRemaining.nextExpected.episode,
                  )
                : 'S01E01';
              return (
                <div
                  role="alert"
                  className="rounded-xl bg-br-gold-soft border border-br-gold-line p-3 space-y-2.5 text-xs text-br-gold-text"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-br-gold shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      {finishRemaining.remainingCount !== null
                        ? t('watchConfirm.finishAlertKnown', {
                            count: finishRemaining.remainingCount,
                            title: item.title,
                            code: nextCode,
                          })
                        : t('watchConfirm.finishAlertUnknown', {
                            title: item.title,
                            code: nextCode,
                          })}
                    </p>
                  </div>
                  <label className="flex items-start gap-2 text-br-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmFinish}
                      onChange={(e) => setConfirmFinish(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded accent-[#22c3e6] shrink-0"
                    />
                    <span>
                      {t('watchConfirm.finishCheckboxLabel', {
                        title: item.title,
                      })}
                    </span>
                  </label>
                </div>
              );
            })()}

            {item.mediaType === 'series' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 items-end">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-season"
                      className="block text-xs font-medium text-br-ink-2"
                    >
                      {t('edit.currentSeason')}
                    </label>
                    <input
                      id="edit-season"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={season}
                      onChange={(e) => setSeason(e.target.value)}
                      className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-episode"
                      className="block text-xs font-medium text-br-ink-2"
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
                      className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm"
                    />
                  </div>
                </div>

                {hasSkippedEpisodes && jumpAnalysis && (() => {
                  const targetCode = formatEpisodeCode(
                    parsedSeason,
                    parsedEpisode,
                  );
                  const pendingCodes = jumpAnalysis.pendingBefore
                    .slice(0, 6)
                    .map((ep) => formatEpisodeCode(ep.season, ep.episode));
                  const overflow = Math.max(
                    0,
                    jumpAnalysis.pendingBefore.length - pendingCodes.length,
                  );
                  const codesText =
                    overflow > 0
                      ? `${pendingCodes.join(', ')} (+${overflow})`
                      : pendingCodes.join(', ');

                  return (
                    <div
                      role="alert"
                      className="rounded-xl bg-br-gold-soft border border-br-gold-line p-3 space-y-2.5 text-xs text-br-gold-text"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-br-gold shrink-0 mt-0.5" />
                        <p className="leading-relaxed">
                          {jumpAnalysis.hasUnknownSeasonGap ||
                          jumpAnalysis.totalEpisodesToMark === null
                            ? t('watchConfirm.editJumpWarningUnknown', {
                                code: targetCode,
                              })
                            : t('watchConfirm.editJumpWarningKnown', {
                                code: targetCode,
                                count: jumpAnalysis.pendingBefore.length,
                                codes: codesText,
                              })}
                        </p>
                      </div>
                      <label className="flex items-start gap-2 text-br-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmJump}
                          onChange={(e) => setConfirmJump(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded accent-[#22c3e6] shrink-0"
                        />
                        <span>
                          {t('watchConfirm.editJumpCheckbox', {
                            code: targetCode,
                          })}
                        </span>
                      </label>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 items-end">
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-watched-min"
                    className="block text-xs font-medium text-br-ink-2"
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
                    className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-total-min"
                    className="block text-xs font-medium text-br-ink-2"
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
                    className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="edit-notes"
                className="block text-xs font-medium text-br-ink-2"
              >
                {t('edit.notes')}
              </label>
              <textarea
                id="edit-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('edit.notesPlaceholder')}
                className="w-full px-3 py-2.5 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="text-xs text-br-danger-text bg-br-danger-soft border border-br-danger-line rounded-xl px-3.5 py-2.5"
              >
                {error}
              </div>
            )}
          </div>

          <div
            className="shrink-0 px-4 sm:px-5 pt-3 border-t border-br-line-subtle bg-br-surface/95 grid grid-cols-2 sm:flex sm:justify-end gap-2"
            style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 sm:min-h-10 px-4 py-2 rounded-xl br-btn-secondary text-sm font-medium cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={
                isBusy ||
                submitting ||
                (hasSkippedEpisodes && !confirmJump) ||
                (hasUnconfirmedFinish && !confirmFinish)
              }
              className="min-h-11 sm:min-h-10 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl br-btn-primary active:scale-[0.99] disabled:opacity-50 font-semibold text-sm cursor-pointer"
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
