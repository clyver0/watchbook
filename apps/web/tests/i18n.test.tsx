// @vitest-environment jsdom
import { describe, expect, it, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { I18nProvider, useI18n } from '../src/context/I18nContext';
import { detectBrowserLanguage, translateGenre } from '../src/lib/i18n';

function Probe() {
  const { language, t, setPreference } = useI18n();
  return (
    <div>
      <span data-testid="lang">{language}</span>
      <span data-testid="nav-lib">{t('nav.library')}</span>
      <span data-testid="nav-cal">{t('nav.calendar')}</span>
      <button type="button" onClick={() => void setPreference('pt-BR')}>
        Switch PT
      </button>
      <button type="button" onClick={() => void setPreference('en')}>
        Switch EN
      </button>
    </div>
  );
}

describe('Auto-detecting i18n (pt-BR & en)', () => {
  const originalLanguage = Object.getOwnPropertyDescriptor(
    window.navigator,
    'language',
  );
  const originalLanguages = Object.getOwnPropertyDescriptor(
    window.navigator,
    'languages',
  );

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    if (originalLanguage) {
      Object.defineProperty(window.navigator, 'language', originalLanguage);
    }
    if (originalLanguages) {
      Object.defineProperty(window.navigator, 'languages', originalLanguages);
    }
  });

  it('auto-detects pt-BR from browser navigator.languages and translates UI & genres', () => {
    Object.defineProperty(window.navigator, 'languages', {
      value: ['pt-BR', 'pt', 'en-US'],
      configurable: true,
    });
    Object.defineProperty(window.navigator, 'language', {
      value: 'pt-BR',
      configurable: true,
    });

    expect(detectBrowserLanguage()).toBe('pt-BR');
    expect(translateGenre('pt-BR', 'Sci-Fi')).toBe('Ficção Científica');
    expect(translateGenre('pt-BR', 'Thriller')).toBe('Suspense');

    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );

    expect(screen.getByTestId('lang').textContent).toBe('pt-BR');
    expect(screen.getByTestId('nav-lib').textContent).toBe('Biblioteca');
    expect(screen.getByTestId('nav-cal').textContent).toBe('Calendário');
  });

  it('defaults to English on en-US browsers and allows manual switch to pt-BR', () => {
    Object.defineProperty(window.navigator, 'languages', {
      value: ['en-US'],
      configurable: true,
    });
    Object.defineProperty(window.navigator, 'language', {
      value: 'en-US',
      configurable: true,
    });

    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );

    expect(screen.getByTestId('lang').textContent).toBe('en');
    expect(screen.getByTestId('nav-lib').textContent).toBe('Library');

    fireEvent.click(screen.getByRole('button', { name: 'Switch PT' }));
    expect(screen.getByTestId('lang').textContent).toBe('pt-BR');
    expect(screen.getByTestId('nav-lib').textContent).toBe('Biblioteca');
  });
});
