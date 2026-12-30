import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Sparkles,
  Wrench,
  Zap,
  X,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import {
  formatChangelogDate,
  type ChangelogChangeType,
  type ChangelogRelease,
} from '../lib/changelog';

interface ChangelogModalProps {
  isOpen: boolean;
  openedAutomatically: boolean;
  releases: readonly ChangelogRelease[];
  unseenVersions: ReadonlySet<string>;
  onClose: () => void;
}

function ChangeTypeBadge({ type }: { type: ChangelogChangeType }) {
  const { t } = useI18n();

  if (type === 'feat') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide bg-br-success-soft text-br-success-text border border-br-success-line shrink-0">
        <Sparkles className="w-2.5 h-2.5" />
        {t('changelog.typeFeat')}
      </span>
    );
  }

  if (type === 'improvement') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line shrink-0">
        <Zap className="w-2.5 h-2.5" />
        {t('changelog.typeImprovement')}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide bg-br-gold-soft text-br-gold-text border border-br-gold-line shrink-0">
      <Wrench className="w-2.5 h-2.5" />
      {t('changelog.typeFix')}
    </span>
  );
}

export function ChangelogModal({
  isOpen,
  openedAutomatically,
  releases,
  unseenVersions,
  onClose,
}: ChangelogModalProps) {
  const { t, language } = useI18n();
  const [showAllOlder, setShowAllOlder] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    // When opened manually from Settings, show full history immediately.
    // When auto-opened on update, keep focus on new releases with a toggle for older ones.
    setShowAllOlder(!openedAutomatically);
  }, [isOpen, openedAutomatically]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const latest = releases[0];
  const primaryReleases = openedAutomatically
    ? releases.filter(
        (release, idx) => idx === 0 || unseenVersions.has(release.version),
      )
    : releases;
  const olderReleases = openedAutomatically
    ? releases.filter((release) => !primaryReleases.includes(release))
    : [];

  const visibleReleases = showAllOlder
    ? releases
    : primaryReleases;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        openedAutomatically
          ? t('changelog.whatsNewTitle')
          : t('changelog.historyTitle')
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-xl br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[90dvh] sm:max-h-[85vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3.5 sm:py-4 br-modal-header flex flex-col gap-1.5">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {openedAutomatically ? (
                  <Sparkles className="w-5 h-5 text-br-cyan-text shrink-0" />
                ) : (
                  <History className="w-5 h-5 text-br-cyan-text shrink-0" />
                )}
                <h2 className="text-base sm:text-lg font-semibold text-br-ink">
                  {openedAutomatically
                    ? t('changelog.whatsNewTitle')
                    : t('changelog.historyTitle')}
                </h2>
                {latest && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line">
                    v{latest.version}
                  </span>
                )}
              </div>
              <p className="text-xs text-br-ink-2 mt-1">
                {openedAutomatically && latest
                  ? t('changelog.subtitleAuto', { version: latest.version })
                  : t('changelog.subtitleManual')}
              </p>
            </div>
            <button
              type="button"
              aria-label={t('common.close')}
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-br-ink-2 hover:text-br-ink hover:bg-br-overlay cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1">
          {releases.length === 0 ? (
            <p className="text-sm text-br-ink-2 text-center py-8">
              {t('changelog.empty')}
            </p>
          ) : (
            <>
              {visibleReleases.map((release, index) => {
                const isLatest = index === 0;
                const isNew = unseenVersions.has(release.version);
                const localizedTitle =
                  release.title[language] || release.title.en;

                return (
                  <section
                    key={release.version}
                    className={`rounded-2xl p-4 border space-y-3 ${
                      isNew || isLatest
                        ? 'br-recessed border-br-cyan-line'
                        : 'br-recessed opacity-85'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-bold text-br-ink">
                            v{release.version}
                          </span>
                          {isNew ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-br-red text-white">
                              {t('changelog.badgeNew')}
                            </span>
                          ) : isLatest ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-br-raised text-br-ink-2 border border-br-line">
                              {t('changelog.badgeCurrent')}
                            </span>
                          ) : null}
                        </div>
                        <h3 className="text-sm font-semibold text-br-ink leading-snug">
                          {localizedTitle}
                        </h3>
                      </div>
                      <time
                        dateTime={release.date}
                        className="text-xs text-br-ink-3 shrink-0"
                      >
                        {formatChangelogDate(release.date, language)}
                      </time>
                    </div>

                    <ul className="space-y-2.5">
                      {release.changes.map((change, idx) => {
                        const text = change[language] || change.en;
                        return (
                          <li
                            key={`${release.version}-${idx}`}
                            className="flex items-start gap-2.5 text-xs sm:text-[13px] text-br-ink-2 leading-relaxed"
                          >
                            <div className="pt-0.5">
                              <ChangeTypeBadge type={change.type} />
                            </div>
                            <span className="min-w-0 flex-1">{text}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}

              {olderReleases.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllOlder((prev) => !prev)}
                  className="w-full py-2.5 px-3 rounded-xl br-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {showAllOlder ? (
                    <>
                      <ChevronUp className="w-4 h-4" />
                      {t('changelog.hideOlder')}
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-4 h-4" />
                      {t('changelog.showOlder', { count: olderReleases.length })}
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className="shrink-0 px-4 sm:px-5 pt-3 border-t border-br-line-subtle bg-br-surface/95 flex items-center justify-end"
          style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-10 inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl br-btn-primary font-semibold text-xs sm:text-sm cursor-pointer"
          >
            <Check className="w-4 h-4" />
            {openedAutomatically ? t('changelog.gotIt') : t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
