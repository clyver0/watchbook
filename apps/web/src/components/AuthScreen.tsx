import { useState, type FormEvent } from 'react';
import {
  Download,
  Film,
  Languages,
  Lock,
  Mail,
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
  } = useAuth();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
        await register(
          email.trim(),
          password,
          displayName.trim(),
          t('lists.defaultPersonalName'),
        );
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

  return (
    <div className="relative isolate min-h-dvh flex flex-col items-center justify-center px-4 py-8 sm:py-10">
      <div aria-hidden="true" className="br-atmosphere-stage" />

      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-br-red-soft border border-br-red-line text-br-red-text shadow-[0_12px_32px_-8px_rgba(204,30,44,0.5),inset_0_1px_0_rgba(255,168,174,0.2)]">
            <Film className="w-7 h-7" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-br-ink">
            Watchbook
          </h1>
          <p className="text-sm text-br-ink-2">{t('auth.tagline')}</p>
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              onClick={() =>
                void setPreference(language === 'pt-BR' ? 'en' : 'pt-BR')
              }
              className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full br-btn-secondary text-xs font-medium text-br-ink-2 hover:border-br-cyan-line hover:text-br-cyan-text transition-colors cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-br-cyan-text" />
              {language === 'pt-BR' ? 'PT-BR · Switch to English' : 'EN · Mudar para Português'}
            </button>
          </div>
        </div>

        <div className="br-modal border rounded-2xl p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-1 p-1 br-recessed rounded-xl mb-5 sm:mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`min-h-10 py-2 text-sm font-medium rounded-lg transition-all cursor-pointer ${
                mode === 'login'
                  ? 'br-btn-primary'
                  : 'text-br-ink-2 hover:text-br-ink'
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
              className={`min-h-10 py-2 text-sm font-medium rounded-lg transition-all cursor-pointer ${
                mode === 'register'
                  ? 'br-btn-primary'
                  : 'text-br-ink-2 hover:text-br-ink'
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
                  className="block text-xs font-medium text-br-ink-2"
                >
                  {t('auth.displayName')}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-br-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-display-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t('auth.displayNamePlaceholder')}
                    className="w-full min-h-11 pl-10 pr-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-br-ink-2"
              >
                {t('auth.email')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-br-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  className="w-full min-h-11 pl-10 pr-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-br-ink-2"
              >
                {t('auth.password')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-br-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={
                    mode === 'register' ? 'new-password' : 'current-password'
                  }
                  required
                  minLength={mode === 'register' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === 'register'
                      ? t('auth.passwordMinHint')
                      : '••••••••'
                  }
                  className="w-full min-h-11 pl-10 pr-3.5 py-2.5 br-input rounded-xl text-base sm:text-sm placeholder:text-br-ink-3"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="text-xs text-br-danger-text bg-br-danger-soft border border-br-danger-line rounded-xl px-3.5 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-11 py-2.5 px-4 rounded-xl br-btn-primary active:scale-[0.99] disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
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

        {!pwa.isNative && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="min-h-10 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-br-cyan-soft hover:bg-br-cyan-soft-hover border border-br-cyan-line text-xs font-semibold text-br-cyan-text transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              {t('auth.installAppCta')}
            </button>
          </div>
        )}
      </div>

      <InstallAppModal
        isOpen={installOpen}
        onClose={() => setInstallOpen(false)}
      />
    </div>
  );
}
