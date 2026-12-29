import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Share2,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface InstallAppModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CONFIGURED_APK_URL = (
  import.meta.env.VITE_APK_DOWNLOAD_URL as string | undefined
)?.trim();

export function InstallAppModal({ isOpen, onClose }: InstallAppModalProps) {
  const { isIos, isInstalled, canPromptPwa, promptInstall } = usePwaInstall();
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const shareUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Watchbook',
          text: 'Install Watchbook so we can track movies & series together!',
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
      <div className="w-full sm:max-w-lg bg-[#161922] border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg font-semibold text-zinc-100">
              Install &amp; Share Watchbook
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close install modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Option 1: Instant App Install (PWA — Android, iOS & Desktop) */}
          <div className="p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                Install App Directly (Android, iPhone &amp; PC)
              </h3>
              {isInstalled && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                  Installed
                </span>
              )}
            </div>

            {canPromptPwa ? (
              <>
                <p className="text-xs text-zinc-400">
                  Installs Watchbook to your home screen like a native app with
                  auto-updates — no app store needed.
                </p>
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Install Watchbook App
                </button>
              </>
            ) : isIos ? (
              <p className="text-xs text-zinc-400 leading-relaxed">
                On iPhone / iPad Safari: tap the{' '}
                <strong className="text-zinc-200">Share</strong> button at the
                bottom, then choose{' '}
                <strong className="text-zinc-200">Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="text-xs text-zinc-400 leading-relaxed">
                In Chrome or Edge: open the browser menu (⋮) and tap{' '}
                <strong className="text-zinc-200">Install app</strong> or{' '}
                <strong className="text-zinc-200">Add to Home screen</strong>.
              </p>
            )}
          </div>

          {/* Option 2: Direct Android APK Download (if configured) */}
          {CONFIGURED_APK_URL && (
            <div className="p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 space-y-2.5">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <Download className="w-4 h-4 text-emerald-400" />
                Android Native App (.apk)
              </h3>
              <p className="text-xs text-zinc-400">
                Download the native Android APK pre-configured to sync with this
                server automatically. Enable &ldquo;Install unknown apps&rdquo;
                when prompted by Android.
              </p>
              <a
                href={CONFIGURED_APK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-semibold text-xs"
              >
                <Download className="w-4 h-4" />
                Download watchbook-android.apk
              </a>
            </div>
          )}

          {/* Option 3: Share Link with Partner */}
          {shareUrl && (
            <div className="p-4 rounded-xl bg-[#0d0f14] border border-zinc-800 space-y-2.5">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <Share2 className="w-4 h-4 text-indigo-400" />
                Send Link to Your Partner
              </h3>
              <p className="text-xs text-zinc-400">
                Send this link so your partner can open &amp; install Watchbook,
                then use your Couple Space invite code to sync both devices.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-[#161922] border border-zinc-800 text-xs text-zinc-300 truncate">
                  {shareUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyShareLink()}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Share / Copy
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
