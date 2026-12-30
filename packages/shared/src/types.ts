import { z } from 'zod';
import {
  AcceptInviteRequestSchema,
  AcceptInviteResponseSchema,
  AddWatchItemRequestSchema,
  AddWatchItemResponseSchema,
  AiFilterChipSchema,
  AiParsedFiltersSchema,
  AiParseFiltersRequestSchema,
  AiParseFiltersResponseSchema,
  AuthMeResponseSchema,
  AuthResponseSchema,
  AwardsSummarySchema,
  CreateInviteRequestSchema,
  CreateInviteResponseSchema,
  CreateTeamRequestSchema,
  DeleteTeamResponseSchema,
  DeleteWatchItemResponseSchema,
  EpisodePointerSchema,
  EpisodeReleaseStatusSchema,
  ExternalIdsSchema,
  IsoDateStringSchema,
  LoginRequestSchema,
  MediaAwardFilterSchema,
  MediaDiscoverResponseSchema,
  MediaDiscoverSortSchema,
  MediaImageSchema,
  MediaPeopleSearchResponseSchema,
  MediaPersonRoleSchema,
  MediaRefreshInfoSchema,
  MediaSearchResponseSchema,
  MediaSearchResultSchema,
  MediaSearchTypeSchema,
  MediaTypeSchema,
  MonetizationTypeSchema,
  MovieProgressSchema,
  NextEpisodeInfoSchema,
  PersonSuggestionSchema,
  RefreshDailyRequestSchema,
  RefreshDailyResponseSchema,
  RegisterRequestSchema,
  ReorderWatchlistRequestSchema,
  ReorderWatchlistResponseSchema,
  SchedulePrefsSchema,
  SeasonSummarySchema,
  SeriesProgressSchema,
  SetActiveTeamRequestSchema,
  SetActiveTeamResponseSchema,
  SyncEventSchema,
  SyncEventTypeSchema,
  SyncTicketRequestSchema,
  SyncTicketResponseSchema,
  TeamInviteSchema,
  TeamKindSchema,
  TeamMemberRoleSchema,
  TeamMemberSchema,
  TeamResponseSchema,
  TeamsListResponseSchema,
  TeamSummarySchema,
  UpdateSchedulePrefsRequestSchema,
  UpdateTeamRequestSchema,
  UpdateWatchItemRequestSchema,
  UpdateWatchItemResponseSchema,
  UserSchema,
  VersionConflictResponseSchema,
  WatchItemSchema,
  WatchlistResponseSchema,
  WatchProviderSchema,
  WatchStatusSchema,
} from './schemas.js';

export type MediaType = z.infer<typeof MediaTypeSchema>;
export type WatchStatus = z.infer<typeof WatchStatusSchema>;
export type EpisodeReleaseStatus = z.infer<typeof EpisodeReleaseStatusSchema>;
export type MonetizationType = z.infer<typeof MonetizationTypeSchema>;
export type IsoDateString = z.infer<typeof IsoDateStringSchema>;
export type ExternalIds = z.infer<typeof ExternalIdsSchema>;
export type MovieProgress = z.infer<typeof MovieProgressSchema>;
export type SchedulePrefs = z.infer<typeof SchedulePrefsSchema>;
export type UpdateSchedulePrefsRequest = z.infer<
  typeof UpdateSchedulePrefsRequestSchema
