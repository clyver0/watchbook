import rawChangelog from '../data/changelog.json';
import type { ResolvedLanguage } from './i18n';

export type ChangelogChangeType = 'feat' | 'improvement' | 'fix';

export interface LocalizedText {
  'pt-BR': string;
  en: string;
}

export interface ChangelogChange {
  type: ChangelogChangeType;
  'pt-BR': string;
  en: string;
}

export interface ChangelogRelease {
  version: string;
  date: string;
  commit?: string;
  title: LocalizedText;
  changes: ChangelogChange[];
}

export const CHANGELOG_RELEASES: readonly ChangelogRelease[] =
  rawChangelog as ChangelogRelease[];

export const LATEST_CHANGELOG_RELEASE: ChangelogRelease | null =
  CHANGELOG_RELEASES[0] ?? null;

export const LATEST_CHANGELOG_VERSION: string =
  LATEST_CHANGELOG_RELEASE?.version ?? '0.0.0';

function parseSemverParts(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0] ?? '';
  const [major = 0, minor = 0, patch = 0] = cleaned
    .split('.')
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
  return [major, minor, patch];
}

/**
 * Returns > 0 if `a > b`, < 0 if `a < b`, and 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i];
    }
  }
  return 0;
}

export function getUnseenReleases(
  lastSeenVersion: string | null,
  releases: readonly ChangelogRelease[] = CHANGELOG_RELEASES,
): ChangelogRelease[] {
  if (releases.length === 0) return [];
  if (!lastSeenVersion) {
    // First time seeing the changelog system: highlight the latest release as new
    return [releases[0]];
  }
  return releases.filter(
    (release) => compareSemver(release.version, lastSeenVersion) > 0,
  );
}

export function hasUnseenChangelog(
  lastSeenVersion: string | null,
  releases: readonly ChangelogRelease[] = CHANGELOG_RELEASES,
): boolean {
  if (releases.length === 0) return false;
  if (!lastSeenVersion) return true;
  return compareSemver(releases[0].version, lastSeenVersion) > 0;
}

export function formatChangelogDate(
  isoDate: string,
  lang: ResolvedLanguage,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  try {
    return new Intl.DateTimeFormat(lang, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return isoDate;
  }
}
