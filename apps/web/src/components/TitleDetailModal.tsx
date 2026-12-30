import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Images,
  Loader2,
  Play,
  Plus,
  Star,
  Trash2,
  Tv,
  Users,
  X,
} from 'lucide-react';
import type {
  IsoDateString,
  MediaImage,
  MediaPersonRole,
  MediaSearchResult,
  SchedulePrefs,
  UpdateWatchItemRequest,
  WatchItem,
} from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { api } from '../lib/api';
import { MediaPoster } from './MediaPoster';
import { QuickScheduleBar, type QuickAddOptions } from './QuickScheduleBar';

interface TitleDetailModalProps {
  item: MediaSearchResult | null;
  queueStatus: 'none' | 'queued' | 'completed';
  existingItem?: WatchItem;
  schedulePrefs?: SchedulePrefs;
  isAdding: boolean;
  isRemoving?: boolean;
  onClose: () => void;
  onAdd: (
    item: MediaSearchResult,
    quickOptions?: QuickAddOptions,
  ) => Promise<void>;
  onRemove?: (item: MediaSearchResult) => Promise<void> | void;
  onUpdateItem?: (
    itemId: string,
    patch: UpdateWatchItemRequest,
  ) => Promise<unknown>;
  onMoveToTop?: (itemId: string) => Promise<unknown>;
  onSelectPerson?: (name: string, role?: MediaPersonRole) => void;
}

