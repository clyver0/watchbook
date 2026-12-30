import { z } from 'zod';

export const MediaTypeSchema = z.enum(['movie', 'series']);
export const WatchStatusSchema = z.enum(['queued', 'watching', 'completed']);
export const EpisodeReleaseStatusSchema = z.enum([
  'aired_today',
  'already_aired',
  'upcoming',
  'tba',
  'ended',
  'unknown',
]);
export const MonetizationTypeSchema = z.enum([
  'flatrate',
  'free',
  'ads',
  'rent',
  'buy',
]);

export const IsoDateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected ISO date in YYYY-MM-DD format');

export const CountryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Expected 2-letter ISO country code');

export const ExternalIdsSchema = z.object({
  imdbId: z.string().trim().min(1).optional(),
  tvmazeId: z.number().int().positive().optional(),
  tmdbId: z.number().int().positive().optional(),
});

export const MovieProgressSchema = z.object({
  watchedMinutes: z.number().int().min(0).optional(),
  totalMinutes: z.number().int().positive().optional(),
});

export const SeriesProgressSchema = z.object({
  currentSeason: z.number().int().min(0),
  currentEpisode: z.number().int().min(0),
  watchedEpisodes: z.number().int().min(0).optional(),
  totalEpisodes: z.number().int().min(0).optional(),
});

export const SeasonSummarySchema = z.object({
  season: z.number().int().min(1),
  episodeCount: z.number().int().min(0),
  releasedCount: z.number().int().min(0),
});

export const EpisodePointerSchema = z.object({
  season: z.number().int().min(1),
  episode: z.number().int().min(0),
});

export const NextEpisodeInfoSchema = z.object({
  season: z.number().int().min(0).optional(),
  episode: z.number().int().min(0).optional(),
  title: z.string().optional(),
  airDate: z.string().optional(),
  airtime: z.string().optional(),
  releaseStatus: EpisodeReleaseStatusSchema,
  latestReleased: EpisodePointerSchema.optional(),
  totalSeasons: z.number().int().min(0).optional(),
  totalEpisodes: z.number().int().min(0).optional(),
  releasedEpisodes: z.number().int().min(0).optional(),
  averageRuntimeMinutes: z.number().int().min(1).max(300).optional(),
  seasons: z.array(SeasonSummarySchema).optional(),
});

export const WatchProviderSchema = z.object({
  providerName: z.string().min(1),
  shortName: z.string().min(1),
  monetizationType: MonetizationTypeSchema,
  logoUrl: z.string().optional(),
  link: z.string().optional(),
  country: z.string().min(2),
});

export const MediaRefreshInfoSchema = z.object({
  cacheKey: z.string().min(1),
  lastCheckedDate: z.string(),
  lastCheckedAt: z.string(),
  nextEpisode: NextEpisodeInfoSchema.optional(),
  watchProviders: z.array(WatchProviderSchema),
  fallbackSearchUrl: z.string().optional(),
  providerSource: z.string(),
  episodeSource: z.string().optional(),
  stale: z.boolean().optional(),
});

export const WatchItemSchema = z.object({
  id: z.string().min(1),
  teamId: z.string().min(1),
  mediaType: MediaTypeSchema,
  title: z.string().min(1),
  year: z.number().int().optional(),
  posterUrl: z.string().optional(),
  overview: z.string().optional(),
  externalIds: ExternalIdsSchema,
  position: z.number().int().min(0).nullable(),
  status: WatchStatusSchema,
  movieProgress: MovieProgressSchema.optional(),
  seriesProgress: SeriesProgressSchema.optional(),
  notes: z.string().optional(),
  rating: z.number().min(0).max(10).optional(),
  scheduledDate: IsoDateStringSchema.nullable().optional(),
  version: z.number().int().min(1),
  addedByUserId: z.string().min(1),
  updatedByUserId: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable().optional(),
  mediaInfo: MediaRefreshInfoSchema.optional(),
});

export const TeamMemberRoleSchema = z.enum(['owner', 'member']);
export const TeamKindSchema = z.enum(['personal', 'couple', 'friends', 'custom']);
export const MAX_TEAM_MEMBERS = 50;

export const TeamIconUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(150_000, 'Icon image is too large')
  .refine(
    (val) =>
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val) ||
      /^https?:\/\/\S+$/i.test(val),
    'Icon must be a valid image data URL (PNG, JPEG, WebP, or GIF) or HTTP(S) URL',
  );

