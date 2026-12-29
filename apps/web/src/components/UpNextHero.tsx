import {
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Tv,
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
import {
  dedupeProviders,
  formatEpisodeCode,
  getEpisodeStatusBadge,
  getMonetizationLabel,
  getMonetizationPillClass,
} from '../lib/mediaHelpers';
import { MediaPoster } from './MediaPoster';

interface UpNextHeroProps {
  item: WatchItem | undefined;
  hasNextInQueue?: boolean;
  nextItemTitle?: string;
  isBusy: boolean;
  onComplete: (item: WatchItem) => void;
  onOpenDetail?: (item: WatchItem) => void;
  onEdit: (item: WatchItem) => void;
  onQuickUpdateProgress: (
    item: WatchItem,
    patch: UpdateWatchItemRequest,
  ) => void;
  onWatchEpisodeAndRotate?: (
    item: WatchItem,
    patch: UpdateWatchItemRequest | null,
  ) => void;
  onOpenSearch: () => void;
}

function formatCode(season: number, episode: number): string {
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

export function UpNextHero({
  item,
  hasNextInQueue = false,
  nextItemTitle,
  isBusy,
  onComplete,
  onOpenDetail,
  onEdit,
  onQuickUpdateProgress,
  onWatchEpisodeAndRotate,
  onOpenSearch,
}: UpNextHeroProps) {
  const { t, language } = useI18n();

  if (!item) {
    return (
      <section className="rounded-2xl bg-gradient-to-br from-[#161922] to-[#12151d] border border-zinc-800/80 p-8 text-center space-y-4">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
          <Film className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-zinc-100">
            {t('upnext.emptyTitle')}
          </h2>
          <p className="text-sm text-zinc-400 max-w-md mx-auto">
            {t('upnext.emptyDesc')}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSearch}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {t('upnext.addBtn')}
        </button>
      </section>
    );
  }

  const nextEp = item.mediaInfo?.nextEpisode;
  const epBadge = getEpisodeStatusBadge(nextEp?.releaseStatus, language);
  const epCode = formatEpisodeCode(nextEp);
  const providers = dedupeProviders(item.mediaInfo?.watchProviders);
  const fallbackSearchUrl = item.mediaInfo?.fallbackSearchUrl;

  const currentSeason = Math.max(1, item.seriesProgress?.currentSeason ?? 1);
  const currentEpisode = Math.max(0, item.seriesProgress?.currentEpisode ?? 0);
  const watchedMinutes = item.movieProgress?.watchedMinutes ?? 0;
  const totalMinutes = item.movieProgress?.totalMinutes;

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

  const handleBumpSeason = () => {
    if (!nextSeasonStep || nextSeasonStep.blocked) return;
    onQuickUpdateProgress(item, {
      status: 'watching',
      seriesProgress: nextSeasonStep.progress,
    });
  };

  const handleWatchAndRotate = () => {
    if (!onWatchEpisodeAndRotate) return;
    if (forwardStep && !forwardStep.blocked) {
      onWatchEpisodeAndRotate(item, {
        status: 'watching',
        seriesProgress: forwardStep.progress,
      });
    } else {
      onWatchEpisodeAndRotate(item, null);
    }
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

  const seasonInfo = seriesBounds?.seasonsByNumber.get(currentSeason);

  return (
    <section
      aria-label="Up Next"
      className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1b1f2b] via-[#161922] to-[#12141c] border border-amber-500/25 shadow-xl shadow-black/40 p-4 sm:p-6"
    >
      <div className="grid grid-cols-[5.75rem_minmax(0,1fr)] sm:grid-cols-[9rem_minmax(0,1fr)] sm:grid-rows-[auto_auto_1fr] gap-x-3.5 gap-y-3.5 sm:gap-x-5 sm:gap-y-4 items-start">
        {/* Poster: sits alongside title on mobile, spans full card height on sm+ */}
        {onOpenDetail ? (
          <button
            type="button"
            onClick={() => onOpenDetail(item)}
            aria-label={t('calendar.openDetailsHint', { title: item.title })}
            className="w-[5.75rem] sm:w-36 aspect-[2/3] rounded-xl shadow-lg sm:row-span-3 overflow-hidden focus:outline-none focus:ring-2 focus:ring-amber-400/70 group cursor-pointer"
          >
            <MediaPoster
              src={item.posterUrl}
              title={item.title}
              mediaType={item.mediaType}
              year={item.year}
              size="lg"
              decorative={false}
              className="w-full h-full group-hover:brightness-110 transition-[filter]"
            />
          </button>
        ) : (
          <MediaPoster
            src={item.posterUrl}
            title={item.title}
            mediaType={item.mediaType}
            year={item.year}
            size="lg"
            decorative={false}
            className="w-[5.75rem] sm:w-36 aspect-[2/3] rounded-xl shadow-lg sm:row-span-3"
          />
        )}

        {/* Header: Badges + Title + Next Ep Subtitle */}
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider bg-amber-500 text-zinc-950">
              {t('upnext.badge')}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-medium bg-zinc-800/90 text-zinc-300 border border-zinc-700/70">
              {item.mediaType === 'series' ? (
                <>
                  <Tv className="w-3 h-3 text-amber-400" /> {t('common.series')}
                </>
              ) : (
                <>
                  <Film className="w-3 h-3 text-amber-400" /> {t('common.movie')}
                </>
              )}
              {item.year ? ` · ${item.year}` : ''}
            </span>

            {item.mediaType === 'series' && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-medium ${epBadge.className}`}
              >
                <Calendar className="w-3 h-3 shrink-0" />
                <span>
                  {epBadge.label}
                  {epCode ? ` · ${epCode}` : ''}
                  {nextEp?.airDate ? ` (${nextEp.airDate})` : ''}
                </span>
              </span>
            )}
          </div>

          <div>
            {onOpenDetail ? (
              <button
                type="button"
                onClick={() => onOpenDetail(item)}
                className="text-left text-lg sm:text-2xl font-bold text-zinc-100 hover:text-amber-300 leading-tight break-words transition-colors cursor-pointer"
              >
                {item.title}
              </button>
            ) : (
              <h2 className="text-lg sm:text-2xl font-bold text-zinc-100 leading-tight break-words">
                {item.title}
              </h2>
            )}
            {nextEp?.title && (
              <p className="text-xs text-amber-300/90 mt-1 line-clamp-2">
                {t('upnext.nextLatestEp', { title: nextEp.title })}
              </p>
            )}
          </div>
        </div>

        {/* Full-width on mobile, column 2 on sm+: Overview, Notes, Progress, Providers */}
        <div className="col-span-2 sm:col-span-1 sm:col-start-2 min-w-0 space-y-3">
          {(item.overview || item.notes) && (
            <div className="space-y-2">
              {item.overview && (
                <p className="text-xs sm:text-sm text-zinc-400 line-clamp-2 leading-relaxed">
                  {item.overview}
                </p>
              )}
              {item.notes && (
                <p className="text-xs text-zinc-300 bg-zinc-900/70 border border-zinc-800 rounded-lg px-3 py-2">
                  {t('upnext.notePrefix', { note: item.notes })}
                </p>
              )}
            </div>
          )}

          {/* Progress Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {item.mediaType === 'series' ? (
              <>
                <span className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl bg-[#0d0f14] border border-zinc-800 text-xs font-medium text-zinc-200">
                  {currentEpisode === 0
                    ? t('upnext.notStarted')
                    : t('upnext.watchedCode', {
                        code: formatCode(currentSeason, currentEpisode),
                      })}
                  {seasonInfo && seasonInfo.episodeCount > 0 && currentEpisode > 0
                    ? t('upnext.epsSuffix', { count: seasonInfo.episodeCount })
                    : ''}
                </span>

                <button
                  type="button"
                  disabled={isBusy || !backwardStep || backwardStep.blocked}
                  onClick={handleUndoEpisode}
                  aria-label="Revert 1 episode"
                  title="Undo last episode (-1 Ep)"
                  className="inline-flex items-center gap-1 min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 active:scale-95 disabled:opacity-40 text-xs font-medium text-zinc-300 border border-zinc-700/80 transition-all cursor-pointer"
                >
                  <Minus className="w-3 h-3" />1 Ep
                </button>

                <button
                  type="button"
                  disabled={isBusy || !forwardStep || forwardStep.blocked}
                  onClick={handleBumpEpisode}
                  title={
                    forwardStep?.reason === 'not_aired_yet'
                      ? 'Episode 1 has not aired yet'
                      : forwardStep?.reason === 'caught_up'
                        ? `Caught up to latest released episode${epCode ? ` (waiting for ${epCode})` : ''}`
                        : 'Mark next episode watched (+1 Ep)'
                  }
                  className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 disabled:opacity-40 text-xs font-semibold text-amber-300 border border-zinc-700 transition-all cursor-pointer"
                >
                  +1 Ep
                </button>

                <button
                  type="button"
                  disabled={
                    isBusy || !nextSeasonStep || nextSeasonStep.blocked
                  }
                  onClick={handleBumpSeason}
                  className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800/70 hover:bg-zinc-700 active:scale-95 disabled:opacity-40 text-xs font-medium text-zinc-300 border border-zinc-700/70 transition-all cursor-pointer"
                >
                  {t('upnext.nextSeason')}
                </button>

                {isOverMaxReleased && seriesBounds?.maxReleased && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleClampToLatest}
                    className="inline-flex items-center gap-1 min-h-9 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 active:scale-95 text-xs font-medium text-rose-300 border border-rose-500/30 transition-all cursor-pointer"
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
                <span className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl bg-[#0d0f14] border border-zinc-800 text-xs font-medium text-zinc-200">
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
                    className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 active:scale-95 disabled:opacity-50 text-xs font-medium text-zinc-300 border border-zinc-700/80 transition-all cursor-pointer"
                  >
                    -15 min
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleBumpMinutes(15)}
                  className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 disabled:opacity-50 text-xs font-semibold text-amber-300 border border-zinc-700 transition-all cursor-pointer"
                >
                  +15 min
                </button>
              </>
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
        </div>

        {/* Primary Actions: thumb-friendly full-width primary CTA on mobile, inline row on sm+ */}
        <div className="col-span-2 sm:col-span-1 sm:col-start-2 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 pt-1">
          {item.mediaType === 'series' &&
          hasNextInQueue &&
          onWatchEpisodeAndRotate ? (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleWatchAndRotate}
                title={
                  nextItemTitle
                    ? `Moves ${nextItemTitle} to Up Next #1 while keeping ${item.title} in your queue`
                    : 'Rotate to the next title in your queue'
                }
                className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-all cursor-pointer min-w-0"
              >
                <ArrowRightLeft className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {forwardStep && !forwardStep.blocked
                    ? `${t('upnext.watchEpAndNext')}${nextItemTitle ? ` (${nextItemTitle})` : ''}`
                    : `${t('upnext.rotateToNext')}${nextItemTitle ? ` (${nextItemTitle})` : ''}`}
                </span>
              </button>

              <div className="grid grid-cols-2 sm:flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onComplete(item)}
                  className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-[0.99] disabled:opacity-50 text-emerald-300 text-sm font-medium border border-emerald-500/30 transition-all cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t('upnext.finishSeries')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onEdit(item)}
                  className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 active:scale-[0.99] text-zinc-200 text-sm font-medium border border-zinc-700/80 transition-all cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('common.edit')}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onComplete(item)}
                className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {item.mediaType === 'series'
                    ? t('upnext.finishSeries')
                    : t('upnext.completeAndAdvance')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onEdit(item)}
                className="w-full sm:w-auto min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 active:scale-[0.99] text-zinc-200 text-sm font-medium border border-zinc-700/80 transition-all cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span>{t('common.edit')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
