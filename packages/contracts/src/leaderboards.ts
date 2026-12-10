import { z } from "zod";
import {
  CommonResponses,
  meta,
  MonkeyClientError,
  responseWithData,
  responseWithNullableData,
} from "./util/api";
import {
  LeaderboardEntrySchema,
  XpLeaderboardEntrySchema,
} from "@monkeytype/schemas/leaderboards";
import { Mode2Schema, ModeSchema } from "@monkeytype/schemas/shared";
import { initContract } from "@ts-rest/core";
import { LanguageSchema } from "@monkeytype/schemas/languages";

const LanguageAndModeQuerySchema = z.object({
  language: LanguageSchema,
  mode: ModeSchema,
  mode2: Mode2Schema,
});

export const PaginationQuerySchema = z.object({
  page: z.number().int().safe().nonnegative().default(0),
  pageSize: z.number().int().safe().positive().min(10).max(200).default(50),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

const FriendsOnlyQuerySchema = z.object({
  friendsOnly: z
    .boolean()
    .optional()
    .describe("include only users from your friends list, defaults to false."),
});
export type FriendsOnlyQuery = z.infer<typeof FriendsOnlyQuerySchema>;

export const RankScopeSchema = z
  .enum(["global", "region", "section"])
  .default("global");
export type RankScope = z.infer<typeof RankScopeSchema>;

export const RankScopeQuerySchema = z.object({
  rankScope: RankScopeSchema.optional(),
});
export type RankScopeQuery = z.infer<typeof RankScopeQuerySchema>;

const RegionFilterSchema = z
  .enum(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"])
  .optional();
export type RegionFilter = z.infer<typeof RegionFilterSchema>;

const SectionFilterSchema = z.string().min(1).optional();
export type SectionFilter = z.infer<typeof SectionFilterSchema>;

export const RankFilterQuerySchema = z.object({
  regionFilter: RegionFilterSchema,
  sectionFilter: SectionFilterSchema,
});
export type RankFilterQuery = z.infer<typeof RankFilterQuerySchema>;

export const RankSortBySchema = z
  .enum(["global", "region", "section"])
  .default("global");
export type RankSortBy = z.infer<typeof RankSortBySchema>;

export const RankSortDirectionSchema = z.enum(["asc", "desc"]).default("asc");
export type RankSortDirection = z.infer<typeof RankSortDirectionSchema>;

export const RankSortQuerySchema = z.object({
  rankSortBy: RankSortBySchema.optional(),
  rankSortDirection: RankSortDirectionSchema.optional(),
});
export type RankSortQuery = z.infer<typeof RankSortQuerySchema>;

const LeaderboardResponseSchema = z.object({
  count: z.number().int().nonnegative(),
  pageSize: z.number().int().positive(),
});

//--------------------------------------------------------------------------

export const GetLeaderboardQuerySchema = LanguageAndModeQuerySchema.merge(
  PaginationQuerySchema,
)
  .merge(FriendsOnlyQuerySchema)
  .merge(RankScopeQuerySchema)
  .merge(RankFilterQuerySchema)
  .merge(RankSortQuerySchema);
export type GetLeaderboardQuery = z.infer<typeof GetLeaderboardQuerySchema>;

export const GetLeaderboardResponseSchema = responseWithData(
  LeaderboardResponseSchema.extend({
    entries: z.array(LeaderboardEntrySchema),
  }),
);
export type GetLeaderboardResponse = z.infer<
  typeof GetLeaderboardResponseSchema
>;

//--------------------------------------------------------------------------

export const GetLeaderboardRankQuerySchema = LanguageAndModeQuerySchema.merge(
  FriendsOnlyQuerySchema,
)
  .merge(RankScopeQuerySchema)
  .merge(RankFilterQuerySchema)
  .merge(RankSortQuerySchema);
export type GetLeaderboardRankQuery = z.infer<
  typeof GetLeaderboardRankQuerySchema
>;
export const GetLeaderboardRankResponseSchema = responseWithNullableData(
  LeaderboardEntrySchema,
);
export type GetLeaderboardRankResponse = z.infer<
  typeof GetLeaderboardRankResponseSchema
>;

//--------------------------------------------------------------------------

export const DailyLeaderboardQuerySchema = LanguageAndModeQuerySchema.extend({
  daysBefore: z.literal(1).optional(),
})
  .merge(FriendsOnlyQuerySchema)
  .merge(RankScopeQuerySchema)
  .merge(RankFilterQuerySchema)
  .merge(RankSortQuerySchema);
export type DailyLeaderboardQuery = z.infer<typeof DailyLeaderboardQuerySchema>;

export const GetDailyLeaderboardQuerySchema = DailyLeaderboardQuerySchema.merge(
  PaginationQuerySchema,
);
export type GetDailyLeaderboardQuery = z.infer<
  typeof GetDailyLeaderboardQuerySchema
>;
export const GetDailyLeaderboardResponseSchema = responseWithData(
  LeaderboardResponseSchema.extend({
    entries: z.array(LeaderboardEntrySchema),
    minWpm: z.number().nonnegative(),
  }),
);
export type GetDailyLeaderboardResponse = z.infer<
  typeof GetDailyLeaderboardResponseSchema
>;

//--------------------------------------------------------------------------

export const GetDailyLeaderboardRankQuerySchema = DailyLeaderboardQuerySchema;

export type GetDailyLeaderboardRankQuery = z.infer<
  typeof GetDailyLeaderboardRankQuerySchema
>;
export const GetLeaderboardDailyRankResponseSchema = responseWithNullableData(
  LeaderboardEntrySchema,
);
export type GetLeaderboardDailyRankResponse = z.infer<
  typeof GetLeaderboardDailyRankResponseSchema
>;

//--------------------------------------------------------------------------

const WeeklyXpLeaderboardQuerySchema = z
  .object({
    weeksBefore: z.literal(1).optional(),
  })
  .merge(FriendsOnlyQuerySchema)
  .merge(RankScopeQuerySchema)
  .merge(RankFilterQuerySchema)
  .merge(RankSortQuerySchema);

export const GetWeeklyXpLeaderboardQuerySchema =
  WeeklyXpLeaderboardQuerySchema.merge(PaginationQuerySchema);

export type GetWeeklyXpLeaderboardQuery = z.infer<
  typeof GetWeeklyXpLeaderboardQuerySchema
>;
export const GetWeeklyXpLeaderboardResponseSchema = responseWithData(
  LeaderboardResponseSchema.extend({
    entries: z.array(XpLeaderboardEntrySchema),
  }),
);
export type GetWeeklyXpLeaderboardResponse = z.infer<
  typeof GetWeeklyXpLeaderboardResponseSchema
>;

//--------------------------------------------------------------------------

export const GetWeeklyXpLeaderboardRankQuerySchema =
  WeeklyXpLeaderboardQuerySchema;
export type GetWeeklyXpLeaderboardRankQuery = z.infer<
  typeof GetWeeklyXpLeaderboardRankQuerySchema
>;

export const GetWeeklyXpLeaderboardRankResponseSchema =
  responseWithNullableData(XpLeaderboardEntrySchema);
export type GetWeeklyXpLeaderboardRankResponse = z.infer<
  typeof GetWeeklyXpLeaderboardRankResponseSchema
>;

//--------------------------------------------------------------------------

const AllTimeXpLeaderboardQuerySchema = FriendsOnlyQuerySchema.merge(
  RankScopeQuerySchema,
)
  .merge(RankFilterQuerySchema)
  .merge(RankSortQuerySchema);

export const GetAllTimeXpLeaderboardQuerySchema =
  AllTimeXpLeaderboardQuerySchema.merge(PaginationQuerySchema);
export type GetAllTimeXpLeaderboardQuery = z.infer<
  typeof GetAllTimeXpLeaderboardQuerySchema
>;
export const GetAllTimeXpLeaderboardResponseSchema =
  GetWeeklyXpLeaderboardResponseSchema;
export type GetAllTimeXpLeaderboardResponse = z.infer<
  typeof GetAllTimeXpLeaderboardResponseSchema
>;

export const GetAllTimeXpLeaderboardRankQuerySchema = FriendsOnlyQuerySchema;
export type GetAllTimeXpLeaderboardRankQuery = z.infer<
  typeof GetAllTimeXpLeaderboardRankQuerySchema
>;
export const GetAllTimeXpLeaderboardRankResponseSchema =
  GetWeeklyXpLeaderboardRankResponseSchema;
export type GetAllTimeXpLeaderboardRankResponse = z.infer<
  typeof GetAllTimeXpLeaderboardRankResponseSchema
>;

//--------------------------------------------------------------------------

const c = initContract();
export const leaderboardsContract = c.router(
  {
    get: {
      summary: "get leaderboard",
      description: "Get all-time leaderboard.",
      method: "GET",
      path: "",
      query: GetLeaderboardQuerySchema.strict(),
      responses: {
        200: GetLeaderboardResponseSchema,
        404: MonkeyClientError,
      },
      metadata: meta({
        authenticationOptions: { isPublic: true },
      }),
    },
    getRank: {
      summary: "get leaderboard rank",
      description:
        "Get the rank of the current user on the all-time leaderboard",
      method: "GET",
      path: "/rank",
      query: GetLeaderboardRankQuerySchema.strict(),
      responses: {
        200: GetLeaderboardRankResponseSchema,
      },
      metadata: meta({
        authenticationOptions: { acceptApeKeys: true },
      }),
    },
    getDaily: {
      summary: "get daily leaderboard",
      description: "Get daily leaderboard.",
      method: "GET",
      path: "/daily",
      query: GetDailyLeaderboardQuerySchema.strict(),
      responses: {
        200: GetDailyLeaderboardResponseSchema,
      },
      metadata: meta({
        authenticationOptions: { isPublic: true },
        requireConfiguration: {
          path: "dailyLeaderboards.enabled",
          invalidMessage: "Daily leaderboards are not available at this time.",
        },
      }),
    },
    getDailyRank: {
      summary: "get daily leaderboard rank",
      description: "Get the rank of the current user on the daily leaderboard",
      method: "GET",
      path: "/daily/rank",
      query: GetDailyLeaderboardRankQuerySchema.strict(),
      responses: {
        200: GetLeaderboardDailyRankResponseSchema,
      },
      metadata: meta({
        requireConfiguration: {
          path: "dailyLeaderboards.enabled",
          invalidMessage: "Daily leaderboards are not available at this time.",
        },
      }),
    },
    getWeeklyXp: {
      summary: "get weekly xp leaderboard",
      description: "Get weekly xp leaderboard",
      method: "GET",
      path: "/xp/weekly",
      query: GetWeeklyXpLeaderboardQuerySchema.strict(),
      responses: {
        200: GetWeeklyXpLeaderboardResponseSchema,
      },
      metadata: meta({
        authenticationOptions: { isPublic: true },
        requireConfiguration: {
          path: "leaderboards.weeklyXp.enabled",
          invalidMessage:
            "Weekly XP leaderboards are not available at this time.",
        },
      }),
    },
    getWeeklyXpRank: {
      summary: "get weekly xp leaderboard rank",
      description:
        "Get the rank of the current user on the weekly xp leaderboard",
      method: "GET",
      path: "/xp/weekly/rank",
      query: GetWeeklyXpLeaderboardRankQuerySchema.strict(),
      responses: {
        200: GetWeeklyXpLeaderboardRankResponseSchema,
      },
      metadata: meta({
        requireConfiguration: {
          path: "leaderboards.weeklyXp.enabled",
          invalidMessage:
            "Weekly XP leaderboards are not available at this time.",
        },
      }),
    },
    getAllTimeXp: {
      summary: "get all-time xp leaderboard",
      description: "Get everyone ranked by the xp they have earned in total",
      method: "GET",
      path: "/xp/allTime",
      query: GetAllTimeXpLeaderboardQuerySchema.strict(),
      responses: {
        200: GetAllTimeXpLeaderboardResponseSchema,
      },
      metadata: meta({
        authenticationOptions: { isPublic: true },
      }),
    },
    getAllTimeXpRank: {
      summary: "get all-time xp leaderboard rank",
      description:
        "Get the rank of the current user on the all-time xp leaderboard",
      method: "GET",
      path: "/xp/allTime/rank",
      query: GetAllTimeXpLeaderboardRankQuerySchema.strict(),
      responses: {
        200: GetAllTimeXpLeaderboardRankResponseSchema,
      },
    },
  },
  {
    pathPrefix: "/leaderboards",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "leaderboards",
      rateLimit: "leaderboardsGet",
    }),
    commonResponses: CommonResponses,
  },
);
