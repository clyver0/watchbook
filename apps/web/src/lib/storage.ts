import { Preferences } from '@capacitor/preferences';

export const STORAGE_KEYS = {
  TOKEN: 'watchbook_token',
  TEAM_ID: 'watchbook_team_id',
  COUNTRY: 'watchbook_country',
  LANGUAGE: 'watchbook_language',
  API_BASE_URL: 'watchbook_api_base_url',
  AGENDA_VIEW_MODE: 'watchbook_agenda_view_mode',
  LAST_DAILY_REFRESH_PREFIX: 'watchbook_last_refresh_',
  LAST_SEEN_CHANGELOG_VERSION: 'watchbook_last_seen_changelog_version',
} as const;

async function getPref(key: string): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key });
    if (value !== null && value !== undefined) {
      return value;
    }
  } catch {
    // Fallback to localStorage below
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function setPref(key: string, value: string): Promise<void> {
  try {
    await Preferences.set({ key, value });
  } catch {
    // Fallback to localStorage below
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors
  }
}

async function removePref(key: string): Promise<void> {
  try {
    await Preferences.remove({ key });
  } catch {
    // Fallback to localStorage below
  }
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export async function getStoredToken(): Promise<string | null> {
  return getPref(STORAGE_KEYS.TOKEN);
}

export async function setStoredToken(token: string | null): Promise<void> {
  if (!token) {
    await removePref(STORAGE_KEYS.TOKEN);
    return;
  }
  await setPref(STORAGE_KEYS.TOKEN, token);
}

export async function getStoredTeamId(): Promise<string | null> {
  return getPref(STORAGE_KEYS.TEAM_ID);
}

export async function setStoredTeamId(teamId: string | null): Promise<void> {
  if (!teamId) {
    await removePref(STORAGE_KEYS.TEAM_ID);
    return;
  }
  await setPref(STORAGE_KEYS.TEAM_ID, teamId);
}

export async function getStoredCountry(): Promise<string> {
  const saved = await getPref(STORAGE_KEYS.COUNTRY);
  return saved && /^[A-Z]{2}$/i.test(saved.trim())
    ? saved.trim().toUpperCase()
    : 'BR';
}

export async function setStoredCountry(country: string): Promise<void> {
  const normalized = country.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(normalized)) {
    await setPref(STORAGE_KEYS.COUNTRY, normalized);
  }
}

export type StoredLanguagePreference = 'auto' | 'pt-BR' | 'en';

export async function getStoredLanguagePreference(): Promise<StoredLanguagePreference> {
  const saved = await getPref(STORAGE_KEYS.LANGUAGE);
  if (saved === 'pt-BR' || saved === 'en' || saved === 'auto') {
    return saved;
  }
  return 'auto';
}

export async function setStoredLanguagePreference(
  pref: StoredLanguagePreference,
): Promise<void> {
  if (pref === 'auto') {
    await removePref(STORAGE_KEYS.LANGUAGE);
    return;
  }
  await setPref(STORAGE_KEYS.LANGUAGE, pref);
}

export type AgendaViewMode = 'schedule' | 'queue';

export async function getStoredAgendaViewMode(): Promise<AgendaViewMode> {
  const saved = await getPref(STORAGE_KEYS.AGENDA_VIEW_MODE);
  return saved === 'queue' ? 'queue' : 'schedule';
}

export async function setStoredAgendaViewMode(
  mode: AgendaViewMode,
): Promise<void> {
  await setPref(STORAGE_KEYS.AGENDA_VIEW_MODE, mode);
}

export async function getStoredApiBaseUrlOverride(): Promise<string> {
  const saved = await getPref(STORAGE_KEYS.API_BASE_URL);
  return saved?.trim() ?? '';
}

export async function setStoredApiBaseUrlOverride(url: string): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed) {
    await removePref(STORAGE_KEYS.API_BASE_URL);
    return;
  }
  await setPref(STORAGE_KEYS.API_BASE_URL, trimmed);
}

export function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '/api';
  if (trimmed.startsWith('/')) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === '' || parsed.pathname === '/') {
      parsed.pathname = '/api';
      return parsed.toString().replace(/\/+$/, '');
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

/**
 * Precedence:
 * 1. @capacitor/preferences (`watchbook_api_base_url`)
 * 2. import.meta.env.VITE_API_BASE_URL
 * 3. '/api' (Web default proxied by Vite or served same-origin)
 */
export async function resolveApiBaseUrl(): Promise<string> {
  const override = await getStoredApiBaseUrlOverride();
  if (override) {
    return normalizeApiBaseUrl(override);
  }

  const envUrl = import.meta.env.VITE_API_BASE_URL;
  if (typeof envUrl === 'string' && envUrl.trim().length > 0) {
    return normalizeApiBaseUrl(envUrl);
  }

  return '/api';
}

export async function getLastDailyRefreshDate(
  teamId: string,
  country: string,
): Promise<string | null> {
  const normalizedCountry = country.trim().toUpperCase() || 'BR';
  return getPref(
    `${STORAGE_KEYS.LAST_DAILY_REFRESH_PREFIX}${teamId}_${normalizedCountry}`,
  );
}

export async function setLastDailyRefreshDate(
  teamId: string,
  country: string,
  isoDate: string,
): Promise<void> {
  const normalizedCountry = country.trim().toUpperCase() || 'BR';
  await setPref(
    `${STORAGE_KEYS.LAST_DAILY_REFRESH_PREFIX}${teamId}_${normalizedCountry}`,
    isoDate,
  );
}

export async function getLastSeenChangelogVersion(): Promise<string | null> {
  const saved = await getPref(STORAGE_KEYS.LAST_SEEN_CHANGELOG_VERSION);
  return saved?.trim() ? saved.trim() : null;
}

export async function setLastSeenChangelogVersion(
  version: string,
): Promise<void> {
  const trimmed = version.trim();
  if (!trimmed) return;
  await setPref(STORAGE_KEYS.LAST_SEEN_CHANGELOG_VERSION, trimmed);
}
