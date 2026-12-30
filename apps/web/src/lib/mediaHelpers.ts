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
          'bg-br-success-soft text-br-success-text border border-br-success-line',
      };
    case 'upcoming':
      return {
        label: pt ? 'Em Breve' : 'Upcoming',
        className:
          'bg-br-gold-soft text-br-gold-text border border-br-gold-line',
      };
    case 'already_aired':
      return {
        label: pt ? 'Já Lançado' : 'Already Aired',
        className:
          'bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line',
      };
    case 'ended':
      return {
        label: pt ? 'Finalizada' : 'Ended',
        className:
          'bg-br-overlay/75 text-br-ink-2 border border-br-line',
      };
    case 'tba':
      return {
        label: pt ? 'A Definir' : 'TBA',
        className:
          'bg-br-steel-soft text-br-steel-text border border-br-steel-line',
      };
    default:
      return {
        label: pt ? 'Sem Data' : 'Status Unknown',
        className:
          'bg-br-base/90 text-br-ink-3 border border-br-line-subtle',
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
      return 'bg-br-success-soft text-br-success-text border-br-success-line';
    case 'ads':
      return 'bg-br-cyan-soft text-br-cyan-text border-br-cyan-line';
    case 'rent':
      return 'bg-br-gold-soft text-br-gold-text border-br-gold-line';
    case 'buy':
      return 'bg-br-red-soft text-br-red-text border-br-red-line';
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
