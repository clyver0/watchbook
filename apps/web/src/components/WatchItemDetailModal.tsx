import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpToLine,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Loader2,
  Minus,
  Pencil,
  Play,
  RotateCcw,
  Star,
  Trash2,
  Tv,
  Users,
  X,
} from 'lucide-react';
import {
  analyzeEpisodeConfirmation,
  compareEpisodePointers,
  getRemainingUnwatchedEpisodes,
  getSeriesEpisodeBounds,
  isSeriesCaughtUp,
  stepSeriesEpisode,
  stepSeriesSeason,
  type SchedulePrefs,
  type UpdateWatchItemRequest,
  type WatchItem,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { api } from '../lib/api';
import {
  dedupeProviders,
  formatEpisodeCode,
  getEpisodeStatusBadge,
  getMonetizationLabel,
  getMonetizationPillClass,
} from '../lib/mediaHelpers';
import { MediaPoster } from './MediaPoster';
import { QuickScheduleBar } from './QuickScheduleBar';
import {
  WatchConfirmModal,
  type WatchConfirmRequest,
} from './WatchConfirmModal';

interface WatchItemDetailModalProps {
  item: WatchItem | null;
  queueIndex?: number;
  skippedEpisodes?: string[];
  schedulePrefs?: SchedulePrefs;
  isBusy: boolean;
  onClose: () => void;
  onMoveToTop?: (item: WatchItem) => void;
  onComplete: (item: WatchItem) => void;
  onQuickUpdateProgress: (
    item: WatchItem,
    patch: UpdateWatchItemRequest,
  ) => void;
  onRequestWatchConfirm?: (request: WatchConfirmRequest) => void;
  onEdit: (item: WatchItem) => void;
  onRequestDelete: (item: WatchItem) => void;
  onRestoreSkippedEpisodes?: (itemId: string) => void;
}

function formatCode(season: number, episode: number): string {
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

export function WatchItemDetailModal({
  item,
  queueIndex = -1,
  skippedEpisodes = [],
  schedulePrefs,
  isBusy,
  onClose,
  onMoveToTop,
  onComplete,
  onQuickUpdateProgress,
  onRequestWatchConfirm,
  onEdit,
  onRequestDelete,
  onRestoreSkippedEpisodes,
}: WatchItemDetailModalProps) {
  const { t, language, formatGenre } = useI18n();
  const [showTrailerPlayer, setShowTrailerPlayer] = useState(false);
  const [localConfirm, setLocalConfirm] = useState<WatchConfirmRequest | null>(
    null,
  );

  const requestWatchConfirm = (req: WatchConfirmRequest) => {
    if (onRequestWatchConfirm) {
      onRequestWatchConfirm(req);
    } else {
      setLocalConfirm(req);
    }
  };

  useEffect(() => {
    setShowTrailerPlayer(false);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  const detailQuery = useQuery({
    queryKey: [
      'watch-item-media-details',
      item?.mediaType,
      item?.externalIds.imdbId,
    ],
    queryFn: ({ signal }) =>
      api.getMediaDetails(
        item!.mediaType,
        item!.externalIds.imdbId!,
        signal,
        item!.externalIds.tmdbId,
      ),
    enabled: Boolean(item?.externalIds.imdbId),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  if (!item) return null;

  const extra = detailQuery.data?.item;
  const nextEp = item.mediaInfo?.nextEpisode;
  const epBadge = getEpisodeStatusBadge(nextEp?.releaseStatus, language);
  const epCode = formatEpisodeCode(nextEp);
  const providers = dedupeProviders(item.mediaInfo?.watchProviders);
  const fallbackSearchUrl = item.mediaInfo?.fallbackSearchUrl;

  const currentSeason = Math.max(1, item.seriesProgress?.currentSeason ?? 1);
  const currentEpisode = Math.max(0, item.seriesProgress?.currentEpisode ?? 0);
  const watchedMinutes = item.movieProgress?.watchedMinutes ?? 0;
  const totalMinutes =
    item.movieProgress?.totalMinutes ?? extra?.runtimeMinutes;

  const seriesBounds =
    item.mediaType === 'series' ? getSeriesEpisodeBounds(nextEp) : null;
  const caughtUp =
    item.mediaType === 'series'
      ? isSeriesCaughtUp(item.seriesProgress, nextEp)
      : false;
  const forwardStep =
    item.mediaType === 'series'
      ? stepSeriesEpisode(item.seriesProgress, 1, nextEp)
      : null;
  const backwardStep =
    item.mediaType === 'series'
      ? stepSeriesEpisode(item.seriesProgress, -1, nextEp)
      : null;
  const nextSeasonStep =
    item.mediaType === 'series'
      ? stepSeriesSeason(item.seriesProgress, nextEp)
      : null;

  const isOverMaxReleased =
    item.mediaType === 'series' &&
    seriesBounds?.maxReleased !== null &&
    seriesBounds?.maxReleased !== undefined &&
    compareEpisodePointers(
      { season: currentSeason, episode: currentEpisode },
      seriesBounds.maxReleased,
    ) > 0;

  const seasonInfo = seriesBounds?.seasonsByNumber.get(currentSeason);

  const overview = item.overview || extra?.overview;
  const fallbackYoutubeUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${item.title}${item.year ? ` ${item.year}` : ''} official trailer`,
  )}`;
  const trailerHref = extra?.trailerUrl ?? fallbackYoutubeUrl;

  const handleBumpEpisode = () => {
    if (!forwardStep || forwardStep.blocked) return;
    requestWatchConfirm({
      kind: 'next_episode',
      item,
      target: {
        season: forwardStep.progress.currentSeason,
        episode: forwardStep.progress.currentEpisode,
      },
      nextProgress: forwardStep.progress,
      onConfirmWatched: () => {
        onQuickUpdateProgress(item, {
          status: 'watching',
          seriesProgress: forwardStep.progress,
        });
      },
    });
  };

  const handleUndoEpisode = () => {
    if (!backwardStep || backwardStep.blocked) return;
    onQuickUpdateProgress(item, {
      status:
        backwardStep.progress.currentSeason === 1 &&
        backwardStep.progress.currentEpisode === 0
          ? 'queued'
          : 'watching',
      seriesProgress: backwardStep.progress,
    });
  };

  const handleBumpSeason = () => {
    if (!nextSeasonStep || nextSeasonStep.blocked) return;
    const target = {
      season: nextSeasonStep.progress.currentSeason,
      episode: 1,
    };
    const analysis = analyzeEpisodeConfirmation(
      item.seriesProgress,
      target,
      nextEp,
    );
    if (analysis.isNextExpected) {
      requestWatchConfirm({
        kind: 'next_episode',
        item,
        target,
        nextProgress: analysis.nextProgress,
        onConfirmWatched: () => {
          onQuickUpdateProgress(item, {
            status: 'watching',
            seriesProgress: analysis.nextProgress,
          });
        },
      });
      return;
    }

    requestWatchConfirm({
      kind: 'skip_warning',
      item,
      target,
      analysis,
      source: 'next_season',
      onConfirmAll: () => {
        onQuickUpdateProgress(item, {
          status: 'watching',
          seriesProgress: analysis.nextProgress,
        });
      },
      onConfirmNextOnly: analysis.nextOnlyProgress
        ? () => {
            onQuickUpdateProgress(item, {
              status: 'watching',
              seriesProgress: analysis.nextOnlyProgress!,
            });
          }
        : undefined,
    });
  };

  const handleRequestComplete = () => {
    if (item.mediaType === 'series') {
      const remaining = getRemainingUnwatchedEpisodes(
        item.seriesProgress,
        nextEp,
      );
      requestWatchConfirm({
        kind: 'finish_series',
        item,
        remaining,
        onConfirmFinish: () => {
          onComplete(item);
          onClose();
        },
      });
      return;
    }

    requestWatchConfirm({
      kind: 'complete_movie',
      item,
      onConfirmComplete: () => {
        onComplete(item);
        onClose();
      },
    });
  };

  const handleClampToLatest = () => {
    if (!seriesBounds?.maxReleased) return;
    onQuickUpdateProgress(item, {
      status:
        seriesBounds.maxReleased.episode === 0 ? 'queued' : 'watching',
      seriesProgress: {
        currentSeason: seriesBounds.maxReleased.season,
        currentEpisode: seriesBounds.maxReleased.episode,
        watchedEpisodes: item.seriesProgress?.watchedEpisodes,
        totalEpisodes:
          nextEp?.totalEpisodes ?? item.seriesProgress?.totalEpisodes,
      },
    });
  };

  const handleBumpMinutes = (delta: number) => {
    const nextMin = Math.max(0, watchedMinutes + delta);
    onQuickUpdateProgress(item, {
      status: nextMin > 0 ? 'watching' : 'queued',
      movieProgress: {
        watchedMinutes: nextMin,
        totalMinutes,
      },
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} details`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-2.5 sm:py-3 br-modal-header flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {queueIndex >= 0 && (
                <span className="shrink-0 px-2 py-0.5 rounded-md bg-br-red text-white text-[10px] font-bold">
                  #{queueIndex + 1}
                </span>
              )}
              <span
                className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] uppercase font-bold tracking-wider ${
                  item.mediaType === 'series'
                    ? 'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line'
                    : 'bg-br-red-soft text-br-red-text border border-br-red-line'
                }`}
              >
                {item.mediaType === 'series' ? (
                  <Tv className="w-3 h-3" />
                ) : (
                  <Film className="w-3 h-3" />
                )}
                {item.mediaType === 'series'
                  ? t('common.series')
                  : t('common.movie')}
              </span>
              {item.year && (
                <span className="text-xs font-medium text-br-ink-2">
                  {item.year}
                </span>
              )}
              {extra?.imdbRating !== undefined && (
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-br-gold-soft border border-br-gold-line text-xs font-semibold text-br-gold-text">
                  <Star className="w-3 h-3 fill-br-gold text-br-gold" />
                  {extra.imdbRating.toFixed(1)}
                </span>
              )}
              {item.rating !== undefined && (
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-br-success-soft border border-br-success-line text-xs font-semibold text-br-success-text">
                  ★ {item.rating}/10
                </span>
              )}
            </div>

            <button
              type="button"
              aria-label={t('common.close')}
              onClick={onClose}
              className="shrink-0 w-9 h-9 flex items-center justify-center rounded-xl bg-br-base/80 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div
          className="overflow-y-auto overscroll-contain flex-1"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          {/* Hero Poster + Header */}
          <div className="relative p-4 sm:p-5 border-b border-br-line-subtle bg-gradient-to-b from-br-raised to-br-surface overflow-hidden">
            {extra?.backgroundUrl && (
              <>
                <img
                  src={extra.backgroundUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none select-none"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-br-surface/60 via-br-surface/85 to-br-surface pointer-events-none" />
              </>
            )}

            <div className="relative z-10 flex gap-3.5 sm:gap-4 items-start">
              <MediaPoster
                src={item.posterUrl}
                title={item.title}
                mediaType={item.mediaType}
                year={item.year}
                size="lg"
                className="shrink-0 w-24 h-36 sm:w-28 sm:h-42 rounded-xl shadow-lg"
              />

              <div className="min-w-0 flex-1 space-y-2">
                <h2 className="text-lg sm:text-xl font-bold text-br-ink leading-tight break-words">
                  {item.title}
                </h2>

                {item.mediaType === 'series' && nextEp && (
                  <div className="space-y-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${epBadge.className}`}
                    >
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>
                        {epBadge.label}
                        {epCode ? ` · ${epCode}` : ''}
                        {nextEp.airDate ? ` (${nextEp.airDate})` : ''}
                      </span>
                    </span>
                    {nextEp.title && (
                      <p className="text-xs text-br-cyan-text">
                        {t('upnext.nextLatestEp', { title: nextEp.title })}
                      </p>
                    )}
                  </div>
                )}

                {extra?.genres && extra.genres.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {extra.genres.map((g) => (
                      <span
                        key={g}
                        className="px-2 py-0.5 rounded-full bg-br-raised/90 border border-br-line text-[11px] text-br-ink-2"
                      >
                        {formatGenre(g)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Progress Controls (Full UpNextHero Parity) */}
            <div className="p-3.5 rounded-xl br-recessed space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {item.mediaType === 'series' ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl bg-br-surface border border-br-line text-xs font-medium text-br-ink">
                      {currentEpisode === 0
                        ? t('upnext.notStarted')
                        : t('upnext.watchedCode', {
                            code: formatCode(currentSeason, currentEpisode),
                          })}
                      {seasonInfo &&
                      seasonInfo.episodeCount > 0 &&
                      currentEpisode > 0
                        ? t('upnext.epsSuffix', {
                            count: seasonInfo.episodeCount,
                          })
                        : ''}
                    </span>

                    <button
                      type="button"
                      disabled={isBusy || !backwardStep || backwardStep.blocked}
                      onClick={handleUndoEpisode}
                      aria-label="Revert 1 episode"
                      className="inline-flex items-center gap-1 min-h-9 px-3 py-1.5 rounded-xl br-btn-secondary disabled:opacity-40 text-xs font-medium text-br-ink-2 hover:text-br-ink cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />1 Ep
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || !forwardStep || forwardStep.blocked}
                      onClick={handleBumpEpisode}
                      className="min-h-9 px-3 py-1.5 rounded-xl bg-br-cyan-soft hover:bg-br-cyan-soft-hover disabled:opacity-40 text-xs font-semibold text-br-cyan-text border border-br-cyan-line cursor-pointer"
                    >
                      +1 Ep
                    </button>

                    <button
                      type="button"
                      disabled={
                        isBusy || !nextSeasonStep || nextSeasonStep.blocked
                      }
                      onClick={handleBumpSeason}
                      className="min-h-9 px-3 py-1.5 rounded-xl br-btn-secondary disabled:opacity-40 text-xs font-medium text-br-ink-2 hover:text-br-ink cursor-pointer"
                    >
                      {t('upnext.nextSeason')}
                    </button>

                    {isOverMaxReleased && seriesBounds?.maxReleased && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleClampToLatest}
                        className="inline-flex items-center gap-1 min-h-9 px-3 py-1.5 rounded-xl bg-br-danger-soft hover:bg-br-danger-soft-hover text-xs font-medium text-br-danger-text border border-br-danger-line cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {t('upnext.resetTo', {
                          target:
                            seriesBounds.maxReleased.episode === 0
                              ? t('upnext.notStarted')
                              : formatCode(
                                  seriesBounds.maxReleased.season,
                                  seriesBounds.maxReleased.episode,
                                ),
                        })}
                      </button>
                    )}

                    {caughtUp && !isOverMaxReleased && (
                      <span className="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-xl bg-br-success-soft border border-br-success-line text-[11px] font-medium text-br-success-text">
                        {seriesBounds?.maxReleased?.episode === 0
                          ? `${t('upnext.notAiredYet')}${epCode ? ` · ${epCode}` : ''}`
                          : nextEp?.releaseStatus === 'upcoming' && epCode
                            ? t('upnext.caughtUpWaiting', { code: epCode })
                            : t('upnext.caughtUp')}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl bg-br-surface border border-br-line text-xs font-medium text-br-ink">
                      <Clock className="w-3.5 h-3.5 text-br-cyan-text" />
                      {totalMinutes
                        ? `${watchedMinutes} min / ${totalMinutes} min`
                        : t('upnext.minWatched', { min: watchedMinutes })}
                    </span>
                    {watchedMinutes > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleBumpMinutes(-15)}
                        className="min-h-9 px-3 py-1.5 rounded-xl br-btn-secondary disabled:opacity-50 text-xs font-medium text-br-ink-2 hover:text-br-ink cursor-pointer"
                      >
                        -15 min
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleBumpMinutes(15)}
                      className="min-h-9 px-3 py-1.5 rounded-xl bg-br-cyan-soft hover:bg-br-cyan-soft-hover disabled:opacity-50 text-xs font-semibold text-br-cyan-text border border-br-cyan-line cursor-pointer"
                    >
                      +15 min
                    </button>
                  </>
                )}
              </div>

              {item.status !== 'completed' && (
                <div className="pt-2.5 border-t border-br-line-subtle">
                  <QuickScheduleBar
                    value={{ scheduledDate: item.scheduledDate ?? null }}
                    onChange={(next) =>
                      onQuickUpdateProgress(item, {
                        scheduledDate: next.scheduledDate,
                      })
                    }
                    schedulePrefs={schedulePrefs}
                    mode="date-only"
                    compact
                    isBusy={isBusy}
                  />
                </div>
              )}

              {skippedEpisodes.length > 0 && onRestoreSkippedEpisodes && (
                <div className="pt-2 border-t border-br-line-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-br-ink-2">
                    {t('calendar.skippedEpisodesInfo', {
                      count: skippedEpisodes.length,
                      codes: skippedEpisodes.join(', '),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRestoreSkippedEpisodes(item.id)}
                    className="text-br-cyan-text hover:underline font-medium cursor-pointer"
                  >
                    {t('calendar.restoreSkippedEpisodes')}
                  </button>
                </div>
              )}
            </div>

            {/* Watch Providers */}
            {(providers.length > 0 || fallbackSearchUrl) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {providers.map((p) => (
                  <a
                    key={`${p.shortName}-${p.monetizationType}`}
                    href={p.link ?? fallbackSearchUrl ?? '#'}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1 rounded-lg border text-xs font-medium transition-opacity hover:opacity-90 ${getMonetizationPillClass(p.monetizationType)}`}
                  >
                    <span>{p.providerName}</span>
                    <span className="opacity-75 text-[10px] uppercase">
                      {getMonetizationLabel(p.monetizationType, language)}
                    </span>
                  </a>
                ))}
                {fallbackSearchUrl && (
                  <a
                    href={fallbackSearchUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg br-btn-secondary text-xs text-br-ink-2 hover:text-br-ink"
                  >
                    <span>{t('upnext.findWhereToWatch')}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            {/* Notes */}
            {item.notes && (
              <p className="text-xs text-br-ink br-recessed rounded-xl px-3.5 py-2.5">
                {t('upnext.notePrefix', { note: item.notes })}
              </p>
            )}

            {/* Trailer */}
            {showTrailerPlayer && extra?.trailerYoutubeId && (
              <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-br-line">
                <iframe
                  title={`${item.title} Trailer`}
                  src={`https://www.youtube.com/embed/${encodeURIComponent(extra.trailerYoutubeId)}?autoplay=1`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full"
                />
              </div>
            )}

            {/* Synopsis */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink-2">
                  {t('detail.synopsis')}
                </h3>
                {extra?.trailerYoutubeId ? (
                  <button
                    type="button"
                    onClick={() => setShowTrailerPlayer((s) => !s)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-br-red-text hover:underline cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    {showTrailerPlayer
                      ? t('detail.hideTrailer')
                      : t('detail.playTrailer')}
                  </button>
                ) : (
                  <a
                    href={trailerHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-br-ink-2 hover:text-br-red-text"
                  >
                    <Play className="w-3 h-3" />
                    {t('detail.findTrailer')}
                  </a>
                )}
              </div>

              {detailQuery.isLoading && !overview ? (
                <div className="flex items-center gap-2 text-xs text-br-ink-3">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-br-cyan-text" />
                  {t('detail.loadingSynopsis')}
                </div>
              ) : overview ? (
                <p className="text-xs sm:text-sm text-br-ink leading-relaxed">
                  {overview}
                </p>
              ) : (
                <p className="text-xs text-br-ink-3 italic">
                  {t('detail.noSynopsis')}
                </p>
              )}
            </div>

            {/* Director & Cast */}
            {((extra?.director && extra.director.length > 0) ||
              (extra?.cast && extra.cast.length > 0)) && (
              <div className="space-y-2 pt-1 text-xs">
                {extra?.director && extra.director.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-br-ink-3 font-medium">
                      {t('detail.director')}:
                    </span>
                    <span className="text-br-ink">
                      {extra.director.join(', ')}
                    </span>
                  </div>
                )}
                {extra?.cast && extra.cast.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-br-ink-3 font-medium">
                      <Users className="w-3 h-3" />
                      {t('detail.cast')}:
                    </span>
                    <span className="text-br-ink-2">
                      {extra.cast.slice(0, 8).join(', ')}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Action Bar */}
            <div className="pt-3 border-t border-br-line-subtle flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {queueIndex > 0 && onMoveToTop && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      onMoveToTop(item);
                      onClose();
                    }}
                    className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-br-cyan-soft hover:bg-br-cyan-soft-hover text-br-cyan-text border border-br-cyan-line text-xs font-semibold cursor-pointer"
                  >
                    <ArrowUpToLine className="w-3.5 h-3.5" />
                    {t('calendar.moveToUpNext')}
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleRequestComplete}
                  className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-br-success-soft hover:bg-br-success-soft-hover text-br-success-text border border-br-success-line text-xs font-semibold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {item.mediaType === 'series'
                    ? t('upnext.finishSeries')
                    : t('upnext.completeAndAdvance')}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(item);
                  }}
                  className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {t('common.edit')}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    onClose();
                    onRequestDelete(item);
                  }}
                  className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-br-danger-soft hover:bg-br-danger-soft-hover text-br-danger-text border border-br-danger-line text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('common.delete')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {!onRequestWatchConfirm && (
        <WatchConfirmModal
          request={localConfirm}
          isBusy={isBusy}
          onCancel={() => setLocalConfirm(null)}
        />
      )}
    </div>
  );
}
