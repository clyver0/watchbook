import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ImagePlus,
  LogOut,
  Plus,
  Sparkles,
  Ticket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  MAX_TEAM_MEMBERS,
  type TeamInvite,
  type TeamKind,
} from '@watchbook/shared';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { ApiError, api } from '../lib/api';
import { IconUploadError, processListIconFile } from '../lib/imageUpload';
import {
  getListKind,
  getListKindDescKey,
  getListKindLabelKey,
  getListKindPlaceholderKey,
  LIST_KIND_STYLES,
  LIST_KINDS,
} from '../lib/listHelpers';
import { ListAvatar, ListKindIcon, type ListsModalTab } from './ListSwitcher';

export interface ListsModalProps {
  isOpen: boolean;
  initialTab?: ListsModalTab;
  onClose: () => void;
}

export function ListsModal({
  isOpen,
  initialTab = 'manage',
  onClose,
}: ListsModalProps) {
  const {
    user,
    activeTeam,
    teams,
    selectTeam,
    acceptInvite,
    createTeam,
    updateTeam,
    deleteTeam,
  } = useAuth();
  const { t } = useI18n();

  const [tab, setTab] = useState<ListsModalTab>(initialTab);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Manage tab state
  const [editName, setEditName] = useState('');
  const [editKind, setEditKind] = useState<TeamKind>('personal');
  const [editIconUrl, setEditIconUrl] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [invite, setInvite] = useState<TeamInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Create tab state
  const [createKind, setCreateKind] = useState<TeamKind>('couple');
  const [createName, setCreateName] = useState('');
  const [createIconUrl, setCreateIconUrl] = useState<string | null>(null);

  // Join tab state
  const [joinCode, setJoinCode] = useState('');

  const editIconInputRef = useRef<HTMLInputElement | null>(null);
  const createIconInputRef = useRef<HTMLInputElement | null>(null);
  const activeTeamIdRef = useRef<string | null>(activeTeam?.id ?? null);
  activeTeamIdRef.current = activeTeam?.id ?? null;

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setError(null);
    setSavedNotice(false);
    setConfirmingDelete(false);
    setInvite(null);
    setCopied(false);
    setCreateName('');
    setCreateKind('couple');
    setCreateIconUrl(null);
    setJoinCode('');
    if (activeTeam) {
      setEditName(activeTeam.name);
      setEditKind(getListKind(activeTeam));
      setEditIconUrl(activeTeam.iconUrl ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!activeTeam) return;
    setEditName(activeTeam.name);
    setEditKind(getListKind(activeTeam));
    setEditIconUrl(activeTeam.iconUrl ?? null);
    setInvite(null);
    setCopied(false);
    setSavedNotice(false);
    setConfirmingDelete(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTeam?.id]);

  useEffect(() => {
    if (!activeTeam) return;
    setEditName(activeTeam.name);
    setEditKind(getListKind(activeTeam));
    setEditIconUrl(activeTeam.iconUrl ?? null);
  }, [activeTeam?.name, activeTeam?.kind, activeTeam?.iconUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !activeTeam) return null;

  const activeKind = getListKind(activeTeam);
  const currentMember = activeTeam.members.find((m) => m.userId === user?.id);
  const isOwner = currentMember?.role === 'owner';
  const isBusy = busyAction !== null;
  const isTeamFull = activeTeam.members.length >= MAX_TEAM_MEMBERS;

  const trimmedEditName = editName.trim();
  const currentIconUrl = activeTeam.iconUrl ?? null;
  const hasEditChanges =
    trimmedEditName.length > 0 &&
    (trimmedEditName !== activeTeam.name ||
      editKind !== activeKind ||
      editIconUrl !== currentIconUrl);

  const handleIconFileSelected = async (
    e: ChangeEvent<HTMLInputElement>,
    target: 'edit' | 'create',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusyAction('icon');
    try {
      const dataUrl = await processListIconFile(file);
      if (target === 'edit') {
        setEditIconUrl(dataUrl);
      } else {
        setCreateIconUrl(dataUrl);
      }
    } catch (err) {
      if (err instanceof IconUploadError) {
        if (err.code === 'INVALID_TYPE') {
          setError(t('lists.iconErrorInvalidType'));
        } else if (err.code === 'TOO_LARGE') {
          setError(t('lists.iconErrorTooLarge'));
        } else {
          setError(t('lists.iconErrorFailed'));
        }
      } else {
        setError(t('lists.iconErrorFailed'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveListDetails = async (e: FormEvent) => {
    e.preventDefault();
    if (!hasEditChanges) return;
    setError(null);
    setSavedNotice(false);
    setBusyAction('save');
    try {
      await updateTeam(activeTeam.id, {
        name: trimmedEditName,
        kind: editKind,
        ...(editIconUrl !== currentIconUrl ? { iconUrl: editIconUrl } : {}),
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to update list',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateInvite = async () => {
    const targetTeamId = activeTeam.id;
    setError(null);
    setBusyAction('invite');
    try {
      const res = await api.createInvite({ teamId: targetTeamId });
      if (activeTeamIdRef.current === targetTeamId) {
        setInvite(res.invite);
        setCopied(false);
      }
    } catch (err) {
      if (activeTeamIdRef.current === targetTeamId) {
        setError(
          err instanceof ApiError ? err.message : 'Failed to generate invite',
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopy = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in some contexts
    }
  };

  const handleDeleteOrLeave = async () => {
    setError(null);
    setBusyAction('delete');
    try {
      await deleteTeam(activeTeam.id);
      setConfirmingDelete(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to remove list',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateList = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = createName.trim();
    if (!trimmed) return;
    setError(null);
    setBusyAction('create');
    try {
      await createTeam(trimmed, {
        kind: createKind,
        ...(createIconUrl ? { iconUrl: createIconUrl } : {}),
      });
      setCreateName('');
      setCreateIconUrl(null);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to create list',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoinList = async (e: FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setError(null);
    setBusyAction('join');
    try {
      await acceptInvite(joinCode.trim());
      setJoinCode('');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid invite code');
    } finally {
      setBusyAction(null);
    }
  };

  const shareTitle =
    activeKind === 'personal'
      ? t('lists.sharePersonalTitle')
      : activeKind === 'couple'
        ? t('lists.shareCoupleTitle')
        : activeKind === 'friends'
          ? t('lists.shareFriendsTitle')
          : t('lists.shareCustomTitle');

  const shareDesc =
    activeKind === 'personal'
      ? t('lists.sharePersonalDesc')
      : activeKind === 'couple'
        ? t('lists.shareCoupleDesc')
        : activeKind === 'friends'
          ? t('lists.shareFriendsDesc')
          : t('lists.shareCustomDesc');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('lists.modalTitle')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 br-modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg br-modal border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 sm:py-4 br-modal-header flex flex-col gap-3">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-br-line-strong mx-auto"
          />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <ListAvatar
                kind={activeKind}
                iconUrl={activeTeam.iconUrl}
                sizeClass="w-8 h-8 rounded-xl"
                iconClass="w-4 h-4"
              />
              <h2 className="text-base sm:text-lg font-semibold text-br-ink truncate">
                {t('lists.modalTitle')}
              </h2>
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

          {/* Segmented Tab Bar */}
          <div
            role="tablist"
            aria-label={t('lists.modalTitle')}
            className="grid grid-cols-3 gap-1 p-1 rounded-xl br-recessed"
          >
            {(
              [
                { id: 'manage', label: t('lists.tab.manage') },
                { id: 'create', label: t('lists.tab.create') },
                { id: 'join', label: t('lists.tab.join') },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                }}
                className={`min-h-9 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer truncate ${
                  tab === item.id
                    ? 'br-btn-primary'
                    : 'text-br-ink-2 hover:text-br-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div
          className="p-4 sm:p-5 space-y-5 overflow-y-auto overscroll-contain flex-1"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          {error && (
            <div
              role="alert"
              className="text-xs text-br-danger-text bg-br-danger-soft border border-br-danger-line rounded-xl px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          {tab === 'manage' && (
            <>
              {/* Quick List Switcher Pills */}
              {teams.length > 1 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink-2">
                    {t('partner.switchSpace')}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {teams.map((team) => {
                      const kind = getListKind(team);
                      const isActive = team.id === activeTeam.id;
                      return (
                        <button
                          key={team.id}
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (!isActive) {
                              void selectTeam(team.id);
                            }
                          }}
                          className={`min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                            isActive
                              ? 'bg-br-cyan-soft border-br-cyan-line text-br-cyan-text'
                              : 'br-recessed text-br-ink-2 hover:text-br-ink hover:border-br-line-strong'
                          }`}
                        >
                          {team.iconUrl ? (
                            <img
                              src={team.iconUrl}
                              alt=""
                              className="w-4 h-4 rounded object-cover shrink-0"
                            />
                          ) : (
                            <ListKindIcon kind={kind} className="w-3.5 h-3.5" />
                          )}
                          <span className="truncate max-w-40">{team.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Rename, Icon & Edit List Type */}
              <form
                onSubmit={handleSaveListDetails}
                className="p-4 rounded-xl br-recessed space-y-3.5"
              >
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-br-ink-2">
                    {t('lists.iconLabel')}
                  </span>
                  <div className="flex items-center gap-3">
                    <ListAvatar
                      kind={editKind}
                      iconUrl={editIconUrl}
                      sizeClass="w-12 h-12 rounded-xl"
                      iconClass="w-6 h-6"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={editIconInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          aria-label={t('lists.iconUploadBtn')}
                          onChange={(e) => void handleIconFileSelected(e, 'edit')}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => editIconInputRef.current?.click()}
                          className="min-h-8 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg br-btn-secondary text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          {editIconUrl
                            ? t('lists.iconChangeBtn')
                            : t('lists.iconUploadBtn')}
                        </button>
                        {editIconUrl && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setEditIconUrl(null)}
                            className="min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-br-danger-text hover:bg-br-danger-soft border border-transparent hover:border-br-danger-line transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            {t('lists.iconRemoveBtn')}
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-br-ink-3">
                        {t('lists.iconHint')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="lists-edit-name"
                    className="block text-xs font-medium text-br-ink-2"
                  >
                    {t('lists.nameLabel')}
                  </label>
                  <input
                    id="lists-edit-name"
                    type="text"
                    maxLength={80}
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full min-h-10 px-3 py-2 br-input rounded-xl text-base sm:text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-br-ink-2">
                    {t('lists.typeLabel')}
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {LIST_KINDS.map((kind) => {
                      const selected = editKind === kind;
                      return (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => setEditKind(kind)}
                          className={`min-h-9 px-2.5 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            selected
                              ? LIST_KIND_STYLES[kind].selectedPill
                              : 'bg-br-surface border-br-line text-br-ink-2 hover:text-br-ink hover:border-br-line-strong'
                          }`}
                        >
                          <ListKindIcon kind={kind} className="w-3.5 h-3.5" />
                          <span>{t(getListKindLabelKey(kind))}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-xs text-br-success-text">
                    {savedNotice ? t('lists.savedChanges') : ''}
                  </span>
                  <button
                    type="submit"
                    disabled={!hasEditChanges || isBusy}
                    className="min-h-9 px-4 py-1.5 rounded-xl br-btn-primary disabled:opacity-40 font-semibold text-xs cursor-pointer"
                  >
                    {busyAction === 'save'
                      ? t('common.saving')
                      : t('common.save')}
                  </button>
                </div>
              </form>

              {/* Members */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-br-ink-2 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />{' '}
                  {t('partner.members', {
                    count: activeTeam.members.length,
                    max: MAX_TEAM_MEMBERS,
                  })}
                </h3>
                <ul className="space-y-2 max-h-60 overflow-y-auto overscroll-contain pr-0.5">
                  {activeTeam.members.map((m) => (
                    <li
                      key={m.userId}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl br-recessed"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-br-ink truncate">
                          {m.displayName}
                        </p>
                        <p className="text-xs text-br-ink-3 truncate">
                          {m.email}
                        </p>
                      </div>
                      <span className="shrink-0 px-2 py-0.5 rounded-md bg-br-raised border border-br-line text-xs text-br-ink-2">
                        {m.role === 'owner'
                          ? t('lists.role.owner')
                          : t('lists.role.member')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Invite / Sharing Card */}
              <div className="p-4 rounded-xl br-recessed border-br-cyan-line space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-br-ink">
                    {shareTitle}
                  </h3>
                  <p className="text-xs text-br-ink-2 mt-0.5 leading-relaxed">
                    {shareDesc}
                  </p>
                </div>

                {activeKind === 'personal' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateKind('couple');
                      setTab('create');
                      setError(null);
                    }}
                    className="w-full min-h-10 py-2 px-3.5 rounded-xl bg-br-red-soft hover:bg-br-red-soft-hover border border-br-red-line text-br-red-text font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {t('lists.createSharedCta')}
                  </button>
                )}

                {isTeamFull ? (
                  <p className="text-xs text-br-gold-text bg-br-gold-soft border border-br-gold-line rounded-xl px-3 py-2">
                    {t('lists.teamFullNotice')}
                  </p>
                ) : invite ? (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-br-surface border border-br-cyan-line font-mono text-base tracking-widest text-br-cyan-text text-center select-all truncate">
                      {invite.code}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="shrink-0 min-h-11 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl br-btn-secondary text-xs font-medium cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="w-4 h-4 text-br-success-text" />{' '}
                          {t('common.copied')}
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" /> {t('common.copy')}
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleGenerateInvite()}
                    className={`w-full min-h-11 py-2.5 px-4 rounded-xl active:scale-[0.99] disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer ${
                      activeKind === 'personal'
                        ? 'br-btn-secondary'
                        : 'br-btn-cyan'
                    }`}
                  >
                    <Ticket className="w-4 h-4" />
                    {busyAction === 'invite'
                      ? t('partner.generating')
                      : t('partner.generateCode')}
                  </button>
                )}
              </div>

              {/* Remove / Leave List (only when user has > 1 list) */}
              {teams.length > 1 && (
                <div className="pt-2 border-t border-br-line-subtle">
                  {confirmingDelete ? (
                    <div className="p-3.5 rounded-xl bg-br-danger-soft border border-br-danger-line space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-br-danger-text shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-br-danger-text">
                            {isOwner
                              ? t('lists.confirmDeleteTitle', {
                                  name: activeTeam.name,
                                })
                              : t('lists.confirmLeaveTitle', {
                                  name: activeTeam.name,
                                })}
                          </p>
                          <p className="text-[11px] text-br-danger-text/80 leading-relaxed">
                            {isOwner
                              ? t('lists.confirmDeleteDesc')
                              : t('lists.confirmLeaveDesc')}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmingDelete(false)}
                          className="min-h-8 px-3 py-1 rounded-lg br-btn-secondary text-xs font-medium cursor-pointer"
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteOrLeave()}
                          className="min-h-8 px-3 py-1 rounded-lg br-btn-danger disabled:opacity-50 text-xs font-semibold cursor-pointer"
                        >
                          {busyAction === 'delete'
                            ? t('lists.deleting')
                            : isOwner
                              ? t('lists.confirmDeleteAction')
                              : t('lists.confirmLeaveAction')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmingDelete(true)}
                      className="w-full min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-br-danger-soft hover:bg-br-danger-soft-hover border border-br-danger-line text-xs font-semibold text-br-danger-text transition-colors cursor-pointer"
                    >
                      {isOwner ? (
                        <Trash2 className="w-3.5 h-3.5" />
                      ) : (
                        <LogOut className="w-3.5 h-3.5" />
                      )}
                      {isOwner
                        ? t('lists.deleteListBtn')
                        : t('lists.leaveListBtn')}
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'create' && (
            <form onSubmit={handleCreateList} className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-br-ink">
                  {t('lists.createTitle')}
                </h3>
                <p className="text-xs text-br-ink-2 mt-0.5">
                  {t('lists.createDesc')}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {LIST_KINDS.map((kind) => {
                  const selected = createKind === kind;
                  const style = LIST_KIND_STYLES[kind];
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setCreateKind(kind)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer space-y-1.5 ${
                        selected
                          ? style.selectedCard
                          : 'br-recessed hover:border-br-line-strong text-br-ink-2'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${style.iconBg}`}
                        >
                          <ListKindIcon kind={kind} className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-xs font-semibold text-br-ink">
                          {t(getListKindLabelKey(kind))}
                        </span>
                      </div>
                      <p className="text-[11px] text-br-ink-2 leading-snug">
                        {t(getListKindDescKey(kind))}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-br-ink-2">
                  {t('lists.iconLabel')}
                </span>
                <div className="flex items-center gap-3 p-3 rounded-xl br-recessed">
                  <ListAvatar
                    kind={createKind}
                    iconUrl={createIconUrl}
                    sizeClass="w-11 h-11 rounded-xl"
                    iconClass="w-5 h-5"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={createIconInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        aria-label={t('lists.iconUploadBtn')}
                        onChange={(e) => void handleIconFileSelected(e, 'create')}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => createIconInputRef.current?.click()}
                        className="min-h-8 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg br-btn-secondary text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        {createIconUrl
                          ? t('lists.iconChangeBtn')
                          : t('lists.iconUploadBtn')}
                      </button>
                      {createIconUrl && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setCreateIconUrl(null)}
                          className="min-h-8 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-br-danger-text hover:bg-br-danger-soft border border-transparent hover:border-br-danger-line transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          {t('lists.iconRemoveBtn')}
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-br-ink-3">
                      {t('lists.iconHint')}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="lists-create-name"
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('lists.nameLabel')}
                </label>
                <input
                  id="lists-create-name"
                  type="text"
                  maxLength={80}
                  required
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder={t(getListKindPlaceholderKey(createKind))}
                  className="w-full min-h-11 px-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
                />
              </div>

              <button
                type="submit"
                disabled={isBusy || !createName.trim()}
                className="w-full min-h-11 py-2.5 px-4 rounded-xl br-btn-primary active:scale-[0.99] disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {busyAction === 'create'
                  ? t('lists.creatingBtn')
                  : t('lists.createBtn')}
              </button>
            </form>
          )}

          {tab === 'join' && (
            <form onSubmit={handleJoinList} className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-br-cyan-soft border border-br-cyan-line text-br-cyan-text flex items-center justify-center shrink-0">
                  <Ticket className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-br-ink">
                    {t('lists.joinTitle')}
                  </h3>
                  <p className="text-xs text-br-ink-2 mt-0.5 leading-relaxed">
                    {t('lists.joinDesc')}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="lists-join-code"
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('onboarding.inviteCode')}
                </label>
                <input
                  id="lists-join-code"
                  type="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder={t('partner.pasteCode')}
                  className="w-full min-h-11 px-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm font-mono uppercase tracking-wider placeholder:normal-case placeholder:font-sans placeholder:text-br-ink-3"
                />
              </div>

              <button
                type="submit"
                disabled={isBusy || !joinCode.trim()}
                className="w-full min-h-11 py-2.5 px-4 rounded-xl br-btn-cyan active:scale-[0.99] disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Ticket className="w-4 h-4" />
                {busyAction === 'join'
                  ? t('lists.joiningBtn')
                  : t('lists.joinBtn')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
