// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from '@testing-library/react';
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
      parseAiFilters: vi.fn(),
      searchPeople: vi.fn(),
    },
  };
});

describe('DiscoverLibrary full catalog browsing', () => {
  afterEach(() => {
    cleanup();
  });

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
          awards: 'Won 3 Oscars. 98 wins & 145 nominations total',
          awardsSummary: {
            oscarWins: 3,
            oscarNominations: 5,
            emmyWins: 0,
            emmyNominations: 0,
            goldenGlobeWins: 1,
            goldenGlobeNominations: 1,
            baftaWins: 3,
            baftaNominations: 5,
            totalWins: 98,
            totalNominations: 145,
            highlight: '3 Oscars',
          },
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
      availableGenres: ['Action', 'Drama', 'Horror', 'Mystery', 'Sci-Fi', 'Thriller'],
      totalCandidates: 2,
      people: [
        {
          id: 'nm3227090',
          name: 'Damien Chazelle',
          knownFor: 'Whiplash, La La Land',
          source: 'imdb',
        },
      ],
    });
    vi.mocked(api.searchPeople).mockImplementation(async (q: string) => {
      const lower = q.toLowerCase();
      if (lower.includes('robert')) {
        return {
          query: q,
          people: [
            {
              id: 'nm1500155',
              name: 'Robert Pattinson',
              knownFor: 'Actor, The Batman (2022)',
              imageUrl: 'https://m.media-amazon.com/images/pattinson.jpg',
              source: 'imdb',
            },
            {
              id: 'nm0001598',
              name: 'Robert Patrick',
              knownFor: 'Actor, Terminator 2 (1991)',
              source: 'imdb',
            },
          ],
        };
      }
      if (lower.includes('nolan') || lower.includes('christopher')) {
        return {
          query: q,
          people: [
            {
              id: 'nm0634240',
              name: 'Christopher Nolan',
              knownFor: 'Director, Oppenheimer (2023)',
              imageUrl: 'https://m.media-amazon.com/images/nolan.jpg',
              source: 'imdb',
            },
          ],
        };
      }
      return { query: q, people: [] };
    });

    vi.mocked(api.parseAiFilters).mockResolvedValue({
      source: 'llm',
      provider: 'gemini',
      filters: {
        mediaType: 'movie',
        genres: ['Sci-Fi'],
        excludeGenres: ['Horror'],
        person: 'Christopher Nolan',
        personRole: 'director',
        award: 'oscar_winner',
        yearFrom: 2010,
        yearTo: 2019,
        residualQuery: '',
      },
      chips: [],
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

  it('starts collapsed, displays award badges & trailers, supports tabbed niche filters, and adds to queue', async () => {
    const { onAdd } = renderDiscover();

    expect(
      await screen.findByRole('heading', { name: 'Whiplash' }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Severance' })).toBeTruthy();
    expect(screen.getByText(/promising young drummer/i)).toBeTruthy();
    expect(screen.getByText(/3 Oscars/i)).toBeTruthy();

    // Filter drawer starts collapsed
    const filtersToggle = screen.getByRole('button', { name: /filters/i });
    expect(filtersToggle.getAttribute('aria-expanded')).toBe('false');

    const trailerLinks = screen.getAllByRole('link', { name: /trailer/i });
    expect(trailerLinks[0]?.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=7d_jQycdQGo',
    );

    // Open filter drawer -> toggle Sci-Fi include & Horror exclude
    fireEvent.click(filtersToggle);
    expect(filtersToggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Sci-Fi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Exclude' }));
    fireEvent.click(screen.getByRole('button', { name: 'Horror' }));

    // Switch to More tab -> select 8.0+ rating
    fireEvent.click(screen.getByRole('tab', { name: /more/i }));
    fireEvent.click(screen.getByRole('button', { name: '8.0+' }));

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          genres: ['Sci-Fi'],
          excludeGenres: ['Horror'],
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

  it('applies hybrid AI smart filter from search bar and person suggestion chip', async () => {
    renderDiscover();
    await screen.findByRole('heading', { name: 'Whiplash' });

    // Click person suggestion chip
    fireEvent.click(screen.getByRole('button', { name: /Damien Chazelle/i }));

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          people: ['Damien Chazelle'],
        }),
        expect.anything(),
      );
    });

    // Type natural language query & click Smart AI filter button
    const searchbox = screen.getByRole('searchbox', { name: /search library/i });
    fireEvent.change(searchbox, {
      target: { value: 'Nolan oscar 2010s sci-fi no horror' },
    });
    const smartBtn = screen.getByRole('button', { name: /smart ai filter/i });
    fireEvent.click(smartBtn);

    await waitFor(() => {
      expect(api.parseAiFilters).toHaveBeenCalledWith(
        expect.objectContaining({
          query: 'Nolan oscar 2010s sci-fi no horror',
        }),
      );
    });

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'movie',
          genres: ['Sci-Fi'],
          excludeGenres: ['Horror'],
          people: ['Christopher Nolan'],
          personRole: 'director',
          award: 'oscar_winner',
          yearFrom: 2010,
          yearTo: 2019,
        }),
        expect.anything(),
      );
    });
  });

  it('supports People profile autocomplete with photos, multi-person tags, and Awards tab', async () => {
    renderDiscover();
    await screen.findByRole('heading', { name: 'Whiplash' });

    // Open filter drawer
    fireEvent.click(screen.getByRole('button', { name: /filters/i }));

    // People tab: type "Robert P", pick Robert Pattinson profile with photo, then add Christopher Nolan
    fireEvent.click(screen.getByRole('tab', { name: /people/i }));
    const personInput = screen.getByLabelText(/filter by director, cast, or writer/i);
    fireEvent.change(personInput, { target: { value: 'Robert P' } });

    const pattinsonCard = await screen.findByRole('button', {
      name: /Robert Pattinson/i,
    });
    expect(pattinsonCard.querySelector('img')?.getAttribute('src')).toBe(
      'https://m.media-amazon.com/images/pattinson.jpg',
    );
    fireEvent.click(pattinsonCard);

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          people: ['Robert Pattinson'],
        }),
        expect.anything(),
      );
    });

    // Add a second person at the same time
    fireEvent.change(personInput, { target: { value: 'Christopher N' } });
    const nolanCard = await screen.findByRole('button', {
      name: /Christopher Nolan/i,
    });
    fireEvent.click(nolanCard);

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          people: ['Robert Pattinson', 'Christopher Nolan'],
        }),
        expect.anything(),
      );
    });

    // Awards tab: select Oscar Winner, then switch to Golden Globe
    fireEvent.click(screen.getByRole('tab', { name: /awards/i }));
    fireEvent.click(screen.getByRole('button', { name: /oscar winner/i }));

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          award: 'oscar_winner',
        }),
        expect.anything(),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /golden globe/i }));

    await waitFor(() => {
      expect(api.discoverMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          award: 'golden_globe',
        }),
        expect.anything(),
      );
    });
  });

  it('opens TitleDetailModal with photo gallery when clicking anywhere on a card, but not when clicking Queue', async () => {
    vi.mocked(api.getMediaDetails).mockResolvedValue({
      item: {
        mediaType: 'movie',
        title: 'Whiplash',
        year: 2014,
        backgroundUrl: 'https://images.example.com/whiplash-hero.jpg',
        images: [
          {
            url: 'https://images.example.com/whiplash-1.jpg',
            thumbUrl: 'https://images.example.com/whiplash-1-thumb.jpg',
            kind: 'backdrop',
          },
          {
            url: 'https://images.example.com/whiplash-2.jpg',
            kind: 'backdrop',
            caption: 'Drum solo',
          },
        ],
        externalIds: { imdbId: 'tt2582802' },
        source: 'cinemeta',
      },
    });

    const { onAdd } = renderDiscover();
    await screen.findByRole('heading', { name: 'Whiplash' });

    // Clicking Queue button adds item without opening TitleDetailModal
    const queueButtons = screen.getAllByRole('button', { name: /^queue$/i });
    fireEvent.click(queueButtons[0]!);
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('dialog', { name: /Whiplash details/i })).toBeNull();

    // Clicking on the synopsis text inside the card opens TitleDetailModal
    fireEvent.click(screen.getByText(/promising young drummer/i));

    expect(
      await screen.findByRole('dialog', { name: /Whiplash details/i }),
    ).toBeTruthy();

    // Photos gallery renders and opens lightbox on click
    const firstPhotoBtn = await screen.findByRole('button', {
      name: /View photo 1 of 2/i,
    });
    fireEvent.click(firstPhotoBtn);
    expect(screen.getByText('1 / 2')).toBeTruthy();

    // Next photo arrow advances counter
    fireEvent.click(screen.getByRole('button', { name: /Next photo/i }));
    expect(screen.getByText('2 / 2')).toBeTruthy();
    expect(screen.getAllByText('Drum solo').length).toBeGreaterThan(0);

    // Closing lightbox keeps detail modal open
    fireEvent.click(screen.getByRole('button', { name: /Close photo viewer/i }));
    expect(screen.queryByText('2 / 2')).toBeNull();
    expect(screen.getByRole('dialog', { name: /Whiplash details/i })).toBeTruthy();
  });

  it('allows removing a title directly from the library card and detail modal after adding', async () => {
    const onAdd = vi.fn().mockResolvedValue({ item: { id: 'item-whiplash' } });
    const onRemove = vi.fn().mockResolvedValue({});
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <DiscoverLibrary
          teamId="team-1"
          country="BR"
          existingItems={[]}
          onAdd={onAdd}
          onRemove={onRemove}
        />
      </QueryClientProvider>,
    );

    await screen.findByRole('heading', { name: 'Whiplash' });

    // Add from card
    const queueButtons = screen.getAllByRole('button', { name: /^queue$/i });
    fireEvent.click(queueButtons[0]!);

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('In Queue')).toBeTruthy();

    // Remove button appears right on the card and works without opening detail modal
    const cardRemoveBtn = await screen.findByRole('button', {
      name: /remove from queue/i,
    });
    fireEvent.click(cardRemoveBtn);

    await waitFor(() => {
      expect(onRemove).toHaveBeenCalledWith('item-whiplash');
    });
    expect(screen.queryByRole('dialog', { name: /Whiplash details/i })).toBeNull();
    expect(screen.queryByText('In Queue')).toBeNull();

    // Re-add, open detail modal, and remove from inside detail modal
    const queueButtonsAfter = screen.getAllByRole('button', { name: /^queue$/i });
    fireEvent.click(queueButtonsAfter[0]!);
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(2);
    });

    fireEvent.click(screen.getByText(/promising young drummer/i));
    const dialog = await screen.findByRole('dialog', {
      name: /Whiplash details/i,
    });
    const modalRemoveBtn = Array.from(dialog.querySelectorAll('button')).find(
      (btn) => /remove from queue/i.test(btn.textContent ?? ''),
    );
    expect(modalRemoveBtn).toBeTruthy();
    fireEvent.click(modalRemoveBtn!);

    await waitFor(() => {
      expect(onRemove).toHaveBeenCalledTimes(2);
    });
  });

  it('allows scheduling a day and queue options before adding from library card and TitleDetailModal', async () => {
    vi.mocked(api.getMediaDetails).mockResolvedValue({
      item: {
        mediaType: 'series',
        title: 'Severance',
        year: 2022,
        externalIds: { imdbId: 'tt11280740' },
        source: 'cinemeta',
      },
    });
    const onAdd = vi
      .fn()
      .mockResolvedValue({ item: { id: 'item-whiplash' }, queueVersion: 2 });
    const onUpdateItem = vi.fn().mockResolvedValue({});
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <DiscoverLibrary
          teamId="team-1"
          country="BR"
          existingItems={[]}
          onAdd={onAdd}
          onUpdateItem={onUpdateItem}
        />
      </QueryClientProvider>,
    );

    await screen.findByRole('heading', { name: 'Whiplash' });

    // 1. Pre-add from card using calendar toggle
    const configButtons = screen.getAllByRole('button', {
      name: /Schedule or set options before adding/i,
    });
    fireEvent.click(configButtons[0]!);
    fireEvent.click(screen.getByRole('button', { name: /^Today$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Top of queue$/i }));

    const queueButtons = screen.getAllByRole('button', { name: /^queue$/i });
    fireEvent.click(queueButtons[0]!);

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Whiplash',
          placeAtTop: true,
          scheduledDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
      );
    });

    // 2. Open TitleDetailModal on the second item and add with custom date + Top of queue
    fireEvent.click(screen.getByRole('heading', { name: 'Severance' }));
    const dialog = await screen.findByRole('dialog', {
      name: /Severance details/i,
    });

    const modalDateInput = dialog.querySelector(
      'input[type="date"]',
    ) as HTMLInputElement;
    expect(modalDateInput).toBeTruthy();
    fireEvent.change(modalDateInput, { target: { value: '2030-07-20' } });

    const modalTopBtn = Array.from(dialog.querySelectorAll('button')).find(
      (btn) => /Top of queue/i.test(btn.textContent ?? ''),
    );
    expect(modalTopBtn).toBeTruthy();
    fireEvent.click(modalTopBtn!);

    const modalAddBtn = Array.from(dialog.querySelectorAll('button')).find(
      (btn) => /Add to Watch Queue/i.test(btn.textContent ?? ''),
    );
    expect(modalAddBtn).toBeTruthy();
    fireEvent.click(modalAddBtn!);

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Severance',
          placeAtTop: true,
          scheduledDate: '2030-07-20',
        }),
      );
    });
  });
});
