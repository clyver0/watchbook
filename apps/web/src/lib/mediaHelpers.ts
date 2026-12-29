import type {
  EpisodeReleaseStatus,
  MonetizationType,
  NextEpisodeInfo,
  WatchProvider,
} from '@watchbook/shared';

import type { ResolvedLanguage } from './i18n';

export interface BadgeStyle {
  label: string;
  className: string;
}

export function getEpisodeStatusBadge(
  status?: EpisodeReleaseStatus,
  lang: ResolvedLanguage = 'en',
): BadgeStyle {
  const pt = lang === 'pt-BR';
  switch (status) {
    case 'aired_today':
      return {
        label: pt ? 'Lança Hoje' : 'Aired Today',
        className:
          'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
      };
    case 'upcoming':
      return {
        label: pt ? 'Em Breve' : 'Upcoming',
        className: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
      };
    case 'already_aired':
      return {
        label: pt ? 'Já Lançado' : 'Already Aired',
        className: 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
      };
    case 'ended':
      return {
        label: pt ? 'Finalizada' : 'Ended',
        className: 'bg-zinc-700/60 text-zinc-300 border border-zinc-600/50',
      };
    case 'tba':
      return {
        label: pt ? 'A Definir' : 'TBA',
        className:
          'bg-violet-500/20 text-violet-300 border border-violet-500/40',
      };
    default:
      return {
        label: pt ? 'Sem Data' : 'Status Unknown',
        className: 'bg-zinc-800/80 text-zinc-400 border border-zinc-700/60',
      };
  }
}

export function formatEpisodeCode(ep?: NextEpisodeInfo): string | null {
  if (!ep) return null;
  if (ep.season !== undefined && ep.episode !== undefined) {
    const s = String(ep.season).padStart(2, '0');
    const e = String(ep.episode).padStart(2, '0');
    return `S${s}E${e}`;
  }
  return null;
}

export function getMonetizationLabel(
  type: MonetizationType,
  lang: ResolvedLanguage = 'en',
): string {
  const pt = lang === 'pt-BR';
  switch (type) {
    case 'flatrate':
      return pt ? 'Assinatura' : 'Stream';
    case 'free':
      return pt ? 'Grátis' : 'Free';
    case 'ads':
      return pt ? 'Grátis c/ Anúncios' : 'Free w/ Ads';
    case 'rent':
      return pt ? 'Alugar' : 'Rent';
    case 'buy':
      return pt ? 'Comprar' : 'Buy';
  }
}

export function getMonetizationPillClass(type: MonetizationType): string {
  switch (type) {
    case 'flatrate':
    case 'free':
      return 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30';
    case 'ads':
      return 'bg-sky-500/15 text-sky-200 border-sky-500/30';
    case 'rent':
      return 'bg-amber-500/15 text-amber-200 border-amber-500/30';
    case 'buy':
      return 'bg-rose-500/15 text-rose-200 border-rose-500/30';
  }
}

export function dedupeProviders(
  providers: WatchProvider[] | undefined,
): WatchProvider[] {
  if (!providers || providers.length === 0) return [];
  const seen = new Set<string>();
  const out: WatchProvider[] = [];
  for (const p of providers) {
    const key = `${p.shortName}:${p.monetizationType}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

export const COUNTRY_OPTIONS = [
  { code: 'BR', label: 'Brazil (BR)' },
  { code: 'US', label: 'United States (US)' },
  { code: 'PT', label: 'Portugal (PT)' },
  { code: 'GB', label: 'United Kingdom (GB)' },
  { code: 'CA', label: 'Canada (CA)' },
  { code: 'ES', label: 'Spain (ES)' },
  { code: 'FR', label: 'France (FR)' },
  { code: 'DE', label: 'Germany (DE)' },
  { code: 'AR', label: 'Argentina (AR)' },
  { code: 'MX', label: 'Mexico (MX)' },
  { code: 'JP', label: 'Japan (JP)' },
  { code: 'AU', label: 'Australia (AU)' },
];
