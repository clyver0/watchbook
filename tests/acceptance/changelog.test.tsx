// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../apps/web/src/context/I18nContext';
import { ChangelogModal } from '../../apps/web/src/components/ChangelogModal';
import { useChangelog } from '../../apps/web/src/hooks/useChangelog';
import {
  CHANGELOG_RELEASES,
  LATEST_CHANGELOG_VERSION,
  compareSemver,
  getUnseenReleases,
  hasUnseenChangelog,
  type ChangelogRelease,
} from '../../apps/web/src/lib/changelog';
import {
  STORAGE_KEYS,
  setStoredLanguagePreference,
} from '../../apps/web/src/lib/storage';

const SAMPLE_RELEASES: ChangelogRelease[] = [
  {
    version: '2.0.0',
    date: '2026-12-30',
    title: {
      'pt-BR': 'Grande Atualização',
      en: 'Major Update',
    },
    changes: [
      {
        type: 'feat',
        'pt-BR': 'Novo recurso incrível.',
        en: 'Awesome new feature.',
      },
      {
        type: 'fix',
        'pt-BR': 'Correção importante.',
        en: 'Important bug fix.',
      },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-20',
    title: {
      'pt-BR': 'Melhorias Gerais',
      en: 'General Improvements',
    },
    changes: [
      {
        type: 'improvement',
        'pt-BR': 'Carregamento mais rápido.',
        en: 'Faster loading.',
      },
    ],
  },
];

function ChangelogHarness({
  releases = SAMPLE_RELEASES,
}: {
  releases?: readonly ChangelogRelease[];
}) {
  const changelog = useChangelog({ enabled: true, releases });

  return (
    <div>
      <button type="button" onClick={changelog.openManual}>
        Open History
      </button>
      <ChangelogModal
        isOpen={changelog.isOpen}
        openedAutomatically={changelog.openedAutomatically}
        releases={changelog.releases}
        unseenVersions={changelog.unseenVersions}
        onClose={changelog.close}
      />
    </div>
  );
}

describe('Changelog data & semver helpers', () => {
  it('ships valid bilingual entries in apps/web/src/data/changelog.json', () => {
    expect(CHANGELOG_RELEASES.length).toBeGreaterThan(0);
    expect(LATEST_CHANGELOG_VERSION).toMatch(/^\d+\.\d+\.\d+$/);

    for (let i = 0; i < CHANGELOG_RELEASES.length; i += 1) {
      const release = CHANGELOG_RELEASES[i];
      expect(release.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(release.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(release.title['pt-BR'].trim().length).toBeGreaterThan(0);
      expect(release.title.en.trim().length).toBeGreaterThan(0);
      expect(release.changes.length).toBeGreaterThan(0);

      for (const change of release.changes) {
        expect(['feat', 'improvement', 'fix']).toContain(change.type);
        expect(change['pt-BR'].trim().length).toBeGreaterThan(0);
        expect(change.en.trim().length).toBeGreaterThan(0);
      }

      if (i > 0) {
        expect(
          compareSemver(CHANGELOG_RELEASES[i - 1].version, release.version),
        ).toBeGreaterThan(0);
      }
    }
  });

  it('compares semver versions and detects unseen releases accurately', () => {
    expect(compareSemver('1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareSemver('1.2.0', '1.2.0')).toBe(0);
    expect(compareSemver('1.2.0', '2.0.0')).toBeLessThan(0);

    expect(hasUnseenChangelog(null, SAMPLE_RELEASES)).toBe(true);
    expect(hasUnseenChangelog('1.1.0', SAMPLE_RELEASES)).toBe(true);
    expect(hasUnseenChangelog('2.0.0', SAMPLE_RELEASES)).toBe(false);

    expect(getUnseenReleases('1.1.0', SAMPLE_RELEASES).map((r) => r.version)).toEqual([
      '2.0.0',
    ]);
    expect(getUnseenReleases('1.0.0', SAMPLE_RELEASES).map((r) => r.version)).toEqual([
      '2.0.0',
      '1.1.0',
    ]);
  });
});

describe('ChangelogModal & useChangelog hook', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens automatically on a new version, persists seen version on close, and can be reopened manually', async () => {
    await setStoredLanguagePreference('en');
    window.localStorage.setItem(STORAGE_KEYS.LAST_SEEN_CHANGELOG_VERSION, '1.1.0');

    render(
      <I18nProvider>
        <ChangelogHarness />
      </I18nProvider>,
    );

    const dialog = await screen.findByRole('dialog', {
      name: "What's New in Watchbook",
    });
    expect(dialog).toBeTruthy();
    expect(screen.getByText('Major Update')).toBeTruthy();
    expect(screen.getByText('Awesome new feature.')).toBeTruthy();

    // Older release is collapsed behind a toggle when auto-opened
    expect(screen.queryByText('General Improvements')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show older versions/i }));
    expect(screen.getByText('General Improvements')).toBeTruthy();

    // Close marks 2.0.0 as seen
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(
      window.localStorage.getItem(STORAGE_KEYS.LAST_SEEN_CHANGELOG_VERSION),
    ).toBe('2.0.0');

    // Reopening manually shows Release History with all versions visible
    fireEvent.click(screen.getByRole('button', { name: 'Open History' }));
    await screen.findByRole('dialog', { name: 'Release History' });
    expect(screen.getByText('Major Update')).toBeTruthy();
    expect(screen.getByText('General Improvements')).toBeTruthy();
  });

  it('does not auto-open when user has already seen the latest version', async () => {
    await setStoredLanguagePreference('pt-BR');
    window.localStorage.setItem(STORAGE_KEYS.LAST_SEEN_CHANGELOG_VERSION, '2.0.0');

    render(
      <I18nProvider>
        <ChangelogHarness />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    // Opening manually renders in Portuguese (BR)
    fireEvent.click(screen.getByRole('button', { name: 'Open History' }));
    await screen.findByRole('dialog', { name: 'Histórico de Atualizações' });
    expect(screen.getByText('Grande Atualização')).toBeTruthy();
    expect(screen.getByText('Novo recurso incrível.')).toBeTruthy();
    expect(screen.getByText('Melhorias Gerais')).toBeTruthy();
  });
});
