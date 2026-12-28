import { initContract } from "@ts-rest/core";
import { z } from "zod";
import {
  CommonResponses,
  meta,
  MonkeyClientError,
  MonkeyResponseSchema,
  responseWithData,
} from "./util/api";
import {
  CompletedEventSchema,
  PostResultResponseSchema,
  ResultHiddenSchema,
  ResultMinifiedSchema,
  ResultSchema,
} from "@monkeytype/schemas/results";
import { IdSchema } from "@monkeytype/schemas/util";

export const GetResultsQuerySchema = z.object({
  onOrAfterTimestamp: z
    .number()
    .int()
    .min(1589428800000)
    .optional()
    .describe(
      "Timestamp of the earliest result to fetch. If omitted the most recent results are fetched.",
    ),
  offset: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe("Offset of the item at which to begin the response."),
  limit: z
    .number()
    .int()
    .nonnegative()
    .max(1000)
    .optional()
    .describe("Limit results to the given amount."),
});
export type GetResultsQuery = z.infer<typeof GetResultsQuerySchema>;

export const GetResultsResponseSchema = responseWithData(
  z.array(ResultMinifiedSchema),
);
export type GetResultsResponse = z.infer<typeof GetResultsResponseSchema>;

export const GetResultByIdPathSchema = z.object({
  resultId: IdSchema,
});
export type GetResultByIdPath = z.infer<typeof GetResultByIdPathSchema>;

export const AdminResultsUidPathSchema = z.object({
  uid: z.string().min(1).max(128),
});
export type AdminResultsUidPath = z.infer<typeof AdminResultsUidPathSchema>;
export type AdminResultByIdPath = AdminResultsUidPath & GetResultByIdPath;

export const GetResultByIdResponseSchema = responseWithData(ResultSchema);

export const SetResultHiddenRequestSchema = z.object({
  hidden: z.boolean(),
});
export type SetResultHiddenRequest = z.infer<
  typeof SetResultHiddenRequestSchema
>;
export const SetResultHiddenResponseSchema = responseWithData(
  z.object({ hidden: ResultHiddenSchema.nullable() }),
);
export type SetResultHiddenResponse = z.infer<
  typeof SetResultHiddenResponseSchema
>;

/** The most results one bulk hide or show request may name. */
export const MAX_BULK_HIDDEN_RESULTS = 200;

export const SetResultsHiddenRequestSchema = z.object({
  resultIds: z.array(IdSchema).min(1).max(MAX_BULK_HIDDEN_RESULTS),
  hidden: z.boolean(),
});
export type SetResultsHiddenRequest = z.infer<
  typeof SetResultsHiddenRequestSchema
>;
export const SetResultsHiddenResponseSchema = responseWithData(
  z.object({
    results: z.array(
      z.object({
        resultId: IdSchema,
        /** the result's mark now; absent when it failed */
        hidden: ResultHiddenSchema.nullable().optional(),
        /** why it failed */
        error: z.string().optional(),
      }),
    ),
  }),
);
export type SetResultsHiddenResponse = z.infer<
  typeof SetResultsHiddenResponseSchema
>;

export type GetResultByIdResponse = z.infer<typeof GetResultByIdResponseSchema>;

export const AddResultRequestSchema = z.object({
  result: CompletedEventSchema,
});
export type AddResultRequest = z.infer<typeof AddResultRequestSchema>;

export const AddResultResponseSchema = responseWithData(
  PostResultResponseSchema,
);
export type AddResultResponse = z.infer<typeof AddResultResponseSchema>;

export const UpdateResultTagsRequestSchema = z.object({
  tagIds: z.array(IdSchema),
  resultId: IdSchema,
});
export type UpdateResultTagsRequest = z.infer<
  typeof UpdateResultTagsRequestSchema
>;
export const UpdateResultTagsResponseSchema = responseWithData(
  z.object({
    tagPbs: z.array(IdSchema),
  }),
);
export type UpdateResultTagsResponse = z.infer<
  typeof UpdateResultTagsResponseSchema
>;

export const GetLastResultResponseSchema = responseWithData(ResultSchema);
export type GetLastResultResponse = z.infer<typeof GetLastResultResponseSchema>;

