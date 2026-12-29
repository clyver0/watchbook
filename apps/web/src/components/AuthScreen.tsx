import { useState, type FormEvent } from 'react';
import {
  Download,
  Film,
  Languages,
  Lock,
  Mail,
  Server,
  Sparkles,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { ApiError } from '../lib/api';
import { InstallAppModal } from './InstallAppModal';

export function AuthScreen() {
  const {
    login,
    register,
    apiBaseUrlOverride,
    resolvedApiBaseUrl,
    setApiBaseUrlOverride,
  } = useAuth();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(apiBaseUrlOverride);
  const [serverSavedMsg, setServerSavedMsg] = useState<string | null>(null);
  const [installOpen, setInstallOpen] = useState(false);
  const pwa = usePwaInstall();
  const { t, language, setPreference } = useI18n();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register(email.trim(), password, displayName.trim());
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(t('auth.unreachable'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveServerUrl = async () => {
    await setApiBaseUrlOverride(serverUrlInput);
    setServerSavedMsg(t('auth.serverUpdated'));
    setTimeout(() => setServerSavedMsg(null), 2500);
  };

  return (
    <div className="min-h-screen bg-[#0d0f14] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shadow-lg shadow-amber-500/10">
            <Film className="w-7 h-7" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-100">
            Watchbook
          </h1>
          <p className="text-sm text-zinc-400">{t('auth.tagline')}</p>
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              onClick={() =>
                void setPreference(language === 'pt-BR' ? 'en' : 'pt-BR')
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#161922] border border-zinc-800 text-[11px] font-medium text-zinc-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-amber-400" />
              {language === 'pt-BR' ? 'PT-BR · Switch to English' : 'EN · Mudar para Português'}
            </button>
          </div>
        </div>

        <div className="bg-[#161922] border border-zinc-800/80 rounded-2xl p-6 shadow-2xl">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0d0f14] rounded-xl border border-zinc-800/70 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                mode === 'login'
                  ? 'bg-amber-500 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t('auth.signIn')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                mode === 'register'
                  ? 'bg-amber-500 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t('auth.createAccount')}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-display-name"
                  className="block text-xs font-medium text-zinc-300"
                >
                  {t('auth.displayName')}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-display-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t('auth.displayNamePlaceholder')}
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/70"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-zinc-300"
              >
                {t('auth.email')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  className="w-full pl-10 pr-3.5 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/70"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-zinc-300"
              >
                {t('auth.password')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === 'register'
                      ? t('auth.passwordMinHint')
                      : '••••••••'
                  }
                  className="w-full pl-10 pr-3.5 py-2.5 bg-[#0d0f14] border border-zinc-800 rounded-xl text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/70"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {submitting
                ? t('auth.pleaseWait')
                : mode === 'login'
                  ? t('auth.signInSubmit')
                  : t('auth.createSubmit')}
            </button>
          </form>
        </div>

        <div className="text-center space-y-3">
          {!pwa.isNative && (
            <div>
              <button
                type="button"
                onClick={() => setInstallOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-semibold text-amber-300 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {t('auth.installAppCta')}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowServerConfig((s) => !s)}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-amber-400 transition-colors"
          >
            <Server className="w-3.5 h-3.5" />
            {t('auth.serverConnection', { url: resolvedApiBaseUrl })}
          </button>

          {showServerConfig && (
            <div className="bg-[#161922] border border-zinc-800/80 rounded-xl p-4 text-left space-y-2.5">
              <label
                htmlFor="auth-server-url"
                className="block text-xs font-medium text-zinc-300"
              >
                {t('auth.customServerLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  id="auth-server-url"
                  type="url"
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                  placeholder="http://192.168.1.50:3001"
                  className="flex-1 px-3 py-2 bg-[#0d0f14] border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/70"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveServerUrl()}
                  className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100"
                >
                  {t('common.save')}
                </button>
              </div>
              {serverSavedMsg && (
                <p className="text-xs text-emerald-400">{serverSavedMsg}</p>
              )}
            </div>
          )}
        </div>
      </div>

      <InstallAppModal
        isOpen={installOpen}
        onClose={() => setInstallOpen(false)}
      />
    </div>
  );
}