>;
export type SeasonSummary = z.infer<typeof SeasonSummarySchema>;
export type EpisodePointer = z.infer<typeof EpisodePointerSchema>;
export type SeriesProgress = z.infer<typeof SeriesProgressSchema>;
export type NextEpisodeInfo = z.infer<typeof NextEpisodeInfoSchema>;
export type WatchProvider = z.infer<typeof WatchProviderSchema>;
export type MediaRefreshInfo = z.infer<typeof MediaRefreshInfoSchema>;
export type WatchItem = z.infer<typeof WatchItemSchema>;
export type TeamMemberRole = z.infer<typeof TeamMemberRoleSchema>;
export type TeamKind = z.infer<typeof TeamKindSchema>;
export type TeamMember = z.infer<typeof TeamMemberSchema>;
export type TeamSummary = z.infer<typeof TeamSummarySchema>;
export type SyncEventType = z.infer<typeof SyncEventTypeSchema>;
export type SyncEvent = z.infer<typeof SyncEventSchema>;
export type User = z.infer<typeof UserSchema>;
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;
export type CreateTeamRequest = z.infer<typeof CreateTeamRequestSchema>;
export type UpdateTeamRequest = z.infer<typeof UpdateTeamRequestSchema>;
export type SetActiveTeamRequest = z.infer<typeof SetActiveTeamRequestSchema>;
export type SetActiveTeamResponse = z.infer<typeof SetActiveTeamResponseSchema>;
export type DeleteTeamResponse = z.infer<typeof DeleteTeamResponseSchema>;
export type TeamResponse = z.infer<typeof TeamResponseSchema>;
export type TeamsListResponse = z.infer<typeof TeamsListResponseSchema>;
export type CreateInviteRequest = z.infer<typeof CreateInviteRequestSchema>;
export type TeamInvite = z.infer<typeof TeamInviteSchema>;
export type CreateInviteResponse = z.infer<typeof CreateInviteResponseSchema>;
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;
export type AcceptInviteResponse = z.infer<typeof AcceptInviteResponseSchema>;
export type AddWatchItemRequest = z.infer<typeof AddWatchItemRequestSchema>;
export type UpdateWatchItemRequest = z.infer<typeof UpdateWatchItemRequestSchema>;
export type ReorderWatchlistRequest = z.infer<typeof ReorderWatchlistRequestSchema>;
export type WatchlistResponse = z.infer<typeof WatchlistResponseSchema>;
export type AddWatchItemResponse = z.infer<typeof AddWatchItemResponseSchema>;
export type UpdateWatchItemResponse = z.infer<typeof UpdateWatchItemResponseSchema>;
export type ReorderWatchlistResponse = z.infer<typeof ReorderWatchlistResponseSchema>;
export type DeleteWatchItemResponse = z.infer<typeof DeleteWatchItemResponseSchema>;
export type MediaSearchType = z.infer<typeof MediaSearchTypeSchema>;
export type MediaDiscoverSort = z.infer<typeof MediaDiscoverSortSchema>;
export type MediaPersonRole = z.infer<typeof MediaPersonRoleSchema>;
export type MediaAwardFilter = z.infer<typeof MediaAwardFilterSchema>;
export type AwardsSummary = z.infer<typeof AwardsSummarySchema>;
export type PersonSuggestion = z.infer<typeof PersonSuggestionSchema>;
export type MediaImage = z.infer<typeof MediaImageSchema>;
export type MediaSearchResult = z.infer<typeof MediaSearchResultSchema>;
export type MediaSearchResponse = z.infer<typeof MediaSearchResponseSchema>;
export type MediaPeopleSearchResponse = z.infer<
  typeof MediaPeopleSearchResponseSchema
>;
export type MediaDiscoverResponse = z.infer<typeof MediaDiscoverResponseSchema>;
export type AiParsedFilters = z.infer<typeof AiParsedFiltersSchema>;
export type AiFilterChip = z.infer<typeof AiFilterChipSchema>;
export type AiParseFiltersRequest = z.infer<typeof AiParseFiltersRequestSchema>;
export type AiParseFiltersResponse = z.infer<typeof AiParseFiltersResponseSchema>;
export type RefreshDailyRequest = z.infer<typeof RefreshDailyRequestSchema>;
export type RefreshDailyResponse = z.infer<typeof RefreshDailyResponseSchema>;
export type SyncTicketRequest = z.infer<typeof SyncTicketRequestSchema>;
export type SyncTicketResponse = z.infer<typeof SyncTicketResponseSchema>;
export type VersionConflictResponse = z.infer<typeof VersionConflictResponseSchema>;
