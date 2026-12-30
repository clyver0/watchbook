import { useState } from 'react';
import { Film, Tv } from 'lucide-react';
import type { MediaType } from '@watchbook/shared';

interface MediaPosterProps {
  src?: string | null;
  title: string;
  mediaType: MediaType;
  year?: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  decorative?: boolean;
}

const PALETTES = [
  {
    bg: 'from-[#241114] via-[#101724] to-[#06090f]',
    accent: 'text-br-red-text',
    ring: 'border-br-red-line',
  },
  {
    bg: 'from-[#0c2330] via-[#101724] to-[#06090f]',
    accent: 'text-br-cyan-text',
    ring: 'border-br-cyan-line',
  },
  {
    bg: 'from-[#0b2422] via-[#101724] to-[#06090f]',
    accent: 'text-br-success-text',
    ring: 'border-br-success-line',
  },
  {
    bg: 'from-[#1e1a12] via-[#101724] to-[#06090f]',
    accent: 'text-br-gold-text',
    ring: 'border-br-gold-line',
  },
  {
    bg: 'from-[#162233] via-[#0e1522] to-[#06090f]',
    accent: 'text-br-steel-text',
    ring: 'border-br-steel-line',
  },
] as const;

function hashTitle(title: string): number {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function getInitials(title: string): string {
  const words = title
    .replace(/[^a-zA-Z0-9À-ÿ\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  const significant = words.filter(
    (w) => !/^(the|a|an|of|and|in|on|at|to|o|os|as|de|da|do)$/i.test(w),
  );
  const pool = significant.length >= 2 ? significant : words;
  return `${pool[0]![0] ?? ''}${pool[1]![0] ?? ''}`.toUpperCase();
}

export function MediaPoster({
  src,
  title,
  mediaType,
  year,
  size = 'md',
  className = '',
  decorative = true,
}: MediaPosterProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const normalizedSrc = src?.trim() || null;
  const showImage = Boolean(normalizedSrc) && failedSrc !== normalizedSrc;
  const isLoaded = showImage && loadedSrc === normalizedSrc;

  const palette = PALETTES[hashTitle(title) % PALETTES.length]!;
  const initials = getInitials(title);

  if (showImage && normalizedSrc) {
    return (
      <div
        className={`relative overflow-hidden br-poster-frame ${className}`}
      >
        {!isLoaded && (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-br-raised via-br-base to-br-void animate-pulse"
          />
        )}
        <img
          src={normalizedSrc}
          alt={decorative ? '' : title}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoadedSrc(normalizedSrc)}
          onError={() => setFailedSrc(normalizedSrc)}
          className={`w-full h-full object-cover transition-opacity duration-200 ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden={decorative ? 'true' : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : `${title} poster placeholder`}
      className={`relative overflow-hidden bg-gradient-to-br ${palette.bg} border ${palette.ring} flex flex-col items-center justify-center select-none ${className}`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.08),transparent_60%)]" />

      {size === 'lg' ? (
        <div className="relative z-10 flex flex-col items-center justify-between h-full w-full p-3 text-center">
          <div className="self-end opacity-60">
            {mediaType === 'series' ? (
              <Tv className={`w-4 h-4 ${palette.accent}`} />
            ) : (
              <Film className={`w-4 h-4 ${palette.accent}`} />
            )}
          </div>
          <span
            className={`text-2xl font-bold tracking-tight ${palette.accent}`}
          >
            {initials}
          </span>
          <div className="w-full space-y-0.5">
            <p className="text-[10px] font-medium text-br-ink/90 line-clamp-2 leading-tight">
              {title}
            </p>
            {year && (
              <p className="text-[9px] text-br-ink-3 font-medium">{year}</p>
            )}
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex flex-col items-center justify-center gap-0.5">
          {mediaType === 'series' ? (
            <Tv
              className={`${size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} ${palette.accent} opacity-80`}
            />
          ) : (
            <Film
              className={`${size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} ${palette.accent} opacity-80`}
            />
          )}
          <span
            className={`${size === 'sm' ? 'text-[10px]' : 'text-xs'} font-bold tracking-wider ${palette.accent}`}
          >
            {initials}
          </span>
        </div>
      )}
    </div>
  );
}
