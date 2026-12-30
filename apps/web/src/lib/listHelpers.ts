import type { TeamKind, TeamSummary } from '@watchbook/shared';
import type { TranslationKey } from './i18n';

export type TranslateFn = (
  key: TranslationKey,
  vars?: Record<string, string | number>,
) => string;

export const LIST_KINDS: readonly TeamKind[] = [
  'personal',
  'couple',
  'friends',
  'custom',
] as const;

export function getListKind(team: TeamSummary): TeamKind {
  return team.kind ?? (team.members.length > 1 ? 'couple' : 'personal');
}

export function getListKindLabelKey(kind: TeamKind): TranslationKey {
  switch (kind) {
    case 'personal':
      return 'lists.kind.personal';
    case 'couple':
      return 'lists.kind.couple';
    case 'friends':
      return 'lists.kind.friends';
    case 'custom':
      return 'lists.kind.custom';
  }
}

export function getListKindDescKey(kind: TeamKind): TranslationKey {
  switch (kind) {
    case 'personal':
      return 'lists.kindDesc.personal';
    case 'couple':
      return 'lists.kindDesc.couple';
    case 'friends':
      return 'lists.kindDesc.friends';
    case 'custom':
      return 'lists.kindDesc.custom';
  }
}

export function getListKindPlaceholderKey(kind: TeamKind): TranslationKey {
  switch (kind) {
    case 'personal':
      return 'lists.placeholder.personal';
    case 'couple':
      return 'lists.placeholder.couple';
    case 'friends':
      return 'lists.placeholder.friends';
    case 'custom':
      return 'lists.placeholder.custom';
  }
}

export interface ListKindVisualStyle {
  iconBg: string;
  badge: string;
  selectedCard: string;
  selectedPill: string;
}

export const LIST_KIND_STYLES: Record<TeamKind, ListKindVisualStyle> = {
  personal: {
    iconBg: 'bg-br-cyan-soft border-br-cyan-line text-br-cyan-text',
    badge: 'bg-br-cyan-soft text-br-cyan-text border-br-cyan-line',
    selectedCard: 'bg-br-cyan-soft border-br-cyan/60 text-br-ink',
    selectedPill: 'bg-br-cyan-soft border-br-cyan/60 text-br-cyan-text',
  },
  couple: {
    iconBg: 'bg-br-red-soft border-br-red-line text-br-red-text',
    badge: 'bg-br-red-soft text-br-red-text border-br-red-line',
    selectedCard: 'bg-br-red-soft border-br-red/70 text-br-ink',
    selectedPill: 'bg-br-red-soft border-br-red/70 text-br-red-text',
  },
  friends: {
    iconBg: 'bg-br-success-soft border-br-success-line text-br-success-text',
    badge: 'bg-br-success-soft text-br-success-text border-br-success-line',
    selectedCard: 'bg-br-success-soft border-br-success/60 text-br-ink',
    selectedPill: 'bg-br-success-soft border-br-success/60 text-br-success-text',
  },
  custom: {
    iconBg: 'bg-br-steel-soft border-br-steel-line text-br-steel-text',
    badge: 'bg-br-steel-soft text-br-steel-text border-br-steel-line',
    selectedCard: 'bg-br-steel-soft border-br-line-strong text-br-ink',
    selectedPill: 'bg-br-steel-soft border-br-line-strong text-br-steel-text',
  },
};

function formatMemberNames(team: TeamSummary, separator: string): string {
  const names = team.members.map((m) => m.displayName);
  if (names.length <= 3) {
    return names.join(separator);
  }
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}

export function formatListMembersSummary(
  team: TeamSummary,
  t: TranslateFn,
): string {
  const kind = getListKind(team);
  if (team.members.length <= 1) {
    return t('lists.onlyYou');
  }
  const separator = kind === 'couple' ? ' & ' : ', ';
  return formatMemberNames(team, separator);
}

export function formatListSubtitle(
  team: TeamSummary,
  country: string,
  t: TranslateFn,
): string {
  const kind = getListKind(team);
  const hasMultipleMembers = team.members.length > 1;

  if (kind === 'personal') {
    if (!hasMultipleMembers) {
      return `${t('lists.kind.personal')} · ${country}`;
    }
    return `${formatMemberNames(team, ', ')} · ${country}`;
  }

  if (kind === 'couple') {
    if (hasMultipleMembers) {
      return `${formatMemberNames(team, ' & ')} · ${country}`;
    }
    return `${t('lists.kind.couple')} · ${country}`;
  }

  if (kind === 'friends') {
    if (hasMultipleMembers) {
      return `${formatMemberNames(team, ', ')} · ${country}`;
    }
    return `${t('lists.kind.friends')} · ${country}`;
  }

  if (hasMultipleMembers) {
    return `${formatMemberNames(team, ', ')} · ${country}`;
  }
  return `${t('lists.kind.custom')} · ${country}`;
}