export const TeamMemberSchema = z.object({
  userId: z.string().min(1),
  displayName: z.string().min(1),
  email: z.string().email(),
  role: TeamMemberRoleSchema,
  joinedAt: z.string(),
});

export const SchedulePrefsSchema = z.object({
  /** Available watch hours per weekday: 0=Sun, 1=Mon, ..., 6=Sat */
  weeklyHours: z.object({
    '0': z.number().min(0).max(16),
    '1': z.number().min(0).max(16),
    '2': z.number().min(0).max(16),
    '3': z.number().min(0).max(16),
    '4': z.number().min(0).max(16),
    '5': z.number().min(0).max(16),
    '6': z.number().min(0).max(16),
  }),
  /** One-off date overrides (YYYY-MM-DD -> hours 0..16). 0 skips a routine day; >0 adds/customizes that exact date. */
  dateOverrides: z
    .record(IsoDateStringSchema, z.number().min(0).max(16))
    .optional(),
  /** Specific series episodes skipped/removed from the schedule (itemId -> ["S01E02", ...]). */
  skippedEpisodes: z
    .record(z.string().min(1), z.array(z.string().min(1)))
    .optional(),
  maxMoviesPerDay: z.number().int().min(1).max(10).nullable().optional(),
  maxMoviesPerWeek: z.number().int().min(1).max(30).nullable().optional(),
  episodesPerSession: z.number().int().min(1).max(10).default(1),
  alternateMediaTypes: z.boolean().default(true),
  defaultMovieMinutes: z.number().int().min(30).max(300).default(115),
  defaultEpisodeMinutes: z.number().int().min(15).max(120).default(48),
});

export const UpdateSchedulePrefsRequestSchema = z.object({
  teamId: z.string().min(1),
  schedulePrefs: SchedulePrefsSchema,
});

export const TeamSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: TeamKindSchema.optional(),
  iconUrl: TeamIconUrlSchema.optional(),
  preferredCountry: z.string().min(2),
  queueVersion: z.number().int().min(1),
  schedulePrefs: SchedulePrefsSchema.optional(),
  members: z.array(TeamMemberSchema),
});

export const SyncEventTypeSchema = z.enum([
  'watchlist_changed',
  'team_changed',
  'media_refreshed',
]);

export const SyncEventSchema = z.object({
  type: SyncEventTypeSchema,
  teamId: z.string().min(1),
  queueVersion: z.number().int().min(1),
  actorId: z.string().min(1),
  timestamp: z.string(),
});

// Auth schemas
export const UserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  displayName: z.string().min(1),
  lastActiveTeamId: z.string().min(1).nullable().optional(),
  createdAt: z.string(),
});

export const RegisterRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
  displayName: z.string().trim().min(1).max(80),
  personalListName: z.string().trim().min(1).max(80).optional(),
  preferredCountry: CountryCodeSchema.optional(),
});

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  user: UserSchema,
  teams: z.array(TeamSummarySchema),
});

export const AuthMeResponseSchema = z.object({
  user: UserSchema,
  teams: z.array(TeamSummarySchema),
});

// Team & Invite schemas
export const CreateTeamRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: TeamKindSchema.optional(),
  iconUrl: TeamIconUrlSchema.nullable().optional(),
  preferredCountry: CountryCodeSchema.optional(),
});

export const UpdateTeamRequestSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  kind: TeamKindSchema.optional(),
  iconUrl: TeamIconUrlSchema.nullable().optional(),
  preferredCountry: CountryCodeSchema.optional(),
});

export const SetActiveTeamRequestSchema = z.object({
  teamId: z.string().min(1),
});

export const SetActiveTeamResponseSchema = z.object({
  activeTeamId: z.string().min(1),
  team: TeamSummarySchema,
});

export const DeleteTeamResponseSchema = z.object({
  deletedTeamId: z.string().min(1),
  activeTeamId: z.string().min(1).nullable(),
});

export const TeamResponseSchema = z.object({
  team: TeamSummarySchema,
});

export const TeamsListResponseSchema = z.object({
  teams: z.array(TeamSummarySchema),
});

export const CreateInviteRequestSchema = z.object({
  teamId: z.string().min(1),
  expiresInHours: z.number().int().min(1).max(720).optional(),
});

export const TeamInviteSchema = z.object({
  code: z.string().min(1),
  expiresAt: z.string(),
  teamId: z.string().min(1),
});

