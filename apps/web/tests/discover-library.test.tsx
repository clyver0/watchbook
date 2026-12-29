// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DiscoverLibrary } from '../src/components/DiscoverLibrary';
import { api } from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      discoverMedia: vi.fn(),
      getMediaDetails: vi.fn(),
    },
  };
});

describe('DiscoverLibrary full catalog browsing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.discoverMedia).mockResolvedValue({
      items: [
        {
          mediaType: 'movie',
          title: 'Whiplash',
          year: 2014,
          imdbRating: 8.5,
          runtimeMinutes: 106,
          genres: ['Drama', 'Music'],
          overview: 'A promising young drummer enrolls at a cut-throat conservatory.',
          trailerYoutubeId: '7d_jQycdQGo',
          trailerUrl: 'https://www.youtube.com/watch?v=7d_jQycdQGo',
          director: ['Damien Chazelle'],
          cast: ['Miles Teller', 'J.K. Simmons'],
          country: 'United States',
          externalIds: { imdbId: 'tt2582802' },
          source: 'cinemeta',
        },
        {
          mediaType: 'series',
          title: 'Severance',
          year: 2022,
          imdbRating: 8.7,
          runtimeMinutes: 50,
          genres: ['Drama', 'Mystery', 'Sci-Fi'],
          overview: 'Employees undergo a procedure separating work and personal memories.',
          trailerUrl: 'https://www.youtube.com/watch?v=xEQP4VVuyrY',
          trailerYoutubeId: 'xEQP4VVuyrY',
          externalIds: { imdbId: 'tt11280740' },
          source: 'cinemeta',
        },
      ],
      page: 1,
      hasMore: true,
      availableGenres: ['Action', 'Drama', 'Mystery', 'Sci-Fi', 'Thriller'],
      totalCandidates: 2,
    });
  });

  function renderDiscover(onAdd = vi.fn().mockResolvedValue({})) {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return {
      onAdd,
      ...render(
        <QueryClientProvider client={qc}>
          <DiscoverLibrary
            teamId="team-1"
            country="BR"
            existingItems={[]}
            onAdd={onAdd}
          />
        </QueryClientProvider>,
      ),
    };
  }

  it('displays titles with synopses, trailer links, supports niche filtering, and adds to queue', async () => {
    const { onAdd } = renderDiscover();

    expect(
      await screen.findByRole('heading', { name: 'Whiplash' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Severance' }),
    ).toBeTruthy();
    expect(
      screen.getByText(/promising young drummer/i),
    ).toBeTruthy();

    const trailerLinks = screen.getAllByRole('link', { name: /trailer/i });
    expect(trailerLinks[0]?.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=7d_jQycdQGo',
    );

    // Toggle Sci-Fi genre filter & min rating -> triggers discoverMedia with filters
    fireEvent.click(screen.getByRole('button', { name: 'Sci-Fi' }));
    fireEvent.click(screen.getByRole('button', { name: '8.0+' }));

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          genres: ['Sci-Fi'],
          minRating: 8,
        }),
        expect.anything(),
      );
    });

    // Add first title to queue
    const queueButtons = await screen.findAllByRole('button', {
      name: /^queue$/i,
    });
    fireEvent.click(queueButtons[0]!);

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          teamId: 'team-1',
          title: 'Whiplash',
          mediaType: 'movie',
        }),
      );
    });
    expect(await screen.findByText('In Queue')).toBeTruthy();
  });
});
