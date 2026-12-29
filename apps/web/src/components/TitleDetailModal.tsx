import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  Check,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Loader2,
  Play,
  Plus,
  Star,
  Tv,
  Users,
  X,
} from 'lucide-react';
import type { MediaSearchResult } from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { api } from '../lib/api';
import { MediaPoster } from './MediaPoster';

interface TitleDetailModalProps {
  item: MediaSearchResult | null;
  queueStatus: 'none' | 'queued' | 'completed';
  isAdding: boolean;
  onClose: () => void;
  onAdd: (item: MediaSearchResult) => Promise<void>;
}

export function TitleDetailModal({
  item,
  queueStatus,
  isAdding,
  onClose,
  onAdd,
}: TitleDetailModalProps) {
  const [showTrailerPlayer, setShowTrailerPlayer] = useState(false);
  const { t, formatGenre } = useI18n();

  useEffect(() => {
    setShowTrailerPlayer(false);
  }, [item?.externalIds.imdbId, item?.title]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  const needsDetailFetch = Boolean(
    item?.externalIds.imdbId &&
      (!item.overview ||
        !item.cast?.length ||
        !item.trailerYoutubeId ||
        !item.genres?.length),
  );

  const detailQuery = useQuery({
    queryKey: ['media-details', item?.mediaType, item?.externalIds.imdbId],
    queryFn: ({ signal }) =>
      api.getMediaDetails(item!.mediaType, item!.externalIds.imdbId!, signal),
    enabled: Boolean(item && needsDetailFetch),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  if (!item) return null;

  const enriched: MediaSearchResult = detailQuery.data?.item
    ? {
        ...item,
        ...detailQuery.data.item,
        posterUrl: item.posterUrl ?? detailQuery.data.item.posterUrl,
        overview: detailQuery.data.item.overview ?? item.overview,
        genres: detailQuery.data.item.genres?.length
          ? detailQuery.data.item.genres
          : item.genres,
        trailerYoutubeId:
          detailQuery.data.item.trailerYoutubeId ?? item.trailerYoutubeId,
        trailerUrl:
          detailQuery.data.item.trailerYoutubeId
            ? detailQuery.data.item.trailerUrl
            : (item.trailerUrl ?? detailQuery.data.item.trailerUrl),
      }
    : item;

  const fallbackYoutubeUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${enriched.title}${enriched.year ? ` ${enriched.year}` : ''} official trailer`,
  )}`;
  const trailerHref = enriched.trailerUrl ?? fallbackYoutubeUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${enriched.title} details`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-[#141720] border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header / Backdrop */}
        <div className="relative p-5 border-b border-zinc-800/80 bg-gradient-to-b from-[#1b2030] to-[#141720]">
          <button
            type="button"
            aria-label="Close title details"
            onClick={onClose}
            className="absolute right-4 top-4 p-1.5 rounded-lg bg-zinc-900/80 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex gap-4 pr-8">
            <MediaPoster
              src={enriched.posterUrl}
              title={enriched.title}
              mediaType={enriched.mediaType}
              year={enriched.year}
              size="lg"
              className="shrink-0 w-24 h-36 sm:w-28 sm:h-42 rounded-xl shadow-lg"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] uppercase font-bold tracking-wider ${
                    enriched.mediaType === 'series'
                      ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {enriched.mediaType === 'series' ? (
                    <Tv className="w-3 h-3" />
                  ) : (
                    <Film className="w-3 h-3" />
                  )}
                  {enriched.mediaType === 'series'
                    ? t('common.series')
                    : t('common.movie')}
                </span>
                {enriched.year && (
                  <span className="text-xs font-medium text-zinc-400">
                    {enriched.year}
                  </span>
                )}
                {enriched.runtimeMinutes && (
                  <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                    <Clock className="w-3 h-3 text-zinc-500" />
                    {enriched.runtimeMinutes} min
                  </span>
                )}
                {enriched.imdbRating !== undefined && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-300">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {enriched.imdbRating.toFixed(1)}
                  </span>
                )}
              </div>

              <h2 className="text-lg sm:text-xl font-bold text-zinc-100 leading-tight">
                {enriched.title}
              </h2>

              {enriched.genres && enriched.genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {enriched.genres.map((g) => (
                    <span
                      key={g}
                      className="px-2 py-0.5 rounded-full bg-zinc-800/90 border border-zinc-700/70 text-[11px] text-zinc-300"
                    >
                      {formatGenre(g)}
                    </span>
                  ))}
                </div>
              )}

              {enriched.country && (
                <p className="inline-flex items-center gap-1 text-xs text-zinc-400">
                  <Globe className="w-3.5 h-3.5 text-zinc-500" />
                  {enriched.country}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Inline YouTube Trailer Embed */}
          {showTrailerPlayer && enriched.trailerYoutubeId && (
            <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-zinc-800">
              <iframe
                title={`${enriched.title} Trailer`}
                src={`https://www.youtube.com/embed/${encodeURIComponent(enriched.trailerYoutubeId)}?autoplay=1`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full"
              />
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            {queueStatus === 'queued' ? (
              <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-semibold">
                <Check className="w-4 h-4" />
                {t('detail.alreadyInQueue')}
              </span>
            ) : queueStatus === 'completed' ? (
              <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-xs font-semibold">
                <Check className="w-4 h-4" />
                {t('detail.alreadyWatched')}
              </span>
            ) : (
              <button
                type="button"
                disabled={isAdding}
                onClick={() => void onAdd(enriched)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
              >
                {isAdding ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                {t('detail.addToQueue')}
              </button>
            )}

            {enriched.trailerYoutubeId && (
              <button
                type="button"
                onClick={() => setShowTrailerPlayer((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-semibold text-xs transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {showTrailerPlayer
                  ? t('detail.hideTrailer')
                  : t('detail.playTrailer')}
              </button>
            )}

            <a
              href={trailerHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 font-medium text-xs transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {enriched.trailerYoutubeId
                ? t('detail.openYoutube')
                : t('detail.findTrailer')}
            </a>

            {enriched.externalIds.imdbId && (
              <a
                href={`https://www.imdb.com/title/${enriched.externalIds.imdbId}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#0d0f14] hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800 text-xs transition-colors"
              >
                IMDb
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {/* Synopsis */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {t('detail.synopsis')}
            </h3>
            {detailQuery.isFetching && !enriched.overview ? (
              <p className="text-xs text-zinc-500 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t('detail.loadingSynopsis')}
              </p>
            ) : enriched.overview ? (
              <p className="text-sm text-zinc-200 leading-relaxed">
                {enriched.overview}
              </p>
            ) : (
              <p className="text-xs text-zinc-500 italic">
                {t('detail.noSynopsis')}
              </p>
            )}
          </div>

          {/* Credits & Awards */}
          {(enriched.director?.length ||
            enriched.cast?.length ||
            enriched.awards) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-800/80">
              {enriched.director && enriched.director.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {t('detail.director')}
                  </p>
                  <p className="text-xs text-zinc-200">
                    {enriched.director.join(', ')}
                  </p>
                </div>
              )}

              {enriched.cast && enriched.cast.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {t('detail.cast')}
                  </p>
                  <p className="text-xs text-zinc-200">
                    {enriched.cast.join(', ')}
                  </p>
                </div>
              )}

              {enriched.awards && (
                <div className="sm:col-span-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-2 text-xs text-amber-200">
                  <Award className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{enriched.awards}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
