import { describe, expect, it } from 'vitest';
import {
  getSeriesEpisodeBounds,
  isSeriesCaughtUp,
  stepSeriesEpisode,
  stepSeriesSeason,
  type NextEpisodeInfo,
} from '../src/index.js';

describe('Series episode bounds and safe stepping', () => {
  it('blocks advancing past the latest released episode when next episode is upcoming', () => {
    const nextEp: NextEpisodeInfo = {
      season: 1,
      episode: 3,
      airDate: '2027-01-10',
      releaseStatus: 'upcoming',
    };

    const bounds = getSeriesEpisodeBounds(nextEp);
    expect(bounds.maxReleased).toEqual({ season: 1, episode: 2 });

    // S01E01 -> +1 Ep -> S01E02 (allowed)
    const step1 = stepSeriesEpisode(
      { currentSeason: 1, currentEpisode: 1, watchedEpisodes: 1 },
      1,
      nextEp,
    );
    expect(step1.blocked).toBe(false);
    expect(step1.progress).toMatchObject({
      currentSeason: 1,
      currentEpisode: 2,
      watchedEpisodes: 2,
    });
    expect(isSeriesCaughtUp(step1.progress, nextEp)).toBe(true);

    // S01E02 -> +1 Ep -> blocked! Cannot become S01E03 or S01E90
    const step2 = stepSeriesEpisode(step1.progress, 1, nextEp);
    expect(step2.blocked).toBe(true);
    expect(step2.reason).toBe('caught_up');
    expect(step2.progress.currentEpisode).toBe(2);

    // -1 Ep -> cleanly reverts back to S01E01
    const undo = stepSeriesEpisode(step1.progress, -1, nextEp);
    expect(undo.blocked).toBe(false);
    expect(undo.progress).toMatchObject({
      currentSeason: 1,
      currentEpisode: 1,
      watchedEpisodes: 1,
    });
  });

  it('blocks advancing when S01E01 has not aired yet', () => {
    const nextEp: NextEpisodeInfo = {
      season: 1,
      episode: 1,
      airDate: '2027-03-01',
      releaseStatus: 'upcoming',
    };

    const step = stepSeriesEpisode(undefined, 1, nextEp);
    expect(step.blocked).toBe(true);
    expect(step.reason).toBe('not_aired_yet');
    expect(step.progress).toMatchObject({
      currentSeason: 1,
      currentEpisode: 0,
    });
  });

  it('rolls over seasons forward and backward using real season episode counts', () => {
    const nextEp: NextEpisodeInfo = {
      season: 2,
      episode: 13,
      releaseStatus: 'ended',
      latestReleased: { season: 2, episode: 13 },
      totalSeasons: 2,
      totalEpisodes: 20,
      releasedEpisodes: 20,
      seasons: [
        { season: 1, episodeCount: 7, releasedCount: 7 },
        { season: 2, episodeCount: 13, releasedCount: 13 },
      ],
    };

    // S01E07 -> +1 Ep -> S02E01 (not S01E08!)
    const forward = stepSeriesEpisode(
      { currentSeason: 1, currentEpisode: 7, watchedEpisodes: 7 },
      1,
      nextEp,
    );
    expect(forward.blocked).toBe(false);
    expect(forward.progress).toMatchObject({
      currentSeason: 2,
      currentEpisode: 1,
    });

    // S02E01 -> -1 Ep -> S01E07
    const back = stepSeriesEpisode(forward.progress, -1, nextEp);
    expect(back.blocked).toBe(false);
    expect(back.progress).toMatchObject({
      currentSeason: 1,
      currentEpisode: 7,
    });

    // Next Season from S02 is blocked (no S03 released)
    const nextSeason = stepSeriesSeason(forward.progress, nextEp);
    expect(nextSeason.blocked).toBe(true);
    expect(nextSeason.reason).toBe('caught_up');
  });
});
