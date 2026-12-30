import type {
  AcceptInviteRequest,
  AcceptInviteResponse,
  AddWatchItemRequest,
  AddWatchItemResponse,
  AiParseFiltersRequest,
  AiParseFiltersResponse,
  AuthMeResponse,
  AuthResponse,
  CreateInviteRequest,
  CreateInviteResponse,
  CreateTeamRequest,
  DeleteTeamResponse,
  DeleteWatchItemResponse,
  LoginRequest,
  MediaAwardFilter,
  MediaDiscoverResponse,
  MediaDiscoverSort,
  MediaPersonRole,
  MediaSearchResponse,
  MediaSearchResult,
  MediaSearchType,
  MediaType,
  PersonSuggestion,
  RefreshDailyRequest,
  RefreshDailyResponse,
  RegisterRequest,
  ReorderWatchlistRequest,
  ReorderWatchlistResponse,
  SetActiveTeamResponse,
  SyncTicketResponse,
  TeamResponse,
  TeamsListResponse,
  UpdateSchedulePrefsRequest,
  UpdateTeamRequest,
  UpdateWatchItemRequest,
  UpdateWatchItemResponse,
  VersionConflictResponse,
  WatchlistResponse,
} from '@watchbook/shared';
import { getStoredToken, resolveApiBaseUrl } from './storage';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly payload?: unknown;

  constructor(
    message: string,
    status: number,
    code?: string,
    payload?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export function isVersionConflictError(
  err: unknown,
): err is ApiError & { payload: VersionConflictResponse } {
  if (!(err instanceof ApiError)) return false;
  if (err.status !== 409) return false;
  const p = err.payload as Partial<VersionConflictResponse> | undefined;
  return p?.code === 'VERSION_CONFLICT' && typeof p.queueVersion === 'number';
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  teamId?: string;
  auth?: boolean;
  signal?: AbortSignal;
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const baseUrl = await resolveApiBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.teamId) {
    headers['X-Team-Id'] = options.teamId;
  }
  if (options.auth !== false) {
    const token = await getStoredToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const text = await response.text();
  let parsed: Record<string, unknown> | undefined;
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = undefined;
    }
  }

  if (!response.ok) {
    const message =
      (typeof parsed?.message === 'string' && parsed.message) ||
      (typeof parsed?.error === 'string' && parsed.error) ||
      `Request failed with status ${response.status}`;
    const code = typeof parsed?.code === 'string' ? parsed.code : undefined;
    throw new ApiError(message, response.status, code, parsed);
  }

  return (parsed ?? {}) as T;
}

export interface DiscoverMediaQuery {
  q?: string;
  type?: MediaSearchType;
  genres?: string[];
  excludeGenres?: string[];
  person?: string;
  people?: string[];
  personRole?: MediaPersonRole;
  award?: MediaAwardFilter;
  yearFrom?: number;
  yearTo?: number;
  minRating?: number;
  minRuntime?: number;
  maxRuntime?: number;
  country?: string;
  sort?: MediaDiscoverSort;
  page?: number;
  pageSize?: number;
}

