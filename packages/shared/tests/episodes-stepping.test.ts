import { describe, expect, it } from 'vitest';
import {
  analyzeEpisodeConfirmation,
  formatEpisodeCode,
  getRemainingUnwatchedEpisodes,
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

  it('formats episode codes with 2-digit zero padding', () => {
    expect(formatEpisodeCode(1, 2)).toBe('S01E02');
    expect(formatEpisodeCode(10, 12)).toBe('S10E12');
    expect(formatEpisodeCode(1, 0)).toBe('S01E00');
  });

  it('analyzes episode confirmation for next expected, already watched, and same-season skips', () => {
    const nextEp: NextEpisodeInfo = {
      season: 1,
      episode: 6,
      airDate: '2027-01-20',
      releaseStatus: 'upcoming',
      totalEpisodes: 10,
    };

    // Confirming exact next expected episode (S01E01 -> S01E02)
    const nextAnalysis = analyzeEpisodeConfirmation(
      { currentSeason: 1, currentEpisode: 1, watchedEpisodes: 1 },
      { season: 1, episode: 2 },
      nextEp,
    );
    expect(nextAnalysis.isAlreadyWatched).toBe(false);
    expect(nextAnalysis.isNextExpected).toBe(true);
    expect(nextAnalysis.nextExpected).toEqual({ season: 1, episode: 2 });
    expect(nextAnalysis.pendingBefore).toEqual([]);
    expect(nextAnalysis.hasUnknownSeasonGap).toBe(false);
    expect(nextAnalysis.totalEpisodesToMark).toBe(1);
    expect(nextAnalysis.nextProgress).toEqual({
      currentSeason: 1,
      currentEpisode: 2,
      watchedEpisodes: 2,
      totalEpisodes: 10,
    });
    expect(nextAnalysis.nextOnlyProgress).toEqual({
      currentSeason: 1,
      currentEpisode: 2,
      watchedEpisodes: 2,
      totalEpisodes: 10,
    });

    // Confirming an already-watched episode (current S01E03, target S01E02)
    const alreadyAnalysis = analyzeEpisodeConfirmation(
      { currentSeason: 1, currentEpisode: 3, watchedEpisodes: 3 },
      { season: 1, episode: 2 },
      nextEp,
    );
    expect(alreadyAnalysis.isAlreadyWatched).toBe(true);
    expect(alreadyAnalysis.isNextExpected).toBe(false);
    expect(alreadyAnalysis.pendingBefore).toEqual([]);
    expect(alreadyAnalysis.totalEpisodesToMark).toBe(0);
    expect(alreadyAnalysis.nextProgress.watchedEpisodes).toBe(3);

    // Skipping ahead within the same season (current S01E01, target S01E04)
    const skipAnalysis = analyzeEpisodeConfirmation(
      { currentSeason: 1, currentEpisode: 1, watchedEpisodes: 1 },
      { season: 1, episode: 4 },
      nextEp,
    );
    expect(skipAnalysis.isAlreadyWatched).toBe(false);
    expect(skipAnalysis.isNextExpected).toBe(false);
    expect(skipAnalysis.nextExpected).toEqual({ season: 1, episode: 2 });
    expect(skipAnalysis.pendingBefore).toEqual([
      { season: 1, episode: 2 },
      { season: 1, episode: 3 },
    ]);
    expect(skipAnalysis.hasUnknownSeasonGap).toBe(false);
    expect(skipAnalysis.totalEpisodesToMark).toBe(3);
    expect(skipAnalysis.nextProgress).toEqual({
      currentSeason: 1,
      currentEpisode: 4,
      watchedEpisodes: 4,
      totalEpisodes: 10,
    });
    expect(skipAnalysis.nextOnlyProgress).toEqual({
      currentSeason: 1,
      currentEpisode: 2,
      watchedEpisodes: 2,
      totalEpisodes: 10,
    });
  });

  it('analyzes cross-season skips accurately with and without season episodeCount metadata', () => {
    const knownSeasons: NextEpisodeInfo = {
      season: 2,
      episode: 5,
      releaseStatus: 'already_aired',
      latestReleased: { season: 2, episode: 5 },
      totalEpisodes: 12,
      seasons: [
        { season: 1, episodeCount: 7, releasedCount: 7 },
        { season: 2, episodeCount: 5, releasedCount: 5 },
      ],
    };

    const crossKnown = analyzeEpisodeConfirmation(
      { currentSeason: 1, currentEpisode: 6, watchedEpisodes: 6 },
      { season: 2, episode: 2 },
      knownSeasons,
    );
    expect(crossKnown.hasUnknownSeasonGap).toBe(false);
    expect(crossKnown.pendingBefore).toEqual([
      { season: 1, episode: 7 },
      { season: 2, episode: 1 },
    ]);
    expect(crossKnown.totalEpisodesToMark).toBe(3);
    expect(crossKnown.nextProgress).toEqual({
      currentSeason: 2,
      currentEpisode: 2,
      watchedEpisodes: 9,
      totalEpisodes: 12,
    });

    // Missing seasons metadata across season boundary -> detects unknown season gap cleanly
    const crossUnknown = analyzeEpisodeConfirmation(
      { currentSeason: 1, currentEpisode: 2, watchedEpisodes: 2 },
      { season: 2, episode: 1 },
      undefined,
    );
    expect(crossUnknown.hasUnknownSeasonGap).toBe(true);
    expect(crossUnknown.pendingBefore).toEqual([{ season: 1, episode: 3 }]);
    expect(crossUnknown.totalEpisodesToMark).toBeNull();
    expect(crossUnknown.nextExpected).toEqual({ season: 1, episode: 3 });
    expect(crossUnknown.nextProgress).toEqual({
      currentSeason: 2,
      currentEpisode: 1,
      watchedEpisodes: 4,
    });
    expect(crossUnknown.nextOnlyProgress).toEqual({
      currentSeason: 1,
      currentEpisode: 3,
      watchedEpisodes: 3,
    });
  });

  it('computes remaining unwatched episodes for caught-up, known bounds, unknown gap, and no metadata', () => {
    const knownNextEp: NextEpisodeInfo = {
      season: 2,
      episode: 5,
      releaseStatus: 'already_aired',
      latestReleased: { season: 2, episode: 5 },
      seasons: [
        { season: 1, episodeCount: 7, releasedCount: 7 },
        { season: 2, episodeCount: 5, releasedCount: 5 },
      ],
    };

    // Caught up
    expect(
      getRemainingUnwatchedEpisodes(
        { currentSeason: 2, currentEpisode: 5, watchedEpisodes: 12 },
        knownNextEp,
      ),
    ).toEqual({
      isCaughtUp: true,
      nextExpected: null,
      remainingCount: 0,
      sampleCodes: [],
    });

    // Known bounds with >6 remaining episodes (S01E05 -> S02E05 = 7 remaining: S01E06..S02E05)
    expect(
      getRemainingUnwatchedEpisodes(
        { currentSeason: 1, currentEpisode: 5, watchedEpisodes: 5 },
        knownNextEp,
      ),
    ).toEqual({
      isCaughtUp: false,
      nextExpected: { season: 1, episode: 6 },
      remainingCount: 7,
      sampleCodes: [
        'S01E06',
        'S01E07',
        'S02E01',
        'S02E02',
        'S02E03',
        'S02E04',
      ],
    });

    // Unknown season gap (maxReleased in S02, no seasons array)
    expect(
      getRemainingUnwatchedEpisodes(
        { currentSeason: 1, currentEpisode: 2, watchedEpisodes: 2 },
        {
          season: 2,
          episode: 4,
          releaseStatus: 'already_aired',
          latestReleased: { season: 2, episode: 4 },
        },
      ),
    ).toEqual({
      isCaughtUp: false,
      nextExpected: { season: 1, episode: 3 },
      remainingCount: null,
      sampleCodes: ['S01E03'],
    });

    // No episode release metadata at all
    expect(
      getRemainingUnwatchedEpisodes(
        { currentSeason: 1, currentEpisode: 1, watchedEpisodes: 1 },
        undefined,
      ),
    ).toEqual({
      isCaughtUp: false,
      nextExpected: { season: 1, episode: 2 },
      remainingCount: null,
      sampleCodes: ['S01E02'],
    });
  });
});
