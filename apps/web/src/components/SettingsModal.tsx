import { useEffect, useState, type FormEvent } from 'react';
import {
  BookOpenCheck,
  Globe,
  Languages,
  LogOut,
  RefreshCw,
  Server,
  Settings,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import type { LanguagePreference } from '../lib/i18n';
import { COUNTRY_OPTIONS } from '../lib/mediaHelpers';

interface SettingsModalProps {
  isOpen: boolean;
  isRefreshingDaily: boolean;
  completedCount: number;
  onClose: () => void;
  onOpenDiary: () => void;
  onManualRefresh: () => Promise<void>;
}

export function SettingsModal({
  isOpen,
  isRefreshingDaily,
  completedCount,
  onClose,
  onOpenDiary,
  onManualRefresh,
}: SettingsModalProps) {
  const {
    user,
    country,
    setCountry,
    apiBaseUrlOverride,
    resolvedApiBaseUrl,
    setApiBaseUrlOverride,
    logout,
  } = useAuth();

  const { t, preference, detectedLanguage, setPreference } = useI18n();
  const [serverInput, setServerInput] = useState(apiBaseUrlOverride);
  const [customCountry, setCustomCountry] = useState(country);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSaveServer = async (e: FormEvent) => {
    e.preventDefault();
    await setApiBaseUrlOverride(serverInput);
    setSavedNotice(t('settings.serverSaved'));
    setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleResetServer = async () => {
    setServerInput('');
    await setApiBaseUrlOverride('');
    setSavedNotice(t('settings.serverReset'));
    setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleCountryChange = async (next: string) => {
    setCustomCountry(next);
    if (/^[A-Za-z]{2}$/.test(next.trim())) {
      await setCountry(next);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg bg-[#161922] border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 sm:py-4 border-b border-zinc-800 flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-zinc-700/90 mx-auto"
          />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Settings className="w-5 h-5 text-amber-400 shrink-0" />
              <h2 className="text-base sm:text-lg font-semibold text-zinc-100 truncate">
                {t('settings.title')}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close settings modal"
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div
          className="p-4 sm:p-5 space-y-5 overflow-y-auto overscroll-contain flex-1"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          {/* Watched Diary */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-medium text-zinc-100 flex items-center gap-1.5">
                <BookOpenCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t('nav.diary', { count: completedCount })}</span>
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {t('settings.diaryDesc')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDiary();
              }}
              className="w-full sm:w-auto min-h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 font-semibold text-xs cursor-pointer"
            >
              {t('settings.openDiary')}
            </button>
          </div>

          {/* Language */}
          <div className="space-y-2">
            <label
              htmlFor="settings-language"
              className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5"
            >
              <Languages className="w-3.5 h-3.5" /> {t('settings.language')}
            </label>
            <select
              id="settings-language"
              value={preference}
              onChange={(e) =>
                void setPreference(e.target.value as LanguagePreference)
              }
              className="w-full min-h-11 px-3 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100"
            >
              <option value="auto">
                {t('settings.langAuto', {
                  detected:
                    detectedLanguage === 'pt-BR'
                      ? 'Português (BR)'
                      : 'English',
                })}
              </option>
              <option value="pt-BR">{t('settings.langPtBr')}</option>
              <option value="en">{t('settings.langEn')}</option>
            </select>
          </div>

          {/* Streaming Country */}
          <div className="space-y-2">
            <label
              htmlFor="settings-country"
              className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5" /> {t('settings.region')}
            </label>
            <div className="flex gap-2">
              <select
                id="settings-country"
                value={
                  COUNTRY_OPTIONS.some((c) => c.code === country)
                    ? country
                    : 'CUSTOM'
                }
                onChange={(e) => {
                  if (e.target.value !== 'CUSTOM') {
                    void handleCountryChange(e.target.value);
                  }
                }}
                className="flex-1 min-w-0 min-h-11 px-3 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100"
              >
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
                {!COUNTRY_OPTIONS.some((c) => c.code === country) && (
                  <option value="CUSTOM">Custom ({country})</option>
                )}
              </select>

              <input
                type="text"
                maxLength={2}
                aria-label="2-letter country code"
                value={customCountry}
                onChange={(e) => void handleCountryChange(e.target.value)}
                className="w-16 shrink-0 min-h-11 px-3 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm font-mono uppercase text-center text-zinc-100"
              />
            </div>
          </div>

          {/* Manual Daily Refresh */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-medium text-zinc-100">
                {t('settings.cacheTitle')}
              </h3>
              <p className="text-xs text-zinc-400">
                {t('settings.cacheDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={isRefreshingDaily}
              onClick={() => void onManualRefresh()}
              className="w-full sm:w-auto min-h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingDaily ? 'animate-spin' : ''}`}
              />
              {isRefreshingDaily
                ? t('settings.refreshing')
                : t('settings.refreshNow')}
            </button>
          </div>

          {/* Server URL Override */}
          <form onSubmit={handleSaveServer} className="space-y-2">
            <label
              htmlFor="settings-server-url"
              className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5"
            >
              <Server className="w-3.5 h-3.5" /> {t('settings.serverUrl')}
            </label>
            <p className="text-xs text-zinc-500 break-words">
              {t('settings.activeEndpoint')}{' '}
              <code className="text-zinc-300 break-all">{resolvedApiBaseUrl}</code>
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="settings-server-url"
                type="text"
                value={serverInput}
                onChange={(e) => setServerInput(e.target.value)}
                placeholder="http://192.168.1.50:3001"
                className="flex-1 min-w-0 min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100 placeholder:text-zinc-600"
              />
              <div className="flex gap-2 shrink-0">
                <button
                  type="submit"
                  className="flex-1 sm:flex-none min-h-10 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 cursor-pointer"
                >
                  {t('common.save')}
                </button>
                {apiBaseUrlOverride && (
                  <button
                    type="button"
                    onClick={() => void handleResetServer()}
                    className="flex-1 sm:flex-none min-h-10 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-400 cursor-pointer"
                  >
                    {t('common.reset')}
                  </button>
                )}
              </div>
            </div>
            {savedNotice && (
              <p className="text-xs text-emerald-400">{savedNotice}</p>
            )}
          </form>

          {/* Account & Sign Out */}
          <div className="pt-3 border-t border-zinc-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-zinc-200 truncate">
                {user?.displayName}
              </p>
              <p className="text-xs text-zinc-500 truncate">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                void logout();
              }}
              className="shrink-0 min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t('common.signOut')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
