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

  it('opens TitleDetailModal when clicking anywhere on a search result card, while Add button stays independent', async () => {
    globalThis.fetch = vi.fn(async (input) => {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (rawUrl.includes('/media/details/movie/tt0241527')) {
        return Response.json({
          item: {
            mediaType: 'movie',
            title: "Harry Potter and the Sorcerer's Stone",
            year: 2001,
            overview: 'A young wizard enters Hogwarts.',
            images: [
              {
                url: 'https://images.example.com/hp-scene-1.jpg',
                kind: 'backdrop',
              },
            ],
            externalIds: { imdbId: 'tt0241527' },
            source: 'cinemeta',
          },
        });
      }

      return Response.json({
        results: [
          {
            mediaType: 'movie',
            title: "Harry Potter and the Sorcerer's Stone",
            year: 2001,
            overview: 'An orphaned boy enrolls in a school of wizardry.',
            posterUrl: 'https://m.media-amazon.com/images/M/hp1.jpg',
            externalIds: { imdbId: 'tt0241527' },
            source: 'cinemeta',
          },
        ],
      });
    }) as typeof fetch;

    const onAdd = vi.fn().mockResolvedValue({});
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
          onAdd={onAdd}
        />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Harry' },
    });

    const overviewEl = await screen.findByText(
      /orphaned boy enrolls in a school of wizardry/i,
    );

    // Clicking the card body opens the detailed modal
    fireEvent.click(overviewEl);

    expect(
      await screen.findByRole('dialog', {
        name: /Harry Potter and the Sorcerer's Stone details/i,
      }),
    ).toBeTruthy();

    // Extra photo from details endpoint is rendered
    expect(
      await screen.findByRole('button', { name: /View photo 1 of 1/i }),
    ).toBeTruthy();

    // Close detail modal, then click Add button directly -> adds without reopening details
    fireEvent.click(
      screen.getByRole('button', { name: /Close title details/i }),
    );
    expect(
      screen.queryByRole('dialog', {
        name: /Harry Potter and the Sorcerer's Stone details/i,
      }),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.queryByRole('dialog', {
        name: /Harry Potter and the Sorcerer's Stone details/i,
      }),
    ).toBeNull();
  });

  it('allows removing a title directly from SearchAddModal after adding or when already queued', async () => {
    const onAdd = vi.fn().mockResolvedValue({ item: { id: 'item-hp1' } });
    const onRemove = vi.fn().mockResolvedValue({});

    globalThis.fetch = vi.fn(async () =>
      Response.json({
        results: [
          {
            mediaType: 'movie',
            title: "Harry Potter and the Sorcerer's Stone",
            year: 2001,
            overview: 'An orphaned boy enrolls in a school of wizardry.',
            posterUrl: 'https://m.media-amazon.com/images/M/hp1.jpg',
            externalIds: { imdbId: 'tt0241527' },
            source: 'cinemeta',
          },
        ],
      }),
    ) as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <SearchAddModal
          isOpen={true}
          teamId="team-1"
          country="BR"
          existingItems={[]}
          onClose={vi.fn()}
          onAdd={onAdd}
          onRemove={onRemove}
        />
      </QueryClientProvider>,
    );

    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'Harry' } });

    await waitFor(() => {
      expect(
        screen.getByText("Harry Potter and the Sorcerer's Stone"),
      ).toBeTruthy();
    });

    // Add title
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText('Added')).toBeTruthy();

    // Remove directly from SearchAddModal
    const removeBtn = await screen.findByRole('button', {
      name: /remove from queue/i,
    });
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(onRemove).toHaveBeenCalledWith('item-hp1');
    });
    expect(screen.queryByText('Added')).toBeNull();
    expect(screen.getByRole('button', { name: /^Add$/i })).toBeTruthy();
  });

  it('allows selecting a watch day and queue placement both before and after adding a title', async () => {
    globalThis.fetch = vi.fn(async () =>
      Response.json({
        results: [
          {
            mediaType: 'movie',
            title: "The Hitchhiker's Guide to the Galaxy",
            year: 2005,
            overview: 'Earth is demolished to make way for a hyperspace bypass.',
            externalIds: { imdbId: 'tt0371724' },
            source: 'cinemeta',
          },
        ],
      }),
    ) as typeof fetch;

    const onAdd = vi
      .fn()
      .mockResolvedValue({ item: { id: 'item-h2g2' }, queueVersion: 2 });
    const onUpdateItem = vi.fn().mockResolvedValue({});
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
          onAdd={onAdd}
          onUpdateItem={onUpdateItem}
        />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Hitchhiker' },
    });

    await screen.findByText("The Hitchhiker's Guide to the Galaxy");

    // Pre-add: open quick schedule bar, choose Today + Top of queue, then Add
    fireEvent.click(
      screen.getByRole('button', {
        name: /Schedule or set options before adding/i,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Today$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Top of queue$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "The Hitchhiker's Guide to the Galaxy",
          placeAtTop: true,
          scheduledDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
      );
    });

    // Post-add: quick schedule bar remains open and tapping Tomorrow updates immediately
    fireEvent.click(screen.getByRole('button', { name: /^Tomorrow$/i }));
    await waitFor(() => {
      expect(onUpdateItem).toHaveBeenCalledWith(
        'item-h2g2',
        expect.objectContaining({
          scheduledDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
      );
    });

    // Clicking "Pick day" triggers showPicker() on the date input and picking a custom date saves it
    const dateInput = screen.getByLabelText(/Pick day/i) as HTMLInputElement;
    const showPickerSpy = vi.fn();
    dateInput.showPicker = showPickerSpy;
    fireEvent.click(screen.getByRole('button', { name: /Pick day/i }));
    expect(showPickerSpy).toHaveBeenCalledTimes(1);

    fireEvent.change(dateInput, { target: { value: '2030-06-15' } });
    await waitFor(() => {
      expect(onUpdateItem).toHaveBeenCalledWith(
        'item-h2g2',
        expect.objectContaining({
          scheduledDate: '2030-06-15',
        }),
      );
    });
  });
});
