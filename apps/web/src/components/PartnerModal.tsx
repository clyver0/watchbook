import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, HeartHandshake, Ticket, Users, X } from 'lucide-react';
import type { TeamInvite } from '@watchbook/shared';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { ApiError, api } from '../lib/api';

interface PartnerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function PartnerModal({ isOpen, onClose }: PartnerModalProps) {
  const { activeTeam, teams, selectTeam, acceptInvite, createTeam } = useAuth();
  const { t } = useI18n();
  const [invite, setInvite] = useState<TeamInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [joinCode, setJoinCode] = useState('');
  const [newSpaceName, setNewSpaceName] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !activeTeam) return null;

  const handleGenerateInvite = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await api.createInvite({ teamId: activeTeam.id });
      setInvite(res.invite);
      setCopied(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to generate invite',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in some contexts
    }
  };

  const handleJoinSpace = async (e: FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await acceptInvite(joinCode.trim());
      setJoinCode('');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid invite code');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSpace = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSpaceName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await createTeam(newSpaceName.trim());
      setNewSpaceName('');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create space');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Partner and Couple Space"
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
              <HeartHandshake className="w-5 h-5 text-amber-400 shrink-0" />
              <h2 className="text-base sm:text-lg font-semibold text-zinc-100 truncate">
                {activeTeam.name}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close partner modal"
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
          {error && (
            <div
              role="alert"
              className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          {/* Members */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />{' '}
              {t('partner.members', { count: activeTeam.members.length })}
            </h3>
            <ul className="space-y-2">
              {activeTeam.members.map((m) => (
                <li
                  key={m.userId}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#0d0f14] border border-zinc-800"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-100 truncate">
                      {m.displayName}
                    </p>
                    <p className="text-xs text-zinc-500 truncate">{m.email}</p>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-md bg-zinc-800 text-xs text-zinc-300 capitalize">
                    {m.role}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Invite Partner */}
          <div className="p-4 rounded-xl bg-[#0d0f14] border border-amber-500/20 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                {t('partner.inviteTitle')}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {t('partner.inviteDesc')}
              </p>
            </div>

            {invite ? (
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#161922] border border-amber-500/40 font-mono text-base tracking-widest text-amber-300 text-center select-all truncate">
                  {invite.code}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="shrink-0 min-h-11 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />{' '}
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
                disabled={busy}
                onClick={() => void handleGenerateInvite()}
                className="w-full min-h-11 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Ticket className="w-4 h-4" />
                {busy ? t('partner.generating') : t('partner.generateCode')}
              </button>
            )}
          </div>

          {/* Switch Space */}
          {teams.length > 1 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {t('partner.switchSpace')}
              </h3>
              <div className="flex flex-wrap gap-2">
                {teams.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      void selectTeam(t.id);
                      onClose();
                    }}
                    className={`min-h-9 px-3.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                      t.id === activeTeam.id
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                        : 'bg-[#0d0f14] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Join Another Space */}
          <form onSubmit={handleJoinSpace} className="space-y-2 pt-2 border-t border-zinc-800">
            <label
              htmlFor="partner-join-code"
              className="block text-xs font-medium text-zinc-400"
            >
              {t('partner.joinAnother')}
            </label>
            <div className="flex gap-2">
              <input
                id="partner-join-code"
                type="text"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder={t('partner.pasteCode')}
                className="flex-1 min-w-0 min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs font-mono uppercase text-zinc-100 placeholder:normal-case placeholder:font-sans"
              />
              <button
                type="submit"
                disabled={busy || !joinCode.trim()}
                className="shrink-0 min-h-10 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium text-zinc-100 cursor-pointer"
              >
                {t('common.join')}
              </button>
            </div>
          </form>

          {/* Create New Space */}
          <form onSubmit={handleCreateSpace} className="space-y-2">
            <label
              htmlFor="partner-create-space"
              className="block text-xs font-medium text-zinc-400"
            >
              {t('partner.orCreate')}
            </label>
            <div className="flex gap-2">
              <input
                id="partner-create-space"
                type="text"
                value={newSpaceName}
                onChange={(e) => setNewSpaceName(e.target.value)}
                placeholder={t('partner.newSpacePlaceholder')}
                className="flex-1 min-w-0 min-h-10 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-xs text-zinc-100"
              />
              <button
                type="submit"
                disabled={busy || !newSpaceName.trim()}
                className="shrink-0 min-h-10 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium text-zinc-100 cursor-pointer"
              >
                {t('common.create')}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
