import { useEffect, useId, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Film,
  Tv,
  X,
} from 'lucide-react';
import {
  formatEpisodeCode,
  type EpisodeConfirmationAnalysis,
  type EpisodePointer,
  type RemainingEpisodesInfo,
  type SeriesProgress,
  type WatchItem,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';

export type WatchConfirmRequest =
  | {
      kind: 'next_episode';
      item: WatchItem;
      target: EpisodePointer;
      episodeTitle?: string;
      nextProgress: SeriesProgress;
      rotateAfter?: boolean;
      onConfirmWatched: () => void;
      onRotateOnly?: () => void;
    }
  | {
      kind: 'skip_warning';
      item: WatchItem;
      target: EpisodePointer;
      analysis: EpisodeConfirmationAnalysis;
      source: 'schedule' | 'next_season';
      onConfirmAll: () => void;
      onConfirmNextOnly?: () => void;
    }
  | {
      kind: 'finish_series';
      item: WatchItem;
      remaining: RemainingEpisodesInfo;
      onConfirmFinish: () => void;
    }
  | {
      kind: 'complete_movie';
      item: WatchItem;
      onConfirmComplete: () => void;
    };

export interface WatchConfirmModalProps {
  request: WatchConfirmRequest | null;
  isBusy?: boolean;
  onCancel: () => void;
}

export function WatchConfirmModal({
  request,
  isBusy = false,
  onCancel,
}: WatchConfirmModalProps) {
  const { t } = useI18n();
  const titleId = useId();
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    setAcknowledged(false);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request, isBusy, onCancel]);

  if (!request) return null;

  const isWarningVariant =
    request.kind === 'skip_warning' ||
    (request.kind === 'finish_series' && !request.remaining.isCaughtUp);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
      className="fixed inset-0 z-[60] br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl overflow-hidden">
        <div
          className="p-5 space-y-4"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto -mt-1"
          />

          {/* NEXT EPISODE CONFIRMATION */}
          {request.kind === 'next_episode' && (() => {
            const targetCode = formatEpisodeCode(
              request.target.season,
              request.target.episode,
            );
            return (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-br-success-soft border border-br-success-line text-br-success-text flex items-center justify-center shrink-0">
                      <Tv className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <h3
                        id={titleId}
                        className="text-base font-semibold text-br-ink"
                      >
                        {t('watchConfirm.nextEpTitle')}
                      </h3>
                      <p className="text-xs sm:text-sm text-br-ink-2 leading-relaxed">
                        {t('watchConfirm.nextEpQuestion', {
                          code: targetCode,
                          title: request.item.title,
                        })}
                      </p>
                      {request.episodeTitle && (
                        <p className="text-xs text-br-cyan-text">
                          “{request.episodeTitle}”
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={t('common.close')}
                    onClick={onCancel}
                    className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      request.onConfirmWatched();
                      onCancel();
                    }}
                    className="w-full min-h-10 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl br-btn-success disabled:opacity-50 font-semibold text-xs sm:text-sm cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {request.rotateAfter && request.onRotateOnly
                      ? t('watchConfirm.nextEpConfirmRotateBtn', {
                          code: targetCode,
                        })
                      : t('watchConfirm.nextEpConfirmBtn', {
                          code: targetCode,
                        })}
                  </button>

                  {request.rotateAfter && request.onRotateOnly && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        request.onRotateOnly?.();
                        onCancel();
                      }}
                      className="w-full min-h-10 px-4 py-2 rounded-xl br-btn-secondary disabled:opacity-50 font-medium text-xs sm:text-sm cursor-pointer"
                    >
                      {t('watchConfirm.rotateOnlyBtn')}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onCancel}
                    className="w-full min-h-9 px-4 py-2 rounded-xl bg-transparent hover:bg-br-overlay/70 text-br-ink-2 hover:text-br-ink font-medium text-xs transition-colors cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            );
          })()}

          {/* SKIP WARNING CONFIRMATION */}
          {request.kind === 'skip_warning' && (() => {
            const targetCode = formatEpisodeCode(
              request.target.season,
              request.target.episode,
            );
            const { analysis } = request;
            const visiblePending = analysis.pendingBefore.slice(0, 6);
            const overflowCount = Math.max(
              0,
              analysis.pendingBefore.length - visiblePending.length,
            );
            const requiresCheckbox =
              analysis.hasUnknownSeasonGap ||
              (analysis.totalEpisodesToMark ?? 0) >= 4;
            const nextCode = analysis.nextExpected
              ? formatEpisodeCode(
                  analysis.nextExpected.season,
                  analysis.nextExpected.episode,
                )
              : null;

            return (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-br-gold-soft border border-br-gold-line text-br-gold-text flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <h3
                      id={titleId}
                      className="text-base font-semibold text-br-ink truncate"
                    >
                      {t('watchConfirm.skipTitle')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={t('common.close')}
                    onClick={onCancel}
                    className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Prominent Caution Callout */}
                <div
                  role="alert"
                  className="rounded-xl bg-br-gold-soft border border-br-gold-line p-3.5 space-y-2.5 text-xs text-br-gold-text leading-relaxed"
                >
                  <p>
                    {analysis.hasUnknownSeasonGap ||
                    analysis.totalEpisodesToMark === null
                      ? t('watchConfirm.skipAlertUnknown', {
                          title: request.item.title,
                        })
                      : t('watchConfirm.skipAlertKnown', {
                          count: analysis.pendingBefore.length,
                          title: request.item.title,
                        })}
                  </p>

                  {/* Episode chips -> target chip */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {visiblePending.map((ep) => {
                      const code = formatEpisodeCode(ep.season, ep.episode);
                      return (
                        <span
                          key={code}
                          className="px-2 py-0.5 rounded-md bg-br-gold-soft-hover border border-br-gold-line text-[11px] font-semibold text-br-gold-text"
                        >
                          {code}
                        </span>
                      );
                    })}
                    {overflowCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-br-base border border-br-gold-line text-[11px] font-semibold text-br-gold-text">
                        +{overflowCount}
                      </span>
                    )}
                    <ArrowRight className="w-3.5 h-3.5 text-br-gold shrink-0" />
                    <span className="px-2 py-0.5 rounded-md bg-br-cyan-soft border border-br-cyan-line text-[11px] font-semibold text-br-cyan-text">
                      {targetCode}
                    </span>
                  </div>
                </div>

                <p className="text-xs sm:text-sm font-medium text-br-ink">
                  {t('watchConfirm.skipQuestion')}
                </p>

                {requiresCheckbox && (
                  <label className="flex items-start gap-2.5 rounded-xl br-recessed px-3 py-2.5 text-xs text-br-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded accent-[#22c3e6] shrink-0"
                    />
                    <span>
                      {t('watchConfirm.skipCheckboxLabel', {
                        code: targetCode,
                      })}
                    </span>
                  </label>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  {analysis.nextOnlyProgress &&
                    nextCode &&
                    request.onConfirmNextOnly && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          request.onConfirmNextOnly?.();
                          onCancel();
                        }}
                        className="w-full min-h-10 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl br-btn-success disabled:opacity-50 font-semibold text-xs sm:text-sm cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        {t('watchConfirm.markNextOnlyBtn', { code: nextCode })}
                      </button>
                    )}

                  <button
                    type="button"
                    disabled={isBusy || (requiresCheckbox && !acknowledged)}
                    onClick={() => {
                      request.onConfirmAll();
                      onCancel();
                    }}
                    className="w-full min-h-10 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-br-gold hover:bg-br-gold-hover disabled:opacity-45 text-[#06090f] font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
                  >
                    {t('watchConfirm.confirmAllUpToBtn', { code: targetCode })}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onCancel}
                    className="w-full min-h-9 px-4 py-2 rounded-xl br-btn-secondary font-medium text-xs cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            );
          })()}

          {/* FINISH SERIES CONFIRMATION */}
          {request.kind === 'finish_series' && (() => {
            const { remaining } = request;
            const nextCode = remaining.nextExpected
              ? formatEpisodeCode(
                  remaining.nextExpected.season,
                  remaining.nextExpected.episode,
                )
              : 'S01E01';
            const requiresCheckbox =
              !remaining.isCaughtUp &&
              (remaining.remainingCount === null ||
                remaining.remainingCount >= 4);
            const overflowCount =
              remaining.remainingCount !== null
                ? Math.max(
                    0,
                    remaining.remainingCount - remaining.sampleCodes.length,
                  )
                : 0;

            return (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isWarningVariant
                          ? 'bg-br-gold-soft border border-br-gold-line text-br-gold-text'
                          : 'bg-br-success-soft border border-br-success-line text-br-success-text'
                      }`}
                    >
                      {isWarningVariant ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : (
                        <CheckCircle2 className="w-5 h-5" />
                      )}
                    </div>
                    <h3
                      id={titleId}
                      className="text-base font-semibold text-br-ink truncate"
                    >
                      {t('watchConfirm.finishTitle', {
                        title: request.item.title,
                      })}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={t('common.close')}
                    onClick={onCancel}
                    className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {!remaining.isCaughtUp ? (
                  <div
                    role="alert"
                    className="rounded-xl bg-br-gold-soft border border-br-gold-line p-3.5 space-y-2.5 text-xs text-br-gold-text leading-relaxed"
                  >
                    <p>
                      {remaining.remainingCount !== null
                        ? t('watchConfirm.finishAlertKnown', {
                            count: remaining.remainingCount,
                            title: request.item.title,
                            code: nextCode,
                          })
                        : t('watchConfirm.finishAlertUnknown', {
                            title: request.item.title,
                            code: nextCode,
                          })}
                    </p>
                    {remaining.sampleCodes.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {remaining.sampleCodes.map((code) => (
                          <span
                            key={code}
                            className="px-2 py-0.5 rounded-md bg-br-gold-soft-hover border border-br-gold-line text-[11px] font-semibold text-br-gold-text"
                          >
                            {code}
                          </span>
                        ))}
                        {overflowCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-br-base border border-br-gold-line text-[11px] font-semibold text-br-gold-text">
                            +{overflowCount}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-br-ink-2 leading-relaxed">
                    {t('watchConfirm.finishCaughtUpDesc', {
                      title: request.item.title,
                    })}
                  </p>
                )}

                {requiresCheckbox && (
                  <label className="flex items-start gap-2.5 rounded-xl br-recessed px-3 py-2.5 text-xs text-br-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded accent-[#22c3e6] shrink-0"
                    />
                    <span>
                      {t('watchConfirm.finishCheckboxLabel', {
                        title: request.item.title,
                      })}
                    </span>
                  </label>
                )}

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onCancel}
                    className="min-h-10 px-4 py-2 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || (requiresCheckbox && !acknowledged)}
                    onClick={() => {
                      request.onConfirmFinish();
                      onCancel();
                    }}
                    className="min-h-10 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl br-btn-success disabled:opacity-45 font-semibold text-xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {t('watchConfirm.finishConfirmBtn')}
                  </button>
                </div>
              </>
            );
          })()}

          {/* COMPLETE MOVIE CONFIRMATION */}
          {request.kind === 'complete_movie' && (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-br-success-soft border border-br-success-line text-br-success-text flex items-center justify-center shrink-0">
                    <Film className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h3
                      id={titleId}
                      className="text-base font-semibold text-br-ink"
                    >
                      {t('watchConfirm.movieTitle')}
                    </h3>
                    <p className="text-xs sm:text-sm text-br-ink-2 leading-relaxed">
                      {t('watchConfirm.movieQuestion', {
                        title: request.item.title,
                      })}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={onCancel}
                  className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onCancel}
                  className="min-h-10 px-4 py-2 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    request.onConfirmComplete();
                    onCancel();
                  }}
                  className="min-h-10 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl br-btn-success disabled:opacity-50 font-semibold text-xs cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {t('watchConfirm.movieConfirmBtn')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
