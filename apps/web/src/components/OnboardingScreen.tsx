import { useState, type FormEvent } from 'react';
import { ListVideo, LogOut, PlusCircle, Ticket } from 'lucide-react';
import type { TeamKind } from '@watchbook/shared';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { ApiError } from '../lib/api';
import {
  getListKindLabelKey,
  getListKindPlaceholderKey,
  LIST_KIND_STYLES,
  LIST_KINDS,
} from '../lib/listHelpers';
import { COUNTRY_OPTIONS } from '../lib/mediaHelpers';
import { ListKindIcon } from './ListSwitcher';

export function OnboardingScreen() {
  const { user, country, createTeam, acceptInvite, logout } = useAuth();
  const { t } = useI18n();

  const [listKind, setListKind] = useState<TeamKind>('personal');
  const [spaceName, setSpaceName] = useState('');
  const [spaceCountry, setSpaceCountry] = useState(country);
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'create' | 'join' | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!spaceName.trim()) return;
    setError(null);
    setBusyAction('create');
    try {
      await createTeam(spaceName.trim(), {
        kind: listKind,
        preferredCountry: spaceCountry,
      });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to create list',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setError(null);
    setBusyAction('join');
    try {
      await acceptInvite(inviteCode.trim());
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to join invite code',
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="relative isolate min-h-dvh px-4 py-6 sm:py-8 flex flex-col items-center justify-center">
      <div aria-hidden="true" className="br-atmosphere-stage" />

      <div className="w-full max-w-2xl space-y-5 sm:space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-br-cyan-text font-semibold">
              {t('onboarding.welcome', { name: user?.displayName ?? '' })}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-br-ink mt-1 leading-tight">
              {t('onboarding.title')}
            </h1>
            <p className="text-sm text-br-ink-2 mt-1">
              {t('onboarding.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="shrink-0 whitespace-nowrap min-h-10 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl br-btn-secondary text-xs font-medium text-br-ink-2 hover:text-br-ink cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {t('common.signOut')}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="text-sm text-br-danger-text bg-br-danger-soft border border-br-danger-line rounded-xl px-4 py-3"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {/* Create Space */}
          <form
            onSubmit={handleCreate}
            className="br-modal border rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-5"
          >
            <div className="space-y-4">
              <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-br-red-soft text-br-red-text border border-br-red-line">
                <ListVideo className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-br-ink">
                  {t('onboarding.createSpaceTitle')}
                </h2>
                <p className="text-xs text-br-ink-2 mt-1">
                  {t('onboarding.createSpaceDesc')}
                </p>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-br-ink-2">
                  {t('lists.typeLabel')}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {LIST_KINDS.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setListKind(kind)}
                      className={`min-h-9 px-2.5 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        listKind === kind
                          ? LIST_KIND_STYLES[kind].selectedPill
                          : 'br-recessed text-br-ink-2 hover:text-br-ink hover:border-br-line-strong'
                      }`}
                    >
                      <ListKindIcon kind={kind} className="w-3.5 h-3.5" />
                      <span>{t(getListKindLabelKey(kind))}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-space-name"
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('onboarding.spaceName')}
                </label>
                <input
                  id="create-space-name"
                  type="text"
                  required
                  value={spaceName}
                  onChange={(e) => setSpaceName(e.target.value)}
                  placeholder={t(getListKindPlaceholderKey(listKind))}
                  className="w-full min-h-11 px-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-space-country"
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('onboarding.streamingRegion')}
                </label>
                <select
                  id="create-space-country"
                  value={spaceCountry}
                  onChange={(e) => setSpaceCountry(e.target.value)}
                  className="w-full min-h-11 px-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={busyAction !== null}
              className="w-full min-h-11 py-2.5 px-4 rounded-xl br-btn-primary active:scale-[0.99] disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              {busyAction === 'create'
                ? t('onboarding.creating')
                : t('onboarding.createSpaceBtn')}
            </button>
          </form>

          {/* Join Space */}
          <form
            onSubmit={handleJoin}
            className="br-modal border rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-5"
          >
            <div className="space-y-4">
              <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-br-cyan-soft text-br-cyan-text border border-br-cyan-line">
                <Ticket className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-br-ink">
                  {t('onboarding.joinSpaceTitle')}
                </h2>
                <p className="text-xs text-br-ink-2 mt-1">
                  {t('onboarding.joinSpaceDesc')}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="join-invite-code"
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('onboarding.inviteCode')}
                </label>
                <input
                  id="join-invite-code"
                  type="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder={t('onboarding.inviteCodePlaceholder')}
                  className="w-full min-h-11 px-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm font-mono uppercase tracking-wider placeholder:text-br-ink-3 placeholder:normal-case placeholder:font-sans"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busyAction !== null}
              className="w-full min-h-11 py-2.5 px-4 rounded-xl br-btn-cyan active:scale-[0.99] disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Ticket className="w-4 h-4" />
              {busyAction === 'join'
                ? t('onboarding.joining')
                : t('onboarding.joinSpaceBtn')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
