import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Heart,
  ListVideo,
  Plus,
  Settings2,
  Ticket,
  User,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { TeamKind } from '@watchbook/shared';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import type { SyncConnectionState } from '../hooks/useCoupleSync';
import {
  formatListMembersSummary,
  formatListSubtitle,
  getListKind,
  getListKindLabelKey,
  LIST_KIND_STYLES,
} from '../lib/listHelpers';

export type ListsModalTab = 'manage' | 'create' | 'join';

interface ListSwitcherProps {
  connectionState: SyncConnectionState;
  onOpenListsModal: (tab: ListsModalTab) => void;
}

export function ListKindIcon({
  kind,
  className = 'w-4 h-4',
}: {
  kind: TeamKind;
  className?: string;
}) {
  switch (kind) {
    case 'personal':
      return <User className={className} />;
    case 'couple':
      return <Heart className={className} />;
    case 'friends':
      return <Users className={className} />;
    case 'custom':
      return <ListVideo className={className} />;
  }
}

export function ListSwitcher({
  connectionState,
  onOpenListsModal,
}: ListSwitcherProps) {
  const { activeTeam, teams, country, selectTeam } = useAuth();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        containerRef.current &&
        target &&
        !containerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  if (!activeTeam) return null;

  const activeKind = getListKind(activeTeam);
  const activeStyle = LIST_KIND_STYLES[activeKind];

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1 sm:flex-initial">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('lists.switchAria')}
        onClick={() => setOpen((prev) => !prev)}
        className="group max-w-full flex items-center gap-2.5 sm:gap-3 min-w-0 text-left rounded-xl py-1 pr-2 -ml-1 pl-1 hover:bg-br-overlay/50 active:scale-[0.99] transition-all cursor-pointer"
      >
        <div
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] ${activeStyle.iconBg}`}
        >
          <ListKindIcon kind={activeKind} className="w-5 h-5" />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-br-ink group-hover:text-white truncate">
              {activeTeam.name}
            </h1>
            <ChevronDown
              className={`w-4 h-4 shrink-0 text-br-ink-2 group-hover:text-br-ink transition-transform duration-150 ${
                open ? 'rotate-180 text-br-cyan-text' : ''
              }`}
            />
            <span
              title={`Sync: ${connectionState}`}
              className={`shrink-0 inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                connectionState === 'live'
                  ? 'bg-br-success-soft text-br-success-text border-br-success-line'
                  : connectionState === 'connecting'
                    ? 'bg-br-gold-soft text-br-gold-text border-br-gold-line'
                    : 'bg-br-raised text-br-ink-3 border-br-line'
              }`}
            >
              {connectionState === 'live' ? (
                <Wifi className="w-2.5 h-2.5" />
              ) : (
                <WifiOff className="w-2.5 h-2.5" />
              )}
              <span className="sr-only sm:not-sr-only">
                {connectionState === 'live'
                  ? t('sync.live')
                  : connectionState === 'connecting'
                    ? t('sync.syncing')
                    : t('sync.offline')}
              </span>
            </span>
          </div>
          <p className="text-[11px] text-br-ink-3 truncate">
            {formatListSubtitle(activeTeam, country, t)}
          </p>
        </div>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('lists.yourLists')}
          className="absolute left-0 top-full mt-2 z-50 w-[min(21rem,calc(100vw-1.5rem))] rounded-2xl br-modal border overflow-hidden"
        >
          <div className="px-3.5 pt-3 pb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-br-ink-3">
              {t('lists.yourLists')} ({teams.length})
            </span>
          </div>

          <div className="px-2 pb-2 max-h-72 overflow-y-auto overscroll-contain space-y-1">
            {teams.map((team) => {
              const kind = getListKind(team);
              const style = LIST_KIND_STYLES[kind];
              const isActive = team.id === activeTeam.id;
              const membersSummary = formatListMembersSummary(team, t);

              return (
                <button
                  key={team.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  onClick={() => {
                    setOpen(false);
                    if (!isActive) {
                      void selectTeam(team.id);
                    }
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-br-cyan-soft border border-br-cyan-line'
                      : 'border border-transparent hover:bg-br-overlay/70'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${style.iconBg}`}
                  >
                    <ListKindIcon kind={kind} className="w-4 h-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-br-ink truncate">
                        {team.name}
                      </span>
                      <span
                        className={`shrink-0 px-1.5 py-0.2 rounded-md border text-[10px] font-medium ${style.badge}`}
                      >
                        {t(getListKindLabelKey(kind))}
                      </span>
                    </div>
                    <p className="text-[11px] text-br-ink-2 truncate mt-0.5">
                      {membersSummary}
                    </p>
                  </div>

                  {isActive && (
                    <Check className="w-4 h-4 text-br-cyan-text shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="border-t border-br-line-subtle bg-br-base/90 p-2 space-y-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenListsModal('create');
              }}
              className="w-full min-h-9 flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-br-red-text hover:bg-br-red-soft transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t('lists.newListAction')}</span>
            </button>

            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenListsModal('join');
                }}
                className="min-h-9 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-br-ink-2 hover:text-br-ink hover:bg-br-overlay/70 transition-colors cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5 text-br-cyan-text shrink-0" />
                <span className="truncate">
                  {t('lists.joinWithCodeAction')}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenListsModal('manage');
                }}
                className="min-h-9 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-br-ink-2 hover:text-br-ink hover:bg-br-overlay/70 transition-colors cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-br-ink-3 shrink-0" />
                <span className="truncate">{t('lists.manageListAction')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
