// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  within,
} from '@testing-library/react';
import {
  DEFAULT_SCHEDULE_PREFS,
  type SchedulePrefs,
  type WatchItem,
} from '@watchbook/shared';
import { I18nProvider } from '../src/context/I18nContext';
import { ScheduleCalendar } from '../src/components/ScheduleCalendar';

const SAMPLE_ITEMS: WatchItem[] = [
  {
    id: 'movie-1',
    teamId: 'team-1',
    title: 'Inception',
    mediaType: 'movie',
    status: 'queued',
    position: 0,
    version: 1,
    year: 2010,
    externalIds: {},
    addedByUserId: 'u1',
    updatedByUserId: 'u1',
    movieProgress: { watchedMinutes: 0, totalMinutes: 148 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'series-1',
    teamId: 'team-1',
    title: 'Severance',
    mediaType: 'series',
    status: 'watching',
    position: 1,
    version: 1,
    year: 2022,
    externalIds: {},
    addedByUserId: 'u1',
    updatedByUserId: 'u1',
    seriesProgress: { currentSeason: 1, currentEpisode: 1, watchedEpisodes: 1 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('ScheduleCalendar unified agenda, safe delete, detail modal triggers & routine modal', () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('shows the full agenda immediately without a monthly calendar grid and hides routine controls by default', () => {
    const onSavePrefs = vi.fn().mockResolvedValue(undefined);
    const onEditItem = vi.fn();

    render(
      <I18nProvider>
        <ScheduleCalendar
          teamId="team-1"
          activeItems={SAMPLE_ITEMS}
          savedPrefs={DEFAULT_SCHEDULE_PREFS}
          onSavePrefs={onSavePrefs}
          onEditItem={onEditItem}
        />
      </I18nProvider>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText('Max Movies per Day')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /previous month|mês anterior/i }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: /edit routine|editar rotina/i }),
    ).toBeTruthy();

    expect(screen.getAllByText('Inception').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Severance').length).toBeGreaterThan(0);
  });

  it('opens detail view when clicking title or poster, and supports reorder, complete & edit directly inside agenda', () => {
    const onSavePrefs = vi.fn().mockResolvedValue(undefined);
    const onMove = vi.fn();
    const onComplete = vi.fn();
    const onQuickUpdateProgress = vi.fn();
    const onOpenDetail = vi.fn();
    const onEditItem = vi.fn();
    const onDelete = vi.fn();

    render(
      <I18nProvider>
        <ScheduleCalendar
          teamId="team-1"
          activeItems={SAMPLE_ITEMS}
          savedPrefs={DEFAULT_SCHEDULE_PREFS}
          onSavePrefs={onSavePrefs}
          onMove={onMove}
          onComplete={onComplete}
          onQuickUpdateProgress={onQuickUpdateProgress}
          onOpenDetail={onOpenDetail}
          onEditItem={onEditItem}
          onDelete={onDelete}
        />
      </I18nProvider>,
    );

    // Click title -> opens detail modal
    fireEvent.click(screen.getAllByRole('button', { name: 'Severance' })[0]!);
    expect(onOpenDetail).toHaveBeenCalledWith(SAMPLE_ITEMS[1]);

    // Click poster -> opens detail modal
    fireEvent.click(
      screen.getAllByRole('button', {
        name: /view details for Inception|ver detalhes de Inception/i,
      })[0]!,
    );
    expect(onOpenDetail).toHaveBeenCalledWith(SAMPLE_ITEMS[0]);

    // Move Severance up
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Move Severance up' })[0]!,
    );
    expect(onMove).toHaveBeenCalledWith('series-1', 0);

    // Complete movie Inception
    fireEvent.click(
      screen.getByRole('button', {
        name: /mark movie completed \(Inception\)|concluir filme \(Inception\)/i,
      }),
    );
    expect(onComplete).toHaveBeenCalledWith(SAMPLE_ITEMS[0]);

    // Mark specific episode S01E02 watched on Severance
    fireEvent.click(
      screen.getByRole('button', {
        name: /S01E02.*\(Severance\)/i,
      }),
    );
    expect(onQuickUpdateProgress).toHaveBeenCalledWith(
      SAMPLE_ITEMS[1],
      expect.objectContaining({
        status: 'watching',
        seriesProgress: expect.objectContaining({
          currentSeason: 1,
          currentEpisode: 2,
        }),
      }),
    );

    // Edit directly from agenda
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Edit Inception' })[0]!,
    );
    expect(onEditItem).toHaveBeenCalledWith(SAMPLE_ITEMS[0]);
  });

  it('asks whether to remove only the episode or delete the entire series (with confirmation) when deleting a series slot', async () => {
    const onSavePrefs = vi.fn().mockResolvedValue(undefined);
    const onEditItem = vi.fn();
    const onDelete = vi.fn();

    render(
      <I18nProvider>
        <ScheduleCalendar
          teamId="team-1"
          activeItems={SAMPLE_ITEMS}
          savedPrefs={DEFAULT_SCHEDULE_PREFS}
          onSavePrefs={onSavePrefs}
          onEditItem={onEditItem}
          onDelete={onDelete}
        />
      </I18nProvider>,
    );

    // 1. Clicking Delete on a series slot NEVER immediately deletes the series
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Delete Severance' })[0]!,
    );
    expect(onDelete).not.toHaveBeenCalled();

    const choiceDialog = screen.getByRole('dialog');
    // Option A: remove ONLY S01E02 from schedule
    fireEvent.click(
      within(choiceDialog).getByRole('button', {
        name: /remove only S01E02|remover apenas o episódio S01E02/i,
      }),
    );

    await waitFor(() => {
      expect(onSavePrefs).toHaveBeenCalledTimes(1);
    });
    expect(onDelete).not.toHaveBeenCalled();
    const savedPrefsArg = onSavePrefs.mock.calls[0][0] as SchedulePrefs;
    expect(savedPrefsArg.skippedEpisodes?.['series-1']).toContain('S01E02');

    // 2. Clicking Delete on a series slot and choosing "Delete entire series" requires explicit confirmation
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Delete Severance' })[0]!,
    );
    const choiceDialog2 = screen.getByRole('dialog');
    fireEvent.click(
      within(choiceDialog2).getByRole('button', {
        name: /delete entire series|excluir a série inteira/i,
      }),
    );
    // Still NOT deleted yet — confirmation step must be confirmed!
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', {
        name: /yes, delete entire series|sim, excluir série inteira/i,
      }),
    );
    expect(onDelete).toHaveBeenCalledWith(SAMPLE_ITEMS[1]);
  });

  it('opens routine modal with weekly routine + one-off mini-calendar and saves a single extra date override', async () => {
    const onSavePrefs = vi.fn().mockResolvedValue(undefined);
    const onEditItem = vi.fn();

    render(
      <I18nProvider>
        <ScheduleCalendar
          teamId="team-1"
          activeItems={SAMPLE_ITEMS}
          savedPrefs={DEFAULT_SCHEDULE_PREFS}
          onSavePrefs={onSavePrefs}
          onEditItem={onEditItem}
        />
      </I18nProvider>,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /edit routine|editar rotina/i }),
    );

    const dialog = screen.getByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: /next month|próximo mês/i,
      }),
    );

    const fridayBtn = within(dialog)
      .getAllByRole('button')
      .find(
        (btn) =>
          !btn.hasAttribute('disabled') &&
          /friday|sexta/i.test(btn.getAttribute('aria-label') ?? ''),
      );
    expect(fridayBtn).toBeTruthy();
    fireEvent.click(fridayBtn!);

    fireEvent.click(
      within(dialog).getByRole('button', {
        name: /save routine|salvar rotina/i,
      }),
    );

    await waitFor(() => {
      expect(onSavePrefs).toHaveBeenCalledTimes(1);
    });

    const savedArg = onSavePrefs.mock.calls[0][0] as SchedulePrefs;
    expect(savedArg.weeklyHours['5']).toBe(0);
    expect(Object.values(savedArg.dateOverrides ?? {})).toEqual([3]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
