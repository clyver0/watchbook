import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Share2,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface InstallAppModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEFAULT_APK_URL =
  'https://github.com/clyver0/watchbook/releases/latest/download/watchbook-android.apk';

const CONFIGURED_APK_URL =
  (import.meta.env.VITE_APK_DOWNLOAD_URL as string | undefined)?.trim() ||
  DEFAULT_APK_URL;

export function InstallAppModal({ isOpen, onClose }: InstallAppModalProps) {
  const { isIos, isInstalled, canPromptPwa, promptInstall } = usePwaInstall();
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const shareUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Watchbook',
          text: t('install.shareText'),
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore user cancel
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Install Watchbook App"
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
              <Smartphone className="w-5 h-5 text-amber-400 shrink-0" />
              <h2 className="text-base sm:text-lg font-semibold text-zinc-100 truncate">
                {t('install.title')}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close install modal"
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div
          className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          {/* Option 1: Instant App Install (PWA — Android, iOS & Desktop) */}
          <div className="p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="truncate">{t('install.pwaTitle')}</span>
              </h3>
              {isInstalled && (
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                  {t('install.installed')}
                </span>
              )}
            </div>

            {canPromptPwa ? (
              <>
                <p className="text-xs text-zinc-400">{t('install.pwaDesc')}</p>
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="w-full sm:w-auto min-h-10 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {t('install.pwaBtn')}
                </button>
              </>
            ) : isIos ? (
              <p className="text-xs text-zinc-400 leading-relaxed">
                {t('install.iosGuide')}
              </p>
            ) : (
              <p className="text-xs text-zinc-400 leading-relaxed">
                {t('install.browserGuide')}
              </p>
            )}
          </div>

          {/* Option 2: Direct Android APK Download (if configured) */}
          {CONFIGURED_APK_URL && (
            <div className="p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 space-y-2.5">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <Download className="w-4 h-4 text-emerald-400 shrink-0" />
                {t('install.apkTitle')}
              </h3>
              <p className="text-xs text-zinc-400">{t('install.apkDesc')}</p>
              <a
                href={CONFIGURED_APK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto min-h-10 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-semibold text-xs"
              >
                <Download className="w-4 h-4" />
                {t('install.apkBtn')}
              </a>
            </div>
          )}

          {/* Option 3: Share Link with Partner */}
          {shareUrl && (
            <div className="p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 space-y-2.5">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <Share2 className="w-4 h-4 text-indigo-400 shrink-0" />
                {t('install.shareTitle')}
              </h3>
              <p className="text-xs text-zinc-400">{t('install.shareDesc')}</p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <code className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#161922] border border-zinc-800 text-xs text-zinc-300 truncate">
                  {shareUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyShareLink()}
                  className="w-full sm:w-auto min-h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      {t('common.copied')}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      {t('install.shareBtn')}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