export const CreateInviteResponseSchema = z.object({
  invite: TeamInviteSchema,
});

export const AcceptInviteRequestSchema = z.object({
  code: z.string().trim().min(1),
});

export const AcceptInviteResponseSchema = z.object({
  team: TeamSummarySchema,
  alreadyMember: z.boolean().optional(),
});

// Watchlist request/response schemas
export const AddWatchItemRequestSchema = z.object({
  teamId: z.string().min(1),
  mediaType: MediaTypeSchema,
  title: z.string().trim().min(1).max(200),
  year: z.number().int().min(1880).max(2100).optional(),
  posterUrl: z.string().trim().min(1).optional(),
  overview: z.string().max(4000).optional(),
  externalIds: ExternalIdsSchema.optional(),
  notes: z.string().max(2000).optional(),
  scheduledDate: IsoDateStringSchema.nullable().optional(),
  placeAtTop: z.boolean().optional(),
  status: WatchStatusSchema.optional(),
  movieProgress: MovieProgressSchema.optional(),
  seriesProgress: SeriesProgressSchema.optional(),
  country: CountryCodeSchema.optional(),
  clientToday: IsoDateStringSchema.optional(),
});

export const UpdateWatchItemRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  year: z.number().int().min(1880).max(2100).nullable().optional(),
  overview: z.string().max(4000).nullable().optional(),
  posterUrl: z.string().trim().min(1).nullable().optional(),
  externalIds: ExternalIdsSchema.optional(),
  status: WatchStatusSchema.optional(),
  movieProgress: MovieProgressSchema.nullable().optional(),
  seriesProgress: SeriesProgressSchema.nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  rating: z.number().min(0).max(10).nullable().optional(),
  scheduledDate: IsoDateStringSchema.nullable().optional(),
  expectedItemVersion: z.number().int().min(1).optional(),
});

export const ReorderWatchlistRequestSchema = z.object({
  teamId: z.string().min(1),
  itemId: z.string().min(1),
  toPosition: z.number().int().min(0),
  expectedQueueVersion: z.number().int().min(1).optional(),
});

export const WatchlistResponseSchema = z.object({
  teamId: z.string().min(1),
  country: z.string().min(2),
  queueVersion: z.number().int().min(1),
  unchanged: z.boolean(),
  items: z.array(WatchItemSchema),
});

export const AddWatchItemResponseSchema = z.object({
  item: WatchItemSchema,
  queueVersion: z.number().int().min(1),
});

export const UpdateWatchItemResponseSchema = z.object({
  item: WatchItemSchema,
  items: z.array(WatchItemSchema),
  queueVersion: z.number().int().min(1),
});

export const ReorderWatchlistResponseSchema = z.object({
  items: z.array(WatchItemSchema),
  queueVersion: z.number().int().min(1),
});

export const DeleteWatchItemResponseSchema = z.object({
  deletedId: z.string().min(1),
  items: z.array(WatchItemSchema),
  queueVersion: z.number().int().min(1),
});

// Media search & daily refresh schemas
export const MediaSearchTypeSchema = z.enum(['all', 'movie', 'series']);
export const MediaDiscoverSortSchema = z.enum([
  'popular',
  'rating',
  'newest',
  'oldest',
  'title',
  'awards',
  'runtime_asc',
  'runtime_desc',
]);

export const MediaPersonRoleSchema = z.enum([
  'any',
  'director',
  'cast',
  'writer',
]);

export const MediaAwardFilterSchema = z.enum([
  'any_award',
  'oscar_winner',
  'oscar_nominated',
  'golden_globe',
  'emmy',
  'bafta',
  'highly_awarded',
]);

export const AwardsSummarySchema = z.object({
  oscarWins: z.number().int().min(0),
  oscarNominations: z.number().int().min(0),
  emmyWins: z.number().int().min(0),
  emmyNominations: z.number().int().min(0),
  goldenGlobeWins: z.number().int().min(0),
  goldenGlobeNominations: z.number().int().min(0),
  baftaWins: z.number().int().min(0),
  baftaNominations: z.number().int().min(0),
  totalWins: z.number().int().min(0),
  totalNominations: z.number().int().min(0),
  highlight: z.string().optional(),
});

export const PersonSuggestionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  knownFor: z.string().optional(),
  imageUrl: z.string().optional(),
  source: z.enum(['imdb', 'tmdb']),
});

