// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaPoster } from '../src/components/MediaPoster';
import { SearchAddModal } from '../src/components/SearchAddModal';

describe('MediaPoster fallback and live SearchAddModal', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('replaces broken poster images with a clean monogram placeholder on error', () => {
    const { container } = render(
      <MediaPoster
        src="https://images.metahub.space/poster/small/tt22527652/img"
        title="Harry Potter and the Weekly Sessions"
        mediaType="series"
        year={2022}
        decorative={false}
      />,
    );

    const img = container.querySelector('img');
    expect(img).not.toBeNull();

    // Simulate 404 image error
    fireEvent.error(img!);

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('HP');
  });

  it('searches automatically while typing and re-queries immediately when switching All / Movies / Series', async () => {
    const requestedUrls: string[] = [];

    globalThis.fetch = vi.fn(async (input) => {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      requestedUrls.push(rawUrl);
      const urlObj = new URL(rawUrl, 'http://localhost');
      const type = urlObj.searchParams.get('type') ?? 'all';

      if (type === 'movie') {
        return Response.json({
          results: [
            {
              mediaType: 'movie',
              title: "Harry Potter and the Sorcerer's Stone",
              year: 2001,
              posterUrl: 'https://m.media-amazon.com/images/M/hp1.jpg',
              externalIds: { imdbId: 'tt0241527' },
              source: 'cinemeta',
            },
          ],
        });
      }

      if (type === 'series') {
        return Response.json({
          results: [
            {
              mediaType: 'series',
              title: 'Harry Potter',
              year: 2026,
              externalIds: { imdbId: 'tt13918446' },
              source: 'cinemeta',
            },
          ],
        });
      }

      return Response.json({
        results: [
          {
            mediaType: 'series',
            title: 'Harry Potter',
            year: 2026,
            externalIds: { imdbId: 'tt13918446' },
            source: 'cinemeta',
          },
          {
            mediaType: 'movie',
            title: "Harry Potter and the Sorcerer's Stone",
            year: 2001,
            posterUrl: 'https://m.media-amazon.com/images/M/hp1.jpg',
            externalIds: { imdbId: 'tt0241527' },
            source: 'cinemeta',
          },
        ],
      });
    }) as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <SearchAddModal
          isOpen={true}
          teamId="team-1"
          country="BR"
          onClose={vi.fn()}
          onAdd={vi.fn().mockResolvedValue({})}
        />
      </QueryClientProvider>,
    );

    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'Harry' } });

    // Live search triggers automatically after debounce (no Search button click!)
    await waitFor(() => {
      expect(
        screen.getByText("Harry Potter and the Sorcerer's Stone"),
      ).toBeTruthy();
    });
    expect(requestedUrls.some((u) => u.includes('q=Harry&type=all'))).toBe(
      true,
    );

    // Switching to Movies immediately re-queries with type=movie
    fireEvent.click(screen.getByRole('tab', { name: 'Movies' }));
    await waitFor(() => {
      expect(requestedUrls.some((u) => u.includes('q=Harry&type=movie'))).toBe(
        true,
      );
    });
    expect(screen.queryByText('(2026)')).toBeNull();

    // Switching to Series immediately re-queries with type=series
    fireEvent.click(screen.getByRole('tab', { name: 'Series' }));
    await waitFor(() => {
      expect(requestedUrls.some((u) => u.includes('q=Harry&type=series'))).toBe(
        true,
      );
    });
    await waitFor(() => {
      expect(screen.getByText('(2026)')).toBeTruthy();
    });
  });
});