const c = initContract();
export const resultsContract = c.router(
  {
    get: {
      summary: "get results",
      description: "Gets up to 1000 results",
      method: "GET",
      path: "",
      query: GetResultsQuerySchema.strict(),
      responses: {
        200: GetResultsResponseSchema,
      },
      metadata: meta({
        authenticationOptions: {
          acceptApeKeys: true,
        },
        rateLimit: {
          normal: "resultsGet",
          apeKey: "resultsGetApe",
        },
      }),
    },
    getForUserAsAdmin: {
      summary: "get another user's results (admin)",
      description: "Gets up to 1000 results of the given user. Admin only.",
      method: "GET",
      path: "/admin/:uid",
      pathParams: AdminResultsUidPathSchema,
      query: GetResultsQuerySchema.strict(),
      responses: {
        200: GetResultsResponseSchema,
      },
      metadata: meta({
        rateLimit: "resultsGet",
        requirePermission: "admin",
      }),
    },
    getByIdForUserAsAdmin: {
      summary: "get another user's result by id (admin)",
      description: "Get a result of the given user by id. Admin only.",
      method: "GET",
      path: "/admin/:uid/id/:resultId",
      pathParams: AdminResultsUidPathSchema.merge(GetResultByIdPathSchema),
      responses: {
        200: GetResultByIdResponseSchema,
      },
      metadata: meta({
        rateLimit: "resultByIdGet",
        requirePermission: "admin",
      }),
    },
    setHiddenAsAdmin: {
      summary: "hide or show a result (admin)",
      description:
        "Hide one of a user's results from them, their stats and every leaderboard, or show it again. Admins still see hidden results. Admin only.",
      method: "POST",
      path: "/admin/:uid/id/:resultId/hidden",
      pathParams: AdminResultsUidPathSchema.merge(GetResultByIdPathSchema),
      body: SetResultHiddenRequestSchema.strict(),
      responses: {
        200: SetResultHiddenResponseSchema,
        409: MonkeyClientError.describe(
          "An attempt the anticheat review rejected",
        ),
      },
      metadata: meta({
        rateLimit: "adminLimit",
        requirePermission: "admin",
      }),
    },
    setManyHiddenAsAdmin: {
      summary: "hide or show several results (admin)",
      description:
        "Hide several of a user's results at once, or show them again, in one request. Each is handled as by the single hide endpoint, one after another; the response lists what happened to each. Admin only.",
      method: "POST",
      path: "/admin/:uid/hidden",
      pathParams: AdminResultsUidPathSchema,
      body: SetResultsHiddenRequestSchema.strict(),
      responses: {
        200: SetResultsHiddenResponseSchema,
      },
      metadata: meta({
        rateLimit: "adminLimit",
        requirePermission: "admin",
      }),
    },
    getById: {
      summary: "get result by id",
      description: "Get result by id",
      method: "GET",
      path: "/id/:resultId",
      pathParams: GetResultByIdPathSchema,
      responses: {
        200: GetResultByIdResponseSchema,
      },
      metadata: meta({
        authenticationOptions: {
          acceptApeKeys: true,
        },
        rateLimit: {
          normal: "resultByIdGet",
          apeKey: "resultByIdGetApe",
        },
      }),
    },
    add: {
      summary: "add result",
      description: "Add a test result for the current user",
      method: "POST",
      path: "",
      body: AddResultRequestSchema.strict(),
      responses: {
        200: AddResultResponseSchema,
        460: MonkeyClientError.describe("Test too short"),
        461: MonkeyClientError.describe("Result hash invalid"),
        462: MonkeyClientError.describe("Result spacing invalid"),
        463: MonkeyClientError.describe("Result data invalid"),
        464: MonkeyClientError.describe("Missing key data"),
        465: MonkeyClientError.describe("Bot detected"),
        466: MonkeyClientError.describe("Duplicate result"),
      },
      metadata: meta({
        rateLimit: "resultsAdd",
        requireConfiguration: {
          path: "results.savingEnabled",
          invalidMessage: "Results are not being saved at this time.",
        },
      }),
    },
    updateTags: {
      summary: "update result tags",
      description: "Labels a result with the specified tags",
      method: "PATCH",
      path: "/tags",
      body: UpdateResultTagsRequestSchema.strict(),
      responses: {
        200: UpdateResultTagsResponseSchema,
      },
      metadata: meta({
        rateLimit: "resultsTagsUpdate",
      }),
    },
    deleteAll: {
      summary: "delete all results",
      description: "Delete all results for the current user",
      method: "DELETE",
      path: "",
      body: c.noBody(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: meta({
        authenticationOptions: {
          requireFreshToken: true,
        },
        rateLimit: "resultsDeleteAll",
      }),
    },
    getLast: {
      summary: "get last result",
      description: "Gets a user's last saved result",
      path: "/last",
      method: "GET",
      responses: {
        200: GetLastResultResponseSchema,
      },
      metadata: meta({
        authenticationOptions: {
          acceptApeKeys: true,
        },
        rateLimit: "resultsGet",
      }),
    },
  },
  {
    pathPrefix: "/results",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "results",
    }),
    commonResponses: CommonResponses,
  },
);
