import { useState, type FormEvent } from 'react';
import { HeartHandshake, LogOut, PlusCircle, Ticket } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { ApiError } from '../lib/api';
import { COUNTRY_OPTIONS } from '../lib/mediaHelpers';

export function OnboardingScreen() {
  const { user, country, createTeam, acceptInvite, logout } = useAuth();
  const { t } = useI18n();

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
      await createTeam(spaceName.trim(), spaceCountry);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to create couple space',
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
    <div className="min-h-dvh bg-[#0d0f14] px-4 py-6 sm:py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-2xl space-y-5 sm:space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-amber-400 font-semibold">
              {t('onboarding.welcome', { name: user?.displayName ?? '' })}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-zinc-100 mt-1 leading-tight">
              {t('onboarding.title')}
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              {t('onboarding.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="shrink-0 whitespace-nowrap min-h-10 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {t('common.signOut')}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-4 py-3"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {/* Create Space */}
          <form
            onSubmit={handleCreate}
            className="bg-[#161922] border border-zinc-800/80 rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-5"
          >
            <div className="space-y-4">
              <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
                <HeartHandshake className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-zinc-100">
                  {t('onboarding.createSpaceTitle')}
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  {t('onboarding.createSpaceDesc')}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-space-name"
                  className="block text-xs font-medium text-zinc-300"
                >
                  {t('onboarding.spaceName')}
                </label>
                <input
                  id="create-space-name"
                  type="text"
                  required
                  value={spaceName}
                  onChange={(e) => setSpaceName(e.target.value)}
                  placeholder={t('onboarding.spaceNamePlaceholder')}
                  className="w-full min-h-11 px-3.5 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/70"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-space-country"
                  className="block text-xs font-medium text-zinc-300"
                >
                  {t('onboarding.streamingRegion')}
                </label>
                <select
                  id="create-space-country"
                  value={spaceCountry}
                  onChange={(e) => setSpaceCountry(e.target.value)}
                  className="w-full min-h-11 px-3.5 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm text-zinc-100 focus:outline-none focus:border-amber-500/70"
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
              className="w-full min-h-11 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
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
            className="bg-[#161922] border border-zinc-800/80 rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-5"
          >
            <div className="space-y-4">
              <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <Ticket className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-zinc-100">
                  {t('onboarding.joinSpaceTitle')}
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  {t('onboarding.joinSpaceDesc')}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="join-invite-code"
                  className="block text-xs font-medium text-zinc-300"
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
                  className="w-full min-h-11 px-3.5 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-base sm:text-sm font-mono uppercase tracking-wider text-zinc-100 placeholder:text-zinc-600 placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-emerald-500/70"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busyAction !== null}
              className="w-full min-h-11 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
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