export const api = {
  // Auth
  register(payload: RegisterRequest): Promise<AuthResponse> {
    return request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },

  login(payload: LoginRequest): Promise<AuthResponse> {
    return request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },

  getMe(): Promise<AuthMeResponse> {
    return request<AuthMeResponse>('/auth/me');
  },

  // Teams & Invites
  getTeams(): Promise<TeamsListResponse> {
    return request<TeamsListResponse>('/teams');
  },

  getCurrentTeam(teamId?: string): Promise<TeamResponse> {
    const qs = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
    return request<TeamResponse>(`/teams/current${qs}`, { teamId });
  },

  createTeam(payload: CreateTeamRequest): Promise<TeamResponse> {
    return request<TeamResponse>('/teams', {
      method: 'POST',
      body: payload,
    });
  },

  setActiveTeam(teamId: string): Promise<SetActiveTeamResponse> {
    return request<SetActiveTeamResponse>('/teams/active', {
      method: 'PATCH',
      body: { teamId },
    });
  },

  updateTeam(
    teamId: string,
    payload: UpdateTeamRequest,
  ): Promise<TeamResponse> {
    return request<TeamResponse>(`/teams/${encodeURIComponent(teamId)}`, {
      method: 'PATCH',
      body: payload,
      teamId,
    });
  },

  deleteTeam(teamId: string): Promise<DeleteTeamResponse> {
    return request<DeleteTeamResponse>(`/teams/${encodeURIComponent(teamId)}`, {
      method: 'DELETE',
      teamId,
    });
  },

  createInvite(payload: CreateInviteRequest): Promise<CreateInviteResponse> {
    return request<CreateInviteResponse>('/teams/invites', {
      method: 'POST',
      body: payload,
      teamId: payload.teamId,
    });
  },

  acceptInvite(payload: AcceptInviteRequest): Promise<AcceptInviteResponse> {
    return request<AcceptInviteResponse>('/teams/invites/accept', {
      method: 'POST',
      body: payload,
    });
  },

  updateSchedulePrefs(
    payload: UpdateSchedulePrefsRequest,
  ): Promise<TeamResponse> {
    return request<TeamResponse>('/teams/schedule', {
      method: 'PATCH',
      body: payload,
      teamId: payload.teamId,
    });
  },

  // Watchlist
  getWatchlist(params: {
    teamId: string;
    country?: string;
    ifVersionAfter?: number;
  }): Promise<WatchlistResponse> {
    const search = new URLSearchParams({ teamId: params.teamId });
    if (params.country) search.set('country', params.country);
    if (params.ifVersionAfter !== undefined) {
      search.set('ifVersionAfter', String(params.ifVersionAfter));
    }
    return request<WatchlistResponse>(`/watchlist?${search.toString()}`, {
      teamId: params.teamId,
    });
  },

  addWatchItem(payload: AddWatchItemRequest): Promise<AddWatchItemResponse> {
    const qs = payload.country
      ? `?country=${encodeURIComponent(payload.country)}`
      : '';
    return request<AddWatchItemResponse>(`/watchlist${qs}`, {
      method: 'POST',
      body: payload,
      teamId: payload.teamId,
    });
  },

  updateWatchItem(
    itemId: string,
    payload: UpdateWatchItemRequest,
    teamId?: string,
    country?: string,
  ): Promise<UpdateWatchItemResponse> {
    const qs = country ? `?country=${encodeURIComponent(country)}` : '';
    return request<UpdateWatchItemResponse>(
      `/watchlist/${encodeURIComponent(itemId)}${qs}`,
      {
        method: 'PATCH',
        body: payload,
        teamId,
      },
    );
  },

  reorderWatchlist(
    payload: ReorderWatchlistRequest,
    country?: string,
  ): Promise<ReorderWatchlistResponse> {
    const qs = country ? `?country=${encodeURIComponent(country)}` : '';
    return request<ReorderWatchlistResponse>(`/watchlist/reorder${qs}`, {
      method: 'PATCH',
      body: payload,
      teamId: payload.teamId,
    });
  },

  deleteWatchItem(
    itemId: string,
    teamId?: string,
    country?: string,
  ): Promise<DeleteWatchItemResponse> {
    const qs = country ? `?country=${encodeURIComponent(country)}` : '';
    return request<DeleteWatchItemResponse>(
      `/watchlist/${encodeURIComponent(itemId)}${qs}`,
      {
        method: 'DELETE',
        teamId,
      },
    );
  },

  // Media Search, Discover Library & Daily Refresh
  searchMedia(
    q: string,
    type: MediaSearchType = 'all',
    signal?: AbortSignal,
  ): Promise<MediaSearchResponse> {
    const search = new URLSearchParams({ q, type });
    return request<MediaSearchResponse>(`/media/search?${search.toString()}`, {
      signal,
    });
  },

  searchPeople(
    q: string,
    limit = 8,
    signal?: AbortSignal,
  ): Promise<{ query: string; people: PersonSuggestion[] }> {
    const search = new URLSearchParams({ q, limit: String(limit) });
    return request<{ query: string; people: PersonSuggestion[] }>(
      `/media/people?${search.toString()}`,
      { signal },
    );
  },

  discoverMedia(
    params: DiscoverMediaQuery,
    signal?: AbortSignal,
  ): Promise<MediaDiscoverResponse> {
    const search = new URLSearchParams();
    if (params.q?.trim()) search.set('q', params.q.trim());
    if (params.type) search.set('type', params.type);
    if (params.genres && params.genres.length > 0) {
      search.set('genres', params.genres.join(','));
    }
    if (params.excludeGenres && params.excludeGenres.length > 0) {
      search.set('excludeGenres', params.excludeGenres.join(','));
    }
    if (params.people && params.people.length > 0) {
      search.set('people', params.people.join(','));
    } else if (params.person?.trim()) {
      search.set('person', params.person.trim());
    }
    if (params.personRole && params.personRole !== 'any') {
      search.set('personRole', params.personRole);
    }
    if (params.award) {
      search.set('award', params.award);
    }
    if (params.yearFrom !== undefined) {
      search.set('yearFrom', String(params.yearFrom));
    }
    if (params.yearTo !== undefined) {
      search.set('yearTo', String(params.yearTo));
    }
    if (params.minRating !== undefined && params.minRating > 0) {
      search.set('minRating', String(params.minRating));
    }
    if (params.minRuntime !== undefined && params.minRuntime > 0) {
      search.set('minRuntime', String(params.minRuntime));
    }
    if (params.maxRuntime !== undefined && params.maxRuntime > 0) {
      search.set('maxRuntime', String(params.maxRuntime));
    }
    if (params.country?.trim()) {
      search.set('country', params.country.trim());
    }
    if (params.sort) search.set('sort', params.sort);
    if (params.page !== undefined) search.set('page', String(params.page));
    if (params.pageSize !== undefined) {
      search.set('pageSize', String(params.pageSize));
    }
    return request<MediaDiscoverResponse>(
      `/media/discover?${search.toString()}`,
      { signal },
    );
  },

  parseAiFilters(
    payload: AiParseFiltersRequest,
    signal?: AbortSignal,
  ): Promise<AiParseFiltersResponse> {
    return request<AiParseFiltersResponse>('/media/ai-parse-filters', {
      method: 'POST',
      body: payload,
      signal,
    });
  },

  getMediaDetails(
    mediaType: MediaType,
    imdbId: string,
    signal?: AbortSignal,
    tmdbId?: number,
  ): Promise<{ item: MediaSearchResult }> {
    const qs = tmdbId ? `?tmdbId=${encodeURIComponent(String(tmdbId))}` : '';
    return request<{ item: MediaSearchResult }>(
      `/media/details/${encodeURIComponent(mediaType)}/${encodeURIComponent(imdbId)}${qs}`,
      { signal },
    );
  },

  refreshDaily(payload: RefreshDailyRequest): Promise<RefreshDailyResponse> {
    return request<RefreshDailyResponse>('/watchlist/refresh-daily', {
      method: 'POST',
      body: payload,
      teamId: payload.teamId,
    });
  },

  // Sync SSE
  async createSyncStreamUrl(teamId: string): Promise<string> {
    const { ticket } = await request<SyncTicketResponse>('/sync/ticket', {
      method: 'POST',
      body: { teamId },
      teamId,
    });
    const baseUrl = await resolveApiBaseUrl();
    return `${baseUrl}/sync/stream?ticket=${encodeURIComponent(ticket)}`;
  },
};
