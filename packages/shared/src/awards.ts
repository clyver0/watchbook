import type { AwardsSummary, MediaAwardFilter } from './types.js';

function extractCount(text: string, regex: RegExp): number {
  const match = text.match(regex);
  if (!match?.[1]) return 0;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Parses IMDb / Cinemeta / OMDb style awards strings into a structured summary.
 * Examples:
 * - "Won 4 Oscars. 309 wins & 261 nominations total"
 * - "Won 4 Oscars. Another 153 wins & 221 nominations total"
 * - "Nominated for 7 Oscars. 21 wins & 43 nominations total"
 * - "Won 16 Primetime Emmys. 172 wins & 269 nominations total"
 * - "Won 2 Golden Globes. Another 12 wins & 30 nominations."
 * - "Won 1 BAFTA Film Award. 2 wins & 5 nominations total"
 */
export function parseAwardsSummary(raw?: string | null): AwardsSummary | undefined {
  if (!raw) return undefined;
  const text = raw.trim();
  if (!text || /^n\/a$/i.test(text)) return undefined;

  const oscarWins = extractCount(text, /\bwon\s+(\d+)\s+oscars?\b/i);
  const oscarNominations = extractCount(
    text,
    /\bnominated\s+for\s+(\d+)\s+oscars?\b/i,
  );
  const emmyWins = extractCount(
    text,
    /\bwon\s+(\d+)\s+(?:primetime\s+|daytime\s+|international\s+)?emmys?\b/i,
  );
  const emmyNominations = extractCount(
    text,
    /\bnominated\s+for\s+(\d+)\s+(?:primetime\s+|daytime\s+|international\s+)?emmys?\b/i,
  );
  const goldenGlobeWins = extractCount(
    text,
    /\bwon\s+(\d+)\s+golden\s+globes?\b/i,
  );
  const goldenGlobeNominations = extractCount(
    text,
    /\bnominated\s+for\s+(\d+)\s+golden\s+globes?\b/i,
  );
  const baftaWins = extractCount(
    text,
    /\bwon\s+(\d+)\s+bafta(?:\s+(?:film|tv|television))?\s+awards?\b/i,
  );
  const baftaNominations = extractCount(
    text,
    /\bnominated\s+for\s+(\d+)\s+bafta(?:\s+(?:film|tv|television))?\s+awards?\b/i,
  );

  const majorWins = oscarWins + emmyWins + goldenGlobeWins + baftaWins;
  const majorNoms =
    oscarNominations + emmyNominations + goldenGlobeNominations + baftaNominations;

  const anotherWinsMatch = text.match(/\banother\s+(\d+)\s+wins?\b/i);
  const plainWinsMatch = text.match(/\b(\d+)\s+wins?\b/i);
  const anotherNomsMatch = text.match(
    /\banother\s+(?:\d+\s+wins?\s*(?:&|and)\s*)?(\d+)\s+nominations?\b/i,
  );
  const plainNomsMatch = text.match(/\b(\d+)\s+nominations?\b/i);

  let totalWins = 0;
  if (anotherWinsMatch?.[1]) {
    totalWins = Number.parseInt(anotherWinsMatch[1], 10) + majorWins;
  } else if (plainWinsMatch?.[1]) {
    totalWins = Math.max(Number.parseInt(plainWinsMatch[1], 10), majorWins);
  } else {
    totalWins = majorWins;
  }

  let totalNominations = 0;
  if (anotherNomsMatch?.[1]) {
    totalNominations = Number.parseInt(anotherNomsMatch[1], 10) + majorNoms;
  } else if (plainNomsMatch?.[1]) {
    totalNominations = Math.max(Number.parseInt(plainNomsMatch[1], 10), majorNoms);
  } else {
    totalNominations = majorNoms;
  }

  if (totalWins === 0 && totalNominations === 0 && majorWins === 0 && majorNoms === 0) {
    return undefined;
  }

  let highlight: string | undefined;
  if (oscarWins > 0) {
    highlight = `${oscarWins} ${oscarWins === 1 ? 'Oscar' : 'Oscars'}`;
  } else if (oscarNominations > 0) {
    highlight = `${oscarNominations} Oscar ${oscarNominations === 1 ? 'nom' : 'noms'}`;
  } else if (emmyWins > 0) {
    highlight = `${emmyWins} ${emmyWins === 1 ? 'Emmy' : 'Emmys'}`;
  } else if (baftaWins > 0) {
    highlight = `${baftaWins} ${baftaWins === 1 ? 'BAFTA' : 'BAFTAs'}`;
  } else if (goldenGlobeWins > 0) {
    highlight = `${goldenGlobeWins} ${goldenGlobeWins === 1 ? 'Golden Globe' : 'Golden Globes'}`;
  } else if (emmyNominations > 0) {
    highlight = `${emmyNominations} Emmy ${emmyNominations === 1 ? 'nom' : 'noms'}`;
  } else if (baftaNominations > 0) {
    highlight = `${baftaNominations} BAFTA ${baftaNominations === 1 ? 'nom' : 'noms'}`;
  } else if (goldenGlobeNominations > 0) {
    highlight = `${goldenGlobeNominations} Golden Globe ${goldenGlobeNominations === 1 ? 'nom' : 'noms'}`;
  } else if (totalWins >= 10) {
    highlight = `${totalWins} wins`;
  }

  return {
    oscarWins,
    oscarNominations,
    emmyWins,
    emmyNominations,
    goldenGlobeWins,
    goldenGlobeNominations,
    baftaWins,
    baftaNominations,
    totalWins,
    totalNominations,
    highlight,
  };
}

export function matchesAwardFilter(
  raw: string | undefined,
  summary: AwardsSummary | undefined,
  filter: MediaAwardFilter,
): boolean {
  const parsed = summary ?? parseAwardsSummary(raw);
  if (!parsed) return false;

  switch (filter) {
    case 'any_award':
      return (
        parsed.totalWins >= 1 ||
        parsed.oscarWins > 0 ||
        parsed.emmyWins > 0 ||
        parsed.baftaWins > 0 ||
        parsed.goldenGlobeWins > 0
      );
    case 'oscar_winner':
      return parsed.oscarWins >= 1;
    case 'oscar_nominated':
      return parsed.oscarWins >= 1 || parsed.oscarNominations >= 1;
    case 'golden_globe':
      return parsed.goldenGlobeWins >= 1 || parsed.goldenGlobeNominations >= 1;
    case 'emmy':
      return parsed.emmyWins >= 1 || parsed.emmyNominations >= 1;
    case 'bafta':
      return parsed.baftaWins >= 1 || parsed.baftaNominations >= 1;
    case 'highly_awarded':
      return parsed.totalWins >= 20 || parsed.oscarWins >= 1 || parsed.emmyWins >= 3;
    default:
      return true;
  }
}

export function computeAwardScore(
  summary?: AwardsSummary,
  raw?: string,
): number {
  const parsed = summary ?? parseAwardsSummary(raw);
  if (!parsed) return 0;
  return (
    parsed.oscarWins * 50 +
    parsed.oscarNominations * 20 +
    parsed.emmyWins * 15 +
    parsed.emmyNominations * 5 +
    parsed.baftaWins * 15 +
    parsed.baftaNominations * 5 +
    parsed.goldenGlobeWins * 12 +
    parsed.goldenGlobeNominations * 4 +
    parsed.totalWins +
    parsed.totalNominations * 0.25
  );
}
