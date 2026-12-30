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
  getLocalIsoDate,
  type SchedulePrefs,
  type WatchItem,
} from '@watchbook/shared';
import { addDays, format, parseISO } from 'date-fns';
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

describe('ScheduleCalendar unified agenda, non-skipping watch confirmation, safe delete & routine modal', () => {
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

  it('requires explicit confirmation before completing a movie or next episode, and opens details / reorder / edit directly', () => {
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

    // Complete movie Inception -> opens confirmation modal first (does NOT mutate immediately)
    fireEvent.click(
      screen.getByRole('button', {
        name: /mark movie completed \(Inception\)|concluir filme \(Inception\)/i,
      }),
    );
    expect(onComplete).not.toHaveBeenCalled();

    const movieDialog = screen.getByRole('dialog');
    fireEvent.click(
      within(movieDialog).getByRole('button', {
        name: /yes, i watched it|sim, já assisti/i,
      }),
    );
    expect(onComplete).toHaveBeenCalledWith(SAMPLE_ITEMS[0]);

    // Mark next expected episode S01E02 on Severance -> opens confirmation dialog first
    fireEvent.click(
      screen.getByRole('button', {
        name: /S01E02.*\(Severance\)/i,
      }),
    );
    expect(onQuickUpdateProgress).not.toHaveBeenCalled();

    const epDialog = screen.getByRole('dialog');
    fireEvent.click(
      within(epDialog).getByRole('button', {
        name: /yes, watched S01E02|sim, já assisti S01E02/i,
      }),
    );
    expect(onQuickUpdateProgress).toHaveBeenCalledWith(
      SAMPLE_ITEMS[1],
      expect.objectContaining({
        status: 'watching',
        seriesProgress: expect.objectContaining({
          currentSeason: 1,
          currentEpisode: 2,
          watchedEpisodes: 2,
        }),
      }),
    );

    // Edit directly from agenda
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Edit Inception' })[0]!,
    );
    expect(onEditItem).toHaveBeenCalledWith(SAMPLE_ITEMS[0]);
  });

  it('shows an amber skip warning when clicking a future episode slot, offering Mark Next Only or Confirm All with accurate watchedEpisodes', () => {
    const onSavePrefs = vi.fn().mockResolvedValue(undefined);
    const onQuickUpdateProgress = vi.fn();
    const onEditItem = vi.fn();

    render(
      <I18nProvider>
        <ScheduleCalendar
          teamId="team-1"
          activeItems={SAMPLE_ITEMS}
          savedPrefs={DEFAULT_SCHEDULE_PREFS}
          onSavePrefs={onSavePrefs}
          onQuickUpdateProgress={onQuickUpdateProgress}
          onEditItem={onEditItem}
        />
      </I18nProvider>,
    );

    // Click future episode S01E04 while Severance is at S01E01 (S01E02 and S01E03 pending)
    fireEvent.click(
      screen.getByRole('button', {
        name: /S01E04.*\(Severance\)/i,
      }),
    );
    expect(onQuickUpdateProgress).not.toHaveBeenCalled();

    const warnDialog = screen.getByRole('dialog');
    const alertBanner = within(warnDialog).getByRole('alert');
    expect(alertBanner.textContent).toContain('S01E02');
    expect(alertBanner.textContent).toContain('S01E03');
    expect(alertBanner.textContent).toContain('S01E04');

    // Option 1: safe shortcut "Mark next only (S01E02)"
    fireEvent.click(
      within(warnDialog).getByRole('button', {
        name: /mark next only \(S01E02\)|marcar apenas o próximo \(S01E02\)/i,
      }),
    );
    expect(onQuickUpdateProgress).toHaveBeenCalledTimes(1);
    expect(onQuickUpdateProgress).toHaveBeenLastCalledWith(
      SAMPLE_ITEMS[1],
      expect.objectContaining({
        status: 'watching',
        seriesProgress: expect.objectContaining({
          currentSeason: 1,
          currentEpisode: 2,
          watchedEpisodes: 2,
        }),
      }),
    );

    // Option 2: open S01E04 again and confirm all up to S01E04 (3 episodes: S01E02, S01E03, S01E04 -> watchedEpisodes = 1 + 3 = 4)
    fireEvent.click(
      screen.getByRole('button', {
        name: /S01E04.*\(Severance\)/i,
      }),
    );
    const warnDialog2 = screen.getByRole('dialog');
    fireEvent.click(
      within(warnDialog2).getByRole('button', {
        name: /yes, watched all up to S01E04|sim, já assisti todos até S01E04/i,
      }),
    );
    expect(onQuickUpdateProgress).toHaveBeenCalledTimes(2);
    expect(onQuickUpdateProgress).toHaveBeenLastCalledWith(
      SAMPLE_ITEMS[1],
      expect.objectContaining({
        status: 'watching',
        seriesProgress: expect.objectContaining({
          currentSeason: 1,
          currentEpisode: 4,
          watchedEpisodes: 4,
        }),
      }),
    );
  });

  it('shows non-skipping warning when deleting a series slot (watched vs skip day vs delete entire series with 2nd confirmation)', async () => {
    const onSavePrefs = vi.fn().mockResolvedValue(undefined);
    const onQuickUpdateProgress = vi.fn();
    const onEditItem = vi.fn();
    const onDelete = vi.fn();

    render(
      <I18nProvider>
        <ScheduleCalendar
          teamId="team-1"
          activeItems={SAMPLE_ITEMS}
          savedPrefs={DEFAULT_SCHEDULE_PREFS}
          onSavePrefs={onSavePrefs}
          onQuickUpdateProgress={onQuickUpdateProgress}
          onEditItem={onEditItem}
          onDelete={onDelete}
        />
      </I18nProvider>,
    );

    // 1. Clicking Delete on a series slot NEVER immediately deletes the series and shows non-skipping warning
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Delete Severance' })[0]!,
    );
    expect(onDelete).not.toHaveBeenCalled();

    const choiceDialog = screen.getByRole('dialog');
    expect(within(choiceDialog).getByRole('alert')).toBeTruthy();

    // Option A: "Yes, I watched S01E02" advances progress cleanly
    fireEvent.click(
      within(choiceDialog).getByRole('button', {
        name: /yes, i watched S01E02|sim, já assisti S01E02/i,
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
    expect(onDelete).not.toHaveBeenCalled();

    // Option B: "Not yet · skip this day on schedule" sets dateOverrides[isoDate] = 0 instead of skipping the episode
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Delete Severance' })[0]!,
    );
    const choiceDialog2 = screen.getByRole('dialog');
    fireEvent.click(
      within(choiceDialog2).getByRole('button', {
        name: /not yet.*skip this day|ainda não.*pular este dia/i,
      }),
    );

    await waitFor(() => {
      expect(onSavePrefs).toHaveBeenCalledTimes(1);
    });
    expect(onDelete).not.toHaveBeenCalled();
    const savedPrefsArg = onSavePrefs.mock.calls[0][0] as SchedulePrefs;
    expect(Object.values(savedPrefsArg.dateOverrides ?? {})).toContain(0);

    // Option C: "Delete entire series" requires explicit 2nd confirmation
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Delete Severance' })[0]!,
    );
    const choiceDialog3 = screen.getByRole('dialog');
    fireEvent.click(
      within(choiceDialog3).getByRole('button', {
        name: /delete entire series|excluir a série inteira/i,
      }),
    );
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

  it('treats an upcoming caught-up episode slot as a normal next-episode confirmation (not a skip warning)', () => {
    const onSavePrefs = vi.fn().mockResolvedValue(undefined);
    const onQuickUpdateProgress = vi.fn();
    const onEditItem = vi.fn();

    const todayIso = getLocalIsoDate(new Date());
    const tomorrowIso = format(addDays(parseISO(todayIso), 1), 'yyyy-MM-dd');
    const dailyPrefs: SchedulePrefs = {
      ...DEFAULT_SCHEDULE_PREFS,
      weeklyHours: {
        '0': 3,
        '1': 3,
        '2': 3,
        '3': 3,
        '4': 3,
        '5': 3,
        '6': 3,
      },
    };

    const caughtUpSeries: WatchItem[] = [
      {
        id: 'series-upcoming',
        teamId: 'team-1',
        title: 'The Pitt',
        mediaType: 'series',
        status: 'watching',
        position: 0,
        version: 1,
        year: 2025,
        externalIds: { imdbId: 'tt31938062' },
        addedByUserId: 'u1',
        updatedByUserId: 'u1',
        seriesProgress: {
          currentSeason: 1,
          currentEpisode: 2,
          watchedEpisodes: 2,
        },
        mediaInfo: {
          cacheKey: 'series:tt31938062:BR',
          lastCheckedDate: todayIso,
          lastCheckedAt: `${todayIso}T09:00:00.000Z`,
          nextEpisode: {
            season: 1,
            episode: 3,
            airDate: tomorrowIso,
            releaseStatus: 'upcoming',
          },
          watchProviders: [],
          providerSource: 'justwatch',
          episodeSource: 'tvmaze',
        },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    render(
      <I18nProvider>
        <ScheduleCalendar
          teamId="team-1"
          activeItems={caughtUpSeries}
          savedPrefs={dailyPrefs}
          onSavePrefs={onSavePrefs}
          onQuickUpdateProgress={onQuickUpdateProgress}
          onEditItem={onEditItem}
        />
      </I18nProvider>,
    );

    // Slot button must be labeled as normal "Mark S01E03 watched", NOT "Earlier episodes pending"
    const markBtn = screen.getByRole('button', {
      name: /mark S01E03 watched \(The Pitt\)|marcar S01E03 assistido \(The Pitt\)/i,
    });
    fireEvent.click(markBtn);

    const dialog = screen.getByRole('dialog');
    // Must NOT show skip_warning role="alert"
    expect(within(dialog).queryByRole('alert')).toBeNull();

    fireEvent.click(
      within(dialog).getByRole('button', {
        name: /yes, watched S01E03|sim, já assisti S01E03/i,
      }),
    );

    expect(onQuickUpdateProgress).toHaveBeenCalledWith(
      caughtUpSeries[0],
      expect.objectContaining({
        status: 'watching',
        seriesProgress: expect.objectContaining({
          currentSeason: 1,
          currentEpisode: 3,
          watchedEpisodes: 3,
        }),
      }),
    );
  });
});
