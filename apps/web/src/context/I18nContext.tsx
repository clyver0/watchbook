import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  detectBrowserLanguage,
  resolveLanguage,
  translate,
  translateCountryName,
  translateGenre,
  type LanguagePreference,
  type ResolvedLanguage,
  type TranslationKey,
} from '../lib/i18n';
import {
  getStoredLanguagePreference,
  setStoredLanguagePreference,
} from '../lib/storage';

interface I18nContextValue {
  language: ResolvedLanguage;
  detectedLanguage: ResolvedLanguage;
  preference: LanguagePreference;
  setPreference: (pref: LanguagePreference) => Promise<void>;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  formatGenre: (genre: string) => string;
  formatCountry: (country: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const detectedLanguage = detectBrowserLanguage();
  const [preference, setPreferenceState] = useState<LanguagePreference>('auto');

  useEffect(() => {
    let active = true;
    void getStoredLanguagePreference().then((stored) => {
      if (active) setPreferenceState(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  const language = resolveLanguage(preference);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setPreference = useCallback(async (next: LanguagePreference) => {
    setPreferenceState(next);
    await setStoredLanguagePreference(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      detectedLanguage,
      preference,
      setPreference,
      t: (key, vars) => translate(language, key, vars),
      formatGenre: (genre) => translateGenre(language, genre),
      formatCountry: (country) => translateCountryName(language, country),
    }),
    [detectedLanguage, language, preference, setPreference],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  const detected = detectBrowserLanguage();
  return {
    language: detected,
    detectedLanguage: detected,
    preference: 'auto',
    setPreference: async () => {},
    t: (key, vars) => translate(detected, key, vars),
    formatGenre: (genre) => translateGenre(detected, genre),
    formatCountry: (country) => translateCountryName(detected, country),
  };
}
