// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WatchItem } from '@watchbook/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpNextHero } from '../src/components/UpNextHero';

function makeSeriesItem(overrides: Partial<WatchItem> = {}): WatchItem {
  return {
    id: 'series-1',
    teamId: 'team-1',
    mediaType: 'series',
    title: 'Harry Potter',
    year: 2026,
    externalIds: { imdbId: 'tt13918446' },
    position: 0,
    status: 'watching',
    seriesProgress: { currentSeason: 1, currentEpisode: 2, watchedEpisodes: 2 },
    version: 1,
    addedByUserId: 'u1',
    updatedByUserId: 'u1',
    createdAt: '2026-12-28T09:00:00.000Z',
    updatedAt: '2026-12-28T09:00:00.000Z',
    completedAt: null,
    mediaInfo: {
      cacheKey: 'series:tt13918446:BR',
      lastCheckedDate: '2026-12-28',
      lastCheckedAt: '2026-12-28T09:00:00.000Z',
      nextEpisode: {
        season: 1,
        episode: 3,
        airDate: '2027-01-10',
        releaseStatus: 'upcoming',
      },
      watchProviders: [],
      providerSource: 'justwatch',
      episodeSource: 'tvmaze',
    },
    ...overrides,
  };
}

describe('UpNextHero bounded series controls & episode rotation', () => {
  afterEach(() => {
    cleanup();
  });

  it('disables +1 Ep when caught up, supports -1 Ep undo, and offers Watch Ep & Next rotation', () => {
    const onQuickUpdateProgress = vi.fn();
    const onWatchEpisodeAndRotate = vi.fn();

    render(
      <UpNextHero
        item={makeSeriesItem({
          seriesProgress: {
            currentSeason: 1,
            currentEpisode: 2,
            watchedEpisodes: 2,
          },
        })}
        hasNextInQueue={true}
        nextItemTitle="La La Land"
        isBusy={false}
        onComplete={vi.fn()}
        onEdit={vi.fn()}
        onQuickUpdateProgress={onQuickUpdateProgress}
        onWatchEpisodeAndRotate={onWatchEpisodeAndRotate}
        onOpenSearch={vi.fn()}
      />,
    );

    const plusBtn = screen.getByRole('button', { name: '+1 Ep' });
    expect((plusBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Caught up · Waiting for S01E03/)).toBeTruthy();

    // Undo (-1 Ep) steps back to S01E01
    fireEvent.click(screen.getByRole('button', { name: 'Revert 1 episode' }));
    expect(onQuickUpdateProgress).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'series-1' }),
      expect.objectContaining({
        seriesProgress: expect.objectContaining({
          currentSeason: 1,
          currentEpisode: 1,
        }),
      }),
    );

    // Rotate to Next (La La Land) button works when caught up
    fireEvent.click(
      screen.getByRole('button', { name: /Rotate to Next \(La La Land\)/i }),
    );
    expect(onWatchEpisodeAndRotate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'series-1' }),
      null,
    );
  });

  it('shows Reset button if progress exceeded max released episode (e.g. S01E90)', () => {
    const onQuickUpdateProgress = vi.fn();

    render(
      <UpNextHero
        item={makeSeriesItem({
          seriesProgress: {
            currentSeason: 1,
            currentEpisode: 90,
            watchedEpisodes: 90,
          },
        })}
        hasNextInQueue={false}
        isBusy={false}
        onComplete={vi.fn()}
        onEdit={vi.fn()}
        onQuickUpdateProgress={onQuickUpdateProgress}
        onOpenSearch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Reset to S01E02/i }));
    expect(onQuickUpdateProgress).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'series-1' }),
      expect.objectContaining({
        seriesProgress: expect.objectContaining({
          currentSeason: 1,
          currentEpisode: 2,
        }),
      }),
    );
  });
});
