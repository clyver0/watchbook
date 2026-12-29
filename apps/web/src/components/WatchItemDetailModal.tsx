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
  compareEpisodePointers,
  getSeriesEpisodeBounds,
  isSeriesCaughtUp,
  stepSeriesEpisode,
  stepSeriesSeason,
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

interface WatchItemDetailModalProps {
  item: WatchItem | null;
  queueIndex?: number;
  skippedEpisodes?: string[];
  isBusy: boolean;
  onClose: () => void;
  onMoveToTop?: (item: WatchItem) => void;
  onComplete: (item: WatchItem) => void;
  onQuickUpdateProgress: (
    item: WatchItem,
    patch: UpdateWatchItemRequest,
  ) => void;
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
  isBusy,
  onClose,
  onMoveToTop,
  onComplete,
  onQuickUpdateProgress,
  onEdit,
  onRequestDelete,
  onRestoreSkippedEpisodes,
}: WatchItemDetailModalProps) {
  const { t, language, formatGenre } = useI18n();
  const [showTrailerPlayer, setShowTrailerPlayer] = useState(false);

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
    onQuickUpdateProgress(item, {
      status: 'watching',
      seriesProgress: forwardStep.progress,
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
    onQuickUpdateProgress(item, {
      status: 'watching',
      seriesProgress: nextSeasonStep.progress,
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
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-[#141720] border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-2.5 sm:py-3 border-b border-zinc-800/80 bg-[#181c28] flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-zinc-700/90 mx-auto"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {queueIndex >= 0 && (
                <span className="shrink-0 px-2 py-0.5 rounded-md bg-amber-500 text-zinc-950 text-[10px] font-bold">
                  #{queueIndex + 1}
                </span>
              )}
              <span
                className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] uppercase font-bold tracking-wider ${
                  item.mediaType === 'series'
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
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
                <span className="text-xs font-medium text-zinc-400">
                  {item.year}
                </span>
              )}
              {extra?.imdbRating !== undefined && (
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-300">
                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                  {extra.imdbRating.toFixed(1)}
                </span>
              )}
              {item.rating !== undefined && (
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-300">
                  ★ {item.rating}/10
                </span>
              )}
            </div>

            <button
              type="button"
              aria-label={t('common.close')}
              onClick={onClose}
              className="shrink-0 w-9 h-9 flex items-center justify-center rounded-xl bg-zinc-900/80 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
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
          <div className="relative p-4 sm:p-5 border-b border-zinc-800/70 bg-gradient-to-b from-[#1b2030] to-[#141720] overflow-hidden">
            {extra?.backgroundUrl && (
              <>
                <img
                  src={extra.backgroundUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none select-none"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-[#141720]/60 via-[#141720]/85 to-[#141720] pointer-events-none" />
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
                <h2 className="text-lg sm:text-xl font-bold text-zinc-100 leading-tight break-words">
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
                      <p className="text-xs text-amber-300/90">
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
                        className="px-2 py-0.5 rounded-full bg-zinc-800/90 border border-zinc-700/70 text-[11px] text-zinc-300"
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
            <div className="p-3.5 rounded-xl bg-[#0d0f14] border border-zinc-800/80 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {item.mediaType === 'series' ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl bg-[#161922] border border-zinc-800 text-xs font-medium text-zinc-200">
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
                      className="inline-flex items-center gap-1 min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 disabled:opacity-40 text-xs font-medium text-zinc-300 border border-zinc-700/80 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />1 Ep
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || !forwardStep || forwardStep.blocked}
                      onClick={handleBumpEpisode}
                      className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-semibold text-amber-300 border border-zinc-700 cursor-pointer"
                    >
                      +1 Ep
                    </button>

                    <button
                      type="button"
                      disabled={
                        isBusy || !nextSeasonStep || nextSeasonStep.blocked
                      }
                      onClick={handleBumpSeason}
                      className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800/70 hover:bg-zinc-700 disabled:opacity-40 text-xs font-medium text-zinc-300 border border-zinc-700/70 cursor-pointer"
                    >
                      {t('upnext.nextSeason')}
                    </button>

                    {isOverMaxReleased && seriesBounds?.maxReleased && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleClampToLatest}
                        className="inline-flex items-center gap-1 min-h-9 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-300 border border-rose-500/30 cursor-pointer"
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
                      <span className="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-medium text-emerald-300">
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
                    <span className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl bg-[#161922] border border-zinc-800 text-xs font-medium text-zinc-200">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      {totalMinutes
                        ? `${watchedMinutes} min / ${totalMinutes} min`
                        : t('upnext.minWatched', { min: watchedMinutes })}
                    </span>
                    {watchedMinutes > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleBumpMinutes(-15)}
                        className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium text-zinc-300 border border-zinc-700/80 cursor-pointer"
                      >
                        -15 min
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleBumpMinutes(15)}
                      className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-semibold text-amber-300 border border-zinc-700 cursor-pointer"
                    >
                      +15 min
                    </button>
                  </>
                )}
              </div>

              {skippedEpisodes.length > 0 && onRestoreSkippedEpisodes && (
                <div className="pt-2 border-t border-zinc-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-400">
                    {t('calendar.skippedEpisodesInfo', {
                      count: skippedEpisodes.length,
                      codes: skippedEpisodes.join(', '),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRestoreSkippedEpisodes(item.id)}
                    className="text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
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
                    className="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700/70 text-xs text-zinc-300"
                  >
                    <span>{t('upnext.findWhereToWatch')}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            {/* Notes */}
            {item.notes && (
              <p className="text-xs text-zinc-300 bg-zinc-900/70 border border-zinc-800 rounded-xl px-3.5 py-2.5">
                {t('upnext.notePrefix', { note: item.notes })}
              </p>
            )}

            {/* Trailer */}
            {showTrailerPlayer && extra?.trailerYoutubeId && (
              <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-zinc-800">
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
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  {t('detail.synopsis')}
                </h3>
                {extra?.trailerYoutubeId ? (
                  <button
                    type="button"
                    onClick={() => setShowTrailerPlayer((s) => !s)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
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
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-amber-300"
                  >
                    <Play className="w-3 h-3" />
                    {t('detail.findTrailer')}
                  </a>
                )}
              </div>

              {detailQuery.isLoading && !overview ? (
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                  {t('detail.loadingSynopsis')}
                </div>
              ) : overview ? (
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  {overview}
                </p>
              ) : (
                <p className="text-xs text-zinc-500 italic">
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
                    <span className="text-zinc-500 font-medium">
                      {t('detail.director')}:
                    </span>
                    <span className="text-zinc-200">
                      {extra.director.join(', ')}
                    </span>
                  </div>
                )}
                {extra?.cast && extra.cast.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-zinc-500 font-medium">
                      <Users className="w-3 h-3" />
                      {t('detail.cast')}:
                    </span>
                    <span className="text-zinc-300">
                      {extra.cast.slice(0, 8).join(', ')}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Action Bar */}
            <div className="pt-3 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {queueIndex > 0 && onMoveToTop && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      onMoveToTop(item);
                      onClose();
                    }}
                    className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold cursor-pointer"
                  >
                    <ArrowUpToLine className="w-3.5 h-3.5" />
                    {t('calendar.moveToUpNext')}
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    onComplete(item);
                    onClose();
                  }}
                  className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold cursor-pointer"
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
                  className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-medium cursor-pointer"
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
                  className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('common.delete')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