export function TitleDetailModal({
  item,
  queueStatus,
  existingItem,
  schedulePrefs,
  isAdding,
  isRemoving = false,
  onClose,
  onAdd,
  onRemove,
  onUpdateItem,
  onMoveToTop,
  onSelectPerson,
}: TitleDetailModalProps) {
  const [showTrailerPlayer, setShowTrailerPlayer] = useState(false);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);
  const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(
    () => new Set(),
  );
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [quickOptions, setQuickOptions] = useState<QuickAddOptions>({
    scheduledDate: null,
  });
  const { t, formatGenre } = useI18n();

  useEffect(() => {
    setShowTrailerPlayer(false);
    setActivePhotoIndex(null);
    setFailedImageUrls(new Set());
    setBackdropFailed(false);
    setQuickOptions(
      existingItem
        ? {
            scheduledDate: existingItem.scheduledDate ?? null,
            placeAtTop: existingItem.position === 0,
            status: existingItem.status === 'watching' ? 'watching' : 'queued',
            currentSeason: existingItem.seriesProgress?.currentSeason ?? 1,
            currentEpisode: existingItem.seriesProgress?.currentEpisode ?? 0,
            notes: existingItem.notes ?? '',
          }
        : { scheduledDate: null },
    );
  }, [item?.externalIds.imdbId, item?.title, existingItem?.id]);

  const needsDetailFetch = Boolean(
    item?.externalIds.imdbId &&
      (!item.overview ||
        !item.cast?.length ||
        !item.trailerYoutubeId ||
        !item.genres?.length ||
        !item.images?.length),
  );

  const detailQuery = useQuery({
    queryKey: ['media-details', item?.mediaType, item?.externalIds.imdbId],
    queryFn: ({ signal }) =>
      api.getMediaDetails(
        item!.mediaType,
        item!.externalIds.imdbId!,
        signal,
        item!.externalIds.tmdbId,
      ),
    enabled: Boolean(item && needsDetailFetch),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const enriched: MediaSearchResult | null = item
    ? detailQuery.data?.item
      ? {
          ...item,
          ...detailQuery.data.item,
          posterUrl: item.posterUrl ?? detailQuery.data.item.posterUrl,
          backgroundUrl:
            detailQuery.data.item.backgroundUrl ?? item.backgroundUrl,
          images: detailQuery.data.item.images?.length
            ? detailQuery.data.item.images
            : item.images,
          overview: detailQuery.data.item.overview ?? item.overview,
          genres: detailQuery.data.item.genres?.length
            ? detailQuery.data.item.genres
            : item.genres,
          trailerYoutubeId:
            detailQuery.data.item.trailerYoutubeId ?? item.trailerYoutubeId,
          trailerUrl: detailQuery.data.item.trailerYoutubeId
            ? detailQuery.data.item.trailerUrl
            : (item.trailerUrl ?? detailQuery.data.item.trailerUrl),
        }
      : item
    : null;

  const galleryPhotos = useMemo<MediaImage[]>(() => {
    if (!enriched) return [];
    const list: MediaImage[] = [];
    const seen = new Set<string>();
    const pushIfValid = (img: MediaImage) => {
      const url = img.url.trim();
      if (!url || seen.has(url) || failedImageUrls.has(url)) return;
      seen.add(url);
      list.push(img);
    };
    if (enriched.images?.length) {
      for (const img of enriched.images) {
        pushIfValid(img);
      }
    } else if (enriched.backgroundUrl?.trim()) {
      pushIfValid({ url: enriched.backgroundUrl.trim(), kind: 'backdrop' });
    }
    return list;
  }, [enriched, failedImageUrls]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activePhotoIndex !== null) {
          e.stopPropagation();
          setActivePhotoIndex(null);
          return;
        }
        onClose();
      } else if (activePhotoIndex !== null && galleryPhotos.length > 1) {
        if (e.key === 'ArrowRight') {
          setActivePhotoIndex((prev) =>
            prev === null ? null : (prev + 1) % galleryPhotos.length,
          );
        } else if (e.key === 'ArrowLeft') {
          setActivePhotoIndex((prev) =>
            prev === null
              ? null
              : (prev - 1 + galleryPhotos.length) % galleryPhotos.length,
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose, activePhotoIndex, galleryPhotos.length]);

  if (!enriched) return null;

  const headerBackdropUrl =
    !backdropFailed
      ? (enriched.backgroundUrl ??
          galleryPhotos.find((p) => p.kind === 'backdrop')?.url)
      : undefined;

  const activePhoto =
    activePhotoIndex !== null && galleryPhotos[activePhotoIndex]
      ? galleryPhotos[activePhotoIndex]
      : null;

  const markImageFailed = (url: string) => {
    setFailedImageUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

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
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden">
        {/* Compact Sticky Sheet Top Bar */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-2.5 sm:py-3 br-modal-header flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span
                className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] uppercase font-bold tracking-wider ${
                  enriched.mediaType === 'series'
                    ? 'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line'
                    : 'bg-br-red-soft text-br-red-text border border-br-red-line'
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
                <span className="text-xs font-medium text-br-ink-2 shrink-0">
                  {enriched.year}
                </span>
              )}
              {enriched.runtimeMinutes && (
                <span className="inline-flex items-center gap-1 text-xs text-br-ink-2 shrink-0">
                  <Clock className="w-3 h-3 text-br-ink-3" />
                  {enriched.runtimeMinutes} min
                </span>
              )}
              {enriched.imdbRating !== undefined && (
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-br-gold-soft border border-br-gold-line text-xs font-semibold text-br-gold-text">
                  <Star className="w-3 h-3 fill-br-gold text-br-gold" />
                  {enriched.imdbRating.toFixed(1)}
                </span>
              )}
            </div>

            <button
              type="button"
              aria-label="Close title details"
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl bg-br-base/80 text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body (Hero Backdrop + Poster + Synopsis + Photos + Credits scroll smoothly) */}
        <div className="overflow-y-auto overscroll-contain flex-1">
          {/* Hero Backdrop + Poster Header */}
          <div className="relative p-4 sm:p-5 border-b border-br-line-subtle bg-gradient-to-b from-br-raised to-br-surface overflow-hidden">
            {headerBackdropUrl && (
              <>
                <img
                  src={headerBackdropUrl}
                  alt=""
                  aria-hidden="true"
                  onError={() => setBackdropFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none select-none"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-br-surface/60 via-br-surface/82 to-br-surface pointer-events-none" />
              </>
            )}

            <div className="relative z-10 flex gap-3.5 sm:gap-4 items-start">
              <MediaPoster
                src={enriched.posterUrl}
                title={enriched.title}
                mediaType={enriched.mediaType}
                year={enriched.year}
                size="lg"
                className="shrink-0 w-24 h-36 sm:w-28 sm:h-42 rounded-xl shadow-lg"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <h2 className="text-lg sm:text-xl font-bold text-br-ink leading-tight break-words">
                  {enriched.title}
                </h2>

                {enriched.genres && enriched.genres.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {enriched.genres.map((g) => (
                      <span
                        key={g}
                        className="px-2 py-0.5 rounded-full bg-br-raised/90 border border-br-line text-[11px] text-br-ink-2"
                      >
                        {formatGenre(g)}
                      </span>
                    ))}
                  </div>
                )}

                {enriched.country && (
                  <p className="inline-flex items-center gap-1 text-xs text-br-ink-2">
                    <Globe className="w-3.5 h-3.5 text-br-ink-3 shrink-0" />
                    <span>{enriched.country}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Inline YouTube Trailer Embed */}
            {showTrailerPlayer && enriched.trailerYoutubeId && (
              <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-br-line">
                <iframe
                  title={`${enriched.title} Trailer`}
                  src={`https://www.youtube.com/embed/${encodeURIComponent(enriched.trailerYoutubeId)}?autoplay=1`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full"
                />
              </div>
            )}

            {/* Secondary Media Links (Trailer / YouTube / IMDb) */}
            <div className="flex flex-wrap items-center gap-2">
              {enriched.trailerYoutubeId && (
                <button
                  type="button"
                  onClick={() => setShowTrailerPlayer((prev) => !prev)}
                  className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-br-red-soft hover:bg-br-red-soft-hover text-br-red-text border border-br-red-line font-semibold text-xs transition-colors cursor-pointer"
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
                className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl br-btn-secondary font-medium text-xs"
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
                  className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl br-recessed hover:bg-br-overlay text-br-ink-2 hover:text-br-ink text-xs transition-colors"
                >
                  IMDb
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

          {/* Synopsis */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink-2">
              {t('detail.synopsis')}
            </h3>
            {detailQuery.isFetching && !enriched.overview ? (
              <p className="text-xs text-br-ink-3 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-br-cyan-text" />
                {t('detail.loadingSynopsis')}
              </p>
            ) : enriched.overview ? (
              <p className="text-sm text-br-ink leading-relaxed">
                {enriched.overview}
              </p>
            ) : (
              <p className="text-xs text-br-ink-3 italic">
                {t('detail.noSynopsis')}
              </p>
            )}
          </div>

          {/* Photos Gallery */}
          {(galleryPhotos.length > 0 || detailQuery.isFetching) && (
            <div className="space-y-2 pt-2 border-t border-br-line-subtle">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink-2 flex items-center gap-1.5">
                  <Images className="w-3.5 h-3.5 text-br-cyan-text" />
                  {t('detail.photos')}
                  {galleryPhotos.length > 0 && (
                    <span className="text-[11px] font-normal text-br-ink-3">
                      ({galleryPhotos.length})
                    </span>
                  )}
                </h3>
                {detailQuery.isFetching && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-br-ink-3">
                    <Loader2 className="w-3 h-3 animate-spin text-br-cyan-text" />
                    {t('detail.loadingPhotos')}
                  </span>
                )}
              </div>

              {galleryPhotos.length > 0 && (
                <div className="flex gap-2.5 overflow-x-auto pb-1.5 snap-x">
                  {galleryPhotos.map((photo, index) => {
                    const kindLabel =
                      photo.kind === 'still'
                        ? t('detail.still')
                        : photo.kind === 'poster'
                          ? t('detail.poster')
                          : t('detail.backdrop');
                    return (
                      <button
                        key={photo.url}
                        type="button"
                        onClick={() => setActivePhotoIndex(index)}
                        aria-label={t('detail.viewPhoto', {
                          n: index + 1,
                          total: galleryPhotos.length,
                        })}
                        className={`group/photo relative shrink-0 snap-start rounded-xl overflow-hidden border border-br-line hover:border-br-cyan-line bg-br-void br-focus transition-all cursor-pointer ${
                          photo.kind === 'poster'
                            ? 'w-24 h-32'
                            : 'w-44 sm:w-52 h-28 sm:h-32'
                        }`}
                      >
                        <img
                          src={photo.thumbUrl ?? photo.url}
                          alt={photo.caption ?? `${enriched.title} — ${kindLabel}`}
                          loading="lazy"
                          onError={() => markImageFailed(photo.url)}
                          className="w-full h-full object-cover group-hover/photo:scale-105 transition-transform duration-300"
                        />
                        {photo.caption && (
                          <span className="absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-black/90 via-black/60 to-transparent text-[10px] text-br-ink truncate text-left">
                            {photo.caption}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Credits & Awards */}
          {(enriched.director?.length ||
            enriched.writer?.length ||
            enriched.cast?.length ||
            enriched.awards ||
            enriched.awardsSummary?.highlight) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-br-line-subtle">
              {enriched.director && enriched.director.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-br-ink-3">
                    {t('detail.director')}
                  </p>
                  {onSelectPerson ? (
                    <div className="flex flex-wrap gap-1.5">
                      {enriched.director.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => onSelectPerson(name, 'director')}
                          className="min-h-8 px-2.5 py-1 rounded-lg bg-br-raised hover:bg-br-cyan-soft hover:text-br-cyan-text border border-br-line hover:border-br-cyan-line text-xs text-br-ink transition-colors cursor-pointer"
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-br-ink">
                      {enriched.director.join(', ')}
                    </p>
                  )}
                </div>
              )}

              {enriched.writer && enriched.writer.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-br-ink-3">
                    {t('detail.writer')}
                  </p>
                  {onSelectPerson ? (
                    <div className="flex flex-wrap gap-1.5">
                      {enriched.writer.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => onSelectPerson(name, 'writer')}
                          className="min-h-8 px-2.5 py-1 rounded-lg bg-br-raised hover:bg-br-cyan-soft hover:text-br-cyan-text border border-br-line hover:border-br-cyan-line text-xs text-br-ink transition-colors cursor-pointer"
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-br-ink">
                      {enriched.writer.join(', ')}
                    </p>
                  )}
                </div>
              )}

              {enriched.cast && enriched.cast.length > 0 && (
                <div className="space-y-1.5 sm:col-span-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-br-ink-3 flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {t('detail.cast')}
                  </p>
                  {onSelectPerson ? (
                    <div className="flex flex-wrap gap-1.5">
                      {enriched.cast.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => onSelectPerson(name, 'cast')}
                          className="min-h-8 px-2.5 py-1 rounded-lg bg-br-raised hover:bg-br-cyan-soft hover:text-br-cyan-text border border-br-line hover:border-br-cyan-line text-xs text-br-ink transition-colors cursor-pointer"
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-br-ink">
                      {enriched.cast.join(', ')}
                    </p>
                  )}
                </div>
              )}

              {(enriched.awards || enriched.awardsSummary?.highlight) && (
                <div className="sm:col-span-2 p-3 rounded-xl bg-br-gold-soft border border-br-gold-line flex flex-wrap items-center gap-2 text-xs text-br-gold-text">
                  <Award className="w-4 h-4 text-br-gold shrink-0" />
                  {enriched.awardsSummary?.highlight && (
                    <span className="px-2 py-0.5 rounded-full bg-br-gold-soft-hover border border-br-gold-line text-[11px] font-semibold text-br-gold-text">
                      🏆 {enriched.awardsSummary.highlight}
                    </span>
                  )}
                  {enriched.awards && <span>{enriched.awards}</span>}
                </div>
              )}
            </div>
          )}
          </div>
        </div>

        {/* Sticky Primary CTA Footer with Safe Area */}
        <div
          className="shrink-0 px-4 sm:px-5 pt-3 border-t border-br-line-subtle bg-br-surface/95 backdrop-blur-sm"
          style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}
        >
          {queueStatus === 'queued' ? (
            <div className="space-y-3">
              {existingItem && onUpdateItem && (
                <QuickScheduleBar
                  value={quickOptions}
                  onChange={setQuickOptions}
                  mediaType={enriched.mediaType}
                  schedulePrefs={schedulePrefs}
                  compact
                  isBusy={isAdding || isRemoving || isUpdating}
                  isAtTop={existingItem.position === 0}
                  onSelectDateImmediate={async (date: IsoDateString | null) => {
                    setIsUpdating(true);
                    try {
                      await onUpdateItem(existingItem.id, {
                        scheduledDate: date,
                        expectedItemVersion: existingItem.version,
                      });
                    } finally {
                      setIsUpdating(false);
                    }
                  }}
                  onMoveToTopImmediate={
                    onMoveToTop
                      ? async () => {
                          setIsUpdating(true);
                          try {
                            await onMoveToTop(existingItem.id);
                          } finally {
                            setIsUpdating(false);
                          }
                        }
                      : undefined
                  }
                  onSaveExtrasImmediate={async (extras) => {
                    setIsUpdating(true);
                    try {
                      await onUpdateItem(existingItem.id, {
                        status: extras.status,
                        notes: extras.notes?.trim()
                          ? extras.notes.trim()
                          : null,
                        ...(enriched.mediaType === 'series'
                          ? {
                              seriesProgress: {
                                currentSeason: Math.max(
                                  1,
                                  extras.currentSeason ?? 1,
                                ),
                                currentEpisode: Math.max(
                                  0,
                                  extras.currentEpisode ?? 0,
                                ),
                                watchedEpisodes:
                                  existingItem.seriesProgress?.watchedEpisodes,
                                totalEpisodes:
                                  existingItem.seriesProgress?.totalEpisodes,
                              },
                            }
                          : {}),
                        expectedItemVersion: existingItem.version,
                      });
                    } finally {
                      setIsUpdating(false);
                    }
                  }}
                />
              )}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <span className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-br-success-soft text-br-success-text border border-br-success-line text-sm font-semibold">
                  <Check className="w-4 h-4" />
                  {t('detail.alreadyInQueue')}
                </span>
                {onRemove && (
                  <button
                    type="button"
                    disabled={isRemoving}
                    onClick={() => void onRemove(enriched)}
                    className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-br-danger-soft hover:bg-br-danger-soft-hover active:scale-[0.99] disabled:opacity-60 text-br-danger-text border border-br-danger-line font-semibold text-sm transition-all cursor-pointer"
                  >
                    {isRemoving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                    {t('detail.removeFromQueue')}
                  </button>
                )}
              </div>
            </div>
          ) : queueStatus === 'completed' ? (
            <span className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line text-sm font-semibold">
              <Check className="w-4 h-4" />
              {t('detail.alreadyWatched')}
            </span>
          ) : (
            <div className="space-y-3">
              <QuickScheduleBar
                value={quickOptions}
                onChange={setQuickOptions}
                mediaType={enriched.mediaType}
                schedulePrefs={schedulePrefs}
                compact
                isBusy={isAdding}
              />
              <button
                type="button"
                disabled={isAdding}
                onClick={() => void onAdd(enriched, quickOptions)}
                className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl br-btn-primary active:scale-[0.99] disabled:opacity-60 font-semibold text-sm cursor-pointer"
              >
                {isAdding ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                {t('detail.addToQueue')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Photo Lightbox Overlay */}
      {activePhoto && activePhotoIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('detail.photos')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setActivePhotoIndex(null);
          }}
          className="fixed inset-0 z-[60] bg-[#030509]/92 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label={t('detail.closePhoto')}
            onClick={() => setActivePhotoIndex(null)}
            className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] w-11 h-11 flex items-center justify-center rounded-full br-btn-secondary cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {galleryPhotos.length > 1 && (
            <>
              <button
                type="button"
                aria-label={t('detail.previousPhoto')}
                onClick={() =>
                  setActivePhotoIndex(
                    (activePhotoIndex - 1 + galleryPhotos.length) %
                      galleryPhotos.length,
                  )
                }
                className="absolute left-3 sm:left-6 w-11 h-11 flex items-center justify-center rounded-full br-btn-secondary cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label={t('detail.nextPhoto')}
                onClick={() =>
                  setActivePhotoIndex(
                    (activePhotoIndex + 1) % galleryPhotos.length,
                  )
                }
                className="absolute right-3 sm:right-6 w-11 h-11 flex items-center justify-center rounded-full br-btn-secondary cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          <div className="max-w-4xl w-full flex flex-col items-center gap-3">
            <img
              src={activePhoto.url}
              alt={activePhoto.caption ?? enriched.title}
              className="max-h-[80dvh] max-w-full rounded-xl object-contain shadow-2xl border border-br-line"
            />
            <div className="flex items-center gap-3 text-xs text-br-ink-2">
              <span className="px-2 py-0.5 rounded-full bg-br-raised border border-br-line font-medium text-br-ink">
                {activePhotoIndex + 1} / {galleryPhotos.length}
              </span>
              {activePhoto.caption && (
                <span className="text-br-ink">{activePhoto.caption}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