export const MediaImageSchema = z.object({
  url: z.string().min(1),
  thumbUrl: z.string().optional(),
  kind: z.enum(['backdrop', 'still', 'poster']),
  caption: z.string().optional(),
});

export const MediaSearchResultSchema = z.object({
  mediaType: MediaTypeSchema,
  title: z.string().min(1),
  year: z.number().int().optional(),
  posterUrl: z.string().optional(),
  backgroundUrl: z.string().optional(),
  images: z.array(MediaImageSchema).optional(),
  overview: z.string().optional(),
  genres: z.array(z.string()).optional(),
  imdbRating: z.number().min(0).max(10).optional(),
  runtimeMinutes: z.number().int().positive().optional(),
  trailerUrl: z.string().optional(),
  trailerYoutubeId: z.string().optional(),
  director: z.array(z.string()).optional(),
  cast: z.array(z.string()).optional(),
  writer: z.array(z.string()).optional(),
  country: z.string().optional(),
  awards: z.string().optional(),
  awardsSummary: AwardsSummarySchema.optional(),
  externalIds: ExternalIdsSchema,
  source: z.string().min(1),
});

export const MediaSearchResponseSchema = z.object({
  query: z.string(),
  type: MediaSearchTypeSchema,
  results: z.array(MediaSearchResultSchema),
  people: z.array(PersonSuggestionSchema).optional(),
});

export const MediaPeopleSearchResponseSchema = z.object({
  query: z.string(),
  people: z.array(PersonSuggestionSchema),
});

export const MediaDiscoverResponseSchema = z.object({
  items: z.array(MediaSearchResultSchema),
  page: z.number().int().min(1),
  hasMore: z.boolean(),
  availableGenres: z.array(z.string()),
  totalCandidates: z.number().int().min(0),
  people: z.array(PersonSuggestionSchema).optional(),
});

export const AiParsedFiltersSchema = z.object({
  mediaType: MediaSearchTypeSchema.optional(),
  genres: z.array(z.string().min(1)).max(6).default([]),
  excludeGenres: z.array(z.string().min(1)).max(6).default([]),
  person: z.string().trim().min(1).max(80).optional(),
  personRole: MediaPersonRoleSchema.optional(),
  award: MediaAwardFilterSchema.optional(),
  yearFrom: z.number().int().min(1880).max(2100).optional(),
  yearTo: z.number().int().min(1880).max(2100).optional(),
  minRating: z.number().min(0).max(10).optional(),
  minRuntime: z.number().int().min(1).max(600).optional(),
  maxRuntime: z.number().int().min(1).max(600).optional(),
  country: z.string().trim().min(2).max(60).optional(),
  sort: MediaDiscoverSortSchema.optional(),
  residualQuery: z.string().trim().max(120).default(''),
});

export const AiFilterChipSchema = z.object({
  id: z.string().min(1),
  field: z.string().min(1),
  label: z.string().min(1),
  value: z.string(),
});

export const AiParseFiltersRequestSchema = z.object({
  query: z.string().trim().min(1).max(300),
  locale: z.enum(['pt-BR', 'en']).default('pt-BR'),
  currentType: MediaSearchTypeSchema.optional(),
});

export const AiParseFiltersResponseSchema = z.object({
  source: z.enum(['llm', 'deterministic']),
  provider: z.enum(['gemini', 'openai']).optional(),
  filters: AiParsedFiltersSchema,
  chips: z.array(AiFilterChipSchema),
});

export const RefreshDailyRequestSchema = z.object({
  teamId: z.string().min(1),
  clientToday: IsoDateStringSchema,
  country: CountryCodeSchema.optional(),
  force: z.boolean().optional(),
});

export const RefreshDailyResponseSchema = z.object({
  refreshedCount: z.number().int().min(0),
  skippedCount: z.number().int().min(0),
  failedCount: z.number().int().min(0),
  items: z.array(WatchItemSchema),
});

// Sync schemas
export const SyncTicketRequestSchema = z.object({
  teamId: z.string().min(1),
});

export const SyncTicketResponseSchema = z.object({
  ticket: z.string().min(1),
  expiresAt: z.string(),
});

export const VersionConflictResponseSchema = z.object({
  code: z.literal('VERSION_CONFLICT'),
  message: z.string().optional(),
  queueVersion: z.number().int().min(1),
  item: WatchItemSchema.optional(),
  items: z.array(WatchItemSchema).optional(),
});
