import { useEffect, useState } from 'react';
import {
  BookOpenCheck,
  Globe,
  History,
  Languages,
  LogOut,
  RefreshCw,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import type { ManualCheckStatus } from '../hooks/useAppUpdate';
import type { LanguagePreference } from '../lib/i18n';
import { COUNTRY_OPTIONS } from '../lib/mediaHelpers';

interface SettingsModalProps {
  isOpen: boolean;
  isRefreshingDaily: boolean;
  completedCount: number;
  appVersion: string;
  appBuildId: string;
  appUpdateAvailable: boolean;
  appUpdateStatus: ManualCheckStatus;
  isApplyingAppUpdate: boolean;
  hasUnseenChangelog?: boolean;
  onCheckAppUpdate: () => Promise<unknown>;
  onApplyAppUpdate: (forceClear?: boolean) => Promise<void>;
  onOpenChangelog: () => void;
  onClose: () => void;
  onOpenDiary: () => void;
  onManualRefresh: () => Promise<void>;
}

export function SettingsModal({
  isOpen,
  isRefreshingDaily,
  completedCount,
  appVersion,
  appBuildId,
  appUpdateAvailable,
  appUpdateStatus,
  isApplyingAppUpdate,
  hasUnseenChangelog = false,
  onCheckAppUpdate,
  onApplyAppUpdate,
  onOpenChangelog,
  onClose,
  onOpenDiary,
  onManualRefresh,
}: SettingsModalProps) {
  const {
    user,
    country,
    setCountry,
    logout,
  } = useAuth();

  const { t, preference, detectedLanguage, setPreference } = useI18n();
  const [customCountry, setCustomCountry] = useState(country);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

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
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 sm:py-4 br-modal-header flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Settings className="w-5 h-5 text-br-cyan-text shrink-0" />
              <h2 className="text-base sm:text-lg font-semibold text-br-ink truncate">
                {t('settings.title')}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close settings modal"
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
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
          <div className="p-3.5 sm:p-4 rounded-xl br-recessed flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-medium text-br-ink flex items-center gap-1.5">
                <BookOpenCheck className="w-4 h-4 text-br-success-text shrink-0" />
                <span>{t('nav.diary', { count: completedCount })}</span>
              </h3>
              <p className="text-xs text-br-ink-2 mt-0.5">
                {t('settings.diaryDesc')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDiary();
              }}
              className="w-full sm:w-auto min-h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl br-btn-secondary font-semibold text-xs cursor-pointer"
            >
              {t('settings.openDiary')}
            </button>
          </div>

          {/* Language */}
          <div className="space-y-2">
            <label
              htmlFor="settings-language"
              className="text-xs font-semibold uppercase tracking-wider text-br-ink-2 flex items-center gap-1.5"
            >
              <Languages className="w-3.5 h-3.5 text-br-cyan-text" /> {t('settings.language')}
            </label>
            <select
              id="settings-language"
              value={preference}
              onChange={(e) =>
                void setPreference(e.target.value as LanguagePreference)
              }
              className="w-full min-h-11 px-3 py-2.5 br-input rounded-xl text-base sm:text-sm"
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
              className="text-xs font-semibold uppercase tracking-wider text-br-ink-2 flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5 text-br-cyan-text" /> {t('settings.region')}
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
                className="flex-1 min-w-0 min-h-11 px-3 py-2.5 br-input rounded-xl text-base sm:text-sm"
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
                className="w-16 shrink-0 min-h-11 px-3 py-2.5 br-input rounded-xl text-base sm:text-sm font-mono uppercase text-center"
              />
            </div>
          </div>

          {/* Manual Daily Refresh */}
          <div className="p-3.5 sm:p-4 rounded-xl br-recessed flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-medium text-br-ink">
                {t('settings.cacheTitle')}
              </h3>
              <p className="text-xs text-br-ink-2">
                {t('settings.cacheDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={isRefreshingDaily}
              onClick={() => void onManualRefresh()}
              className="w-full sm:w-auto min-h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl br-btn-cyan disabled:opacity-50 font-semibold text-xs cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingDaily ? 'animate-spin' : ''}`}
              />
              {isRefreshingDaily
                ? t('settings.refreshing')
                : t('settings.refreshNow')}
            </button>
          </div>

          {/* App Version & Updates */}
          <div className="p-3.5 sm:p-4 rounded-xl br-recessed space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-br-ink flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-br-cyan-text shrink-0" />
                  <span>{t('settings.appUpdateTitle')}</span>
                </h3>
                <p className="text-xs text-br-ink-2 mt-0.5 font-mono">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenChangelog();
                    }}
                    className="hover:text-br-cyan-text transition-colors cursor-pointer text-left"
                  >
                    v{appVersion} · {t('settings.appUpdateVersion', { version: appBuildId })}
                  </button>
                </p>
              </div>
              {appUpdateAvailable ? (
                <button
                  type="button"
                  disabled={isApplyingAppUpdate}
                  onClick={() => void onApplyAppUpdate(false)}
                  className="w-full sm:w-auto min-h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl br-btn-success disabled:opacity-50 font-semibold text-xs cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isApplyingAppUpdate ? 'animate-spin' : ''}`}
                  />
                  {isApplyingAppUpdate
                    ? t('update.updating')
                    : t('settings.appUpdateApplyBtn')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={appUpdateStatus === 'checking'}
                  onClick={() => void onCheckAppUpdate()}
                  className="w-full sm:w-auto min-h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl br-btn-secondary disabled:opacity-50 font-semibold text-xs cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${appUpdateStatus === 'checking' ? 'animate-spin' : ''}`}
                  />
                  {appUpdateStatus === 'checking'
                    ? t('settings.appUpdateChecking')
                    : t('settings.appUpdateCheckBtn')}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span
                className={
                  appUpdateAvailable
                    ? 'text-br-success-text font-medium'
                    : appUpdateStatus === 'up-to-date'
                      ? 'text-br-success-text'
                      : appUpdateStatus === 'error'
                        ? 'text-br-danger-text'
                        : 'text-br-ink-3'
                }
              >
                {appUpdateAvailable
                  ? t('settings.appUpdateAvailable')
                  : appUpdateStatus === 'up-to-date'
                    ? t('settings.appUpdateUpToDate')
                    : appUpdateStatus === 'error'
                      ? t('settings.appUpdateError')
                      : ''}
              </span>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenChangelog();
                  }}
                  className="inline-flex items-center gap-1.5 text-br-cyan-text hover:underline font-medium cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>{t('changelog.viewChangelog')}</span>
                  {hasUnseenChangelog && (
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-br-red"
                    />
                  )}
                </button>

                <button
                  type="button"
                  disabled={isApplyingAppUpdate}
                  onClick={() => void onApplyAppUpdate(true)}
                  className="text-br-ink-2 hover:text-br-ink underline underline-offset-2 cursor-pointer"
                >
                  {t('settings.appUpdateForceReload')}
                </button>
              </div>
            </div>
          </div>

          {/* Account & Sign Out */}
          <div className="pt-3 border-t border-br-line-subtle flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-br-ink truncate">
                {user?.displayName}
              </p>
              <p className="text-xs text-br-ink-3 truncate">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                void logout();
              }}
              className="shrink-0 min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-br-danger-soft hover:bg-br-danger-soft-hover text-br-danger-text border border-br-danger-line text-xs font-semibold cursor-pointer"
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
