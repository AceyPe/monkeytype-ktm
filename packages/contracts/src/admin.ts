import { initContract } from "@ts-rest/core";
import { z } from "zod";
import { IdSchema } from "@monkeytype/schemas/util";
import { ReplaySchema } from "@monkeytype/schemas/results";
import {
  CommonResponses,
  meta,
  MonkeyResponseSchema,
  responseWithData,
  responseWithNullableData,
} from "./util/api";

export const ToggleBanRequestSchema = z
  .object({
    uid: IdSchema,
  })
  .strict();
export type ToggleBanRequest = z.infer<typeof ToggleBanRequestSchema>;

export const ClearStreakHourOffsetRequestSchema = z
  .object({
    uid: IdSchema,
  })
  .strict();
export type ClearStreakHourOffsetRequest = z.infer<
  typeof ClearStreakHourOffsetRequestSchema
>;

export const ToggleBanResponseSchema = responseWithData(
  z.object({
    banned: z.boolean(),
  }),
).strict();
export type ToggleBanResponse = z.infer<typeof ToggleBanResponseSchema>;

export const AcceptReportsRequestSchema = z
  .object({
    reports: z.array(z.object({ reportId: z.string() }).strict()).nonempty(),
  })
  .strict();
export type AcceptReportsRequest = z.infer<typeof AcceptReportsRequestSchema>;

export const RejectReportsRequestSchema = z
  .object({
    reports: z
      .array(
        z
          .object({ reportId: z.string(), reason: z.string().optional() })
          .strict(),
      )
      .nonempty(),
  })
  .strict();
export type RejectReportsRequest = z.infer<typeof RejectReportsRequestSchema>;

export const SendForgotPasswordEmailRequestSchema = z
  .object({
    email: z.string().email(),
  })
  .strict();
export type SendForgotPasswordEmailRequest = z.infer<
  typeof SendForgotPasswordEmailRequestSchema
>;

const AnticheatSignalSchema = z.object({
  id: z.string(),
  severity: z.enum(["strong", "weak"]),
  value: z.number().nullable(),
  detail: z.string(),
});

const UserAnticheatStateSchema = z.object({
  flagged: z.boolean().optional(),
  flaggedAt: z.number().optional(),
  flagReason: z.string().optional(),
  exempt: z.boolean().optional(),
  analyzed: z.number().optional(),
  suspicious: z.number().optional(),
  recentWpm: z.array(z.number()).optional(),
});

export const GetAnticheatFlagsResponseSchema = responseWithData(
  z.array(
    z.object({
      uid: z.string(),
      name: z.string(),
      email: z.string().optional(),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      anticheat: UserAnticheatStateSchema,
    }),
  ),
);
export type GetAnticheatFlagsResponse = z.infer<
  typeof GetAnticheatFlagsResponseSchema
>;

export const GetAnticheatEvidenceQuerySchema = z.object({
  /** omit for the most recent evidence across all users */
  uid: IdSchema.optional(),
  /**
   * only attempts held for review with this outcome: pending (still waiting),
   * accepted, or rejected (rejected, or kept/banned by older versions)
   */
  review: z.enum(["pending", "accepted", "rejected"]).optional(),
  /** only users whose username, name, email or uid contains this */
  search: z.string().trim().min(1).max(100).optional(),
  /** only attempts at least / at most this fast */
  minWpm: z.coerce.number().min(0).optional(),
  maxWpm: z.coerce.number().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type GetAnticheatEvidenceQuery = z.infer<
  typeof GetAnticheatEvidenceQuerySchema
>;

const AnticheatReviewStatusSchema = z.enum([
  "pending",
  "accepted",
  "rejected",
  /** older name of rejected */
  "kept",
  "banned",
]);
export type AnticheatReviewStatus = z.infer<typeof AnticheatReviewStatusSchema>;

/** The leaderboard a held attempt belongs to. */
const AnticheatLeaderboardSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("contest"),
    contestId: z.string(),
    contestName: z.string().optional(),
  }),
  z.object({
    kind: z.literal("practice"),
    language: z.string(),
    mode: z.string(),
    mode2: z.string(),
  }),
]);
export type AnticheatLeaderboard = z.infer<typeof AnticheatLeaderboardSchema>;

export const GetAnticheatEvidenceResponseSchema = responseWithData(
  z.array(
    z.object({
      id: z.string(),
      uid: z.string(),
      name: z.string().optional(),
      email: z.string().optional(),
      timestamp: z.number(),
      source: z.enum(["practice", "contest"]),
      contestId: z.string().optional(),
      verdict: z.string(),
      signals: z.array(AnticheatSignalSchema),
      /** typing measurements for review (see the anticheat service) */
      metrics: z.record(z.number().nullable()).nullable().optional(),
      wpm: z.number(),
      rawWpm: z.number(),
      acc: z.number(),
      mode: z.string(),
      mode2: z.string(),
      testDuration: z.number(),
      keySpacing: z.array(z.number()).or(z.literal("toolong")),
      keyDuration: z.array(z.number()).or(z.literal("toolong")),
      keyCodes: z
        .array(z.string())
        .or(z.literal("toolong"))
        .nullable()
        .optional(),
      /** set when the attempt was held off a leaderboard for review */
      review: z
        .object({
          status: AnticheatReviewStatusSchema,
          leaderboard: AnticheatLeaderboardSchema,
          reviewedBy: z.string().optional(),
          reviewedAt: z.number().optional(),
        })
        .optional(),
      hasReplay: z.boolean(),
    }),
  ),
);
export type GetAnticheatEvidenceResponse = z.infer<
  typeof GetAnticheatEvidenceResponseSchema
>;

export const AnticheatEvidenceIdParamsSchema = z.object({
  evidenceId: IdSchema,
});

export const GetAnticheatReplayResponseSchema =
  responseWithNullableData(ReplaySchema);
export type GetAnticheatReplayResponse = z.infer<
  typeof GetAnticheatReplayResponseSchema
>;

export const ReviewAnticheatAttemptRequestSchema = z
  .object({
    evidenceId: IdSchema,
    /**
     * accept: the attempt goes on its leaderboard.
     * reject: this attempt stays off; the user is not banned.
     * ban: the user is removed from that leaderboard entirely.
     * unban: lift a ban made from this attempt (the attempt stays off).
     */
    action: z.enum(["accept", "reject", "ban", "unban"]),
  })
  .strict();
export type ReviewAnticheatAttemptRequest = z.infer<
  typeof ReviewAnticheatAttemptRequestSchema
>;

/** The most attempts one bulk review request may name. */
export const MAX_BULK_REVIEWED_ATTEMPTS = 200;

export const ReviewAnticheatAttemptsRequestSchema = z
  .object({
    evidenceIds: z.array(IdSchema).min(1).max(MAX_BULK_REVIEWED_ATTEMPTS),
    action: z.enum(["accept", "reject"]),
  })
  .strict();
export type ReviewAnticheatAttemptsRequest = z.infer<
  typeof ReviewAnticheatAttemptsRequestSchema
>;
export const ReviewAnticheatAttemptsResponseSchema = responseWithData(
  z.object({
    results: z.array(
      z.object({
        evidenceId: IdSchema,
        /** what was done, when it worked */
        message: z.string().optional(),
        /** why it failed */
        error: z.string().optional(),
      }),
    ),
  }),
);
export type ReviewAnticheatAttemptsResponse = z.infer<
  typeof ReviewAnticheatAttemptsResponseSchema
>;

export const SetAnticheatFlagRequestSchema = z
  .object({
    uid: IdSchema,
    flagged: z.boolean(),
    /** true after a live check: the user is never flagged again */
    exempt: z.boolean().optional(),
  })
  .strict();
export type SetAnticheatFlagRequest = z.infer<
  typeof SetAnticheatFlagRequestSchema
>;

const c = initContract();
export const adminContract = c.router(
  {
    test: {
      summary: "test permission",
      description: "Check for admin permission for the current user",
      method: "GET",
      path: "",
      responses: {
        200: MonkeyResponseSchema,
      },
    },
    toggleBan: {
      summary: "toggle user ban",
      description: "Ban an unbanned user or unban a banned user.",
      method: "POST",
      path: "/toggleBan",
      body: ToggleBanRequestSchema,
      responses: {
        200: ToggleBanResponseSchema,
      },
    },
    clearStreakHourOffset: {
      summary: "clear streak hour offset",
      description: "Clear the streak hour offset for a user",
      method: "POST",
      path: "/clearStreakHourOffset",
      body: ClearStreakHourOffsetRequestSchema,
      responses: {
        200: MonkeyResponseSchema,
      },
    },
    acceptReports: {
      summary: "accept reports",
      description: "Accept one or many reports",
      method: "POST",
      path: "/report/accept",
      body: AcceptReportsRequestSchema,
      responses: {
        200: MonkeyResponseSchema,
      },
    },
    rejectReports: {
      summary: "reject reports",
      description: "Reject one or many reports",
      method: "POST",
      path: "/report/reject",
      body: RejectReportsRequestSchema,
      responses: {
        200: MonkeyResponseSchema,
      },
    },
    getAnticheatFlags: {
      summary: "list anticheat-flagged users",
      description:
        "Users the anticheat flagged. They are hidden from every leaderboard until cleared.",
      method: "GET",
      path: "/anticheat/flags",
      responses: {
        200: GetAnticheatFlagsResponseSchema,
      },
    },
    getAnticheatEvidence: {
      summary: "get anticheat evidence",
      description:
        "Suspicious results of one user (or of everyone, without uid), newest first, with the signals that fired, typing measurements and the raw key data.",
      method: "GET",
      path: "/anticheat/evidence",
      query: GetAnticheatEvidenceQuerySchema.strict(),
      responses: {
        200: GetAnticheatEvidenceResponseSchema,
      },
    },
    setAnticheatFlag: {
      summary: "set anticheat flag",
      description:
        "Flag or clear a user after review. exempt: true stops the anticheat from flagging them again.",
      method: "POST",
      path: "/anticheat/flag",
      body: SetAnticheatFlagRequestSchema,
      responses: {
        200: MonkeyResponseSchema,
      },
    },
    getAnticheatReplay: {
      summary: "get the replay of a held attempt",
      description: "The words and typing actions recorded with the attempt.",
      method: "GET",
      path: "/anticheat/evidence/:evidenceId/replay",
      pathParams: AnticheatEvidenceIdParamsSchema.strict(),
      responses: {
        200: GetAnticheatReplayResponseSchema,
      },
    },
    reviewAnticheatAttempt: {
      summary: "review a held attempt",
      description:
        "Accept a held attempt onto its leaderboard, or reject it (it stays off, or an accepted one is taken back off; the user is not banned).",
      method: "POST",
      path: "/anticheat/review",
      body: ReviewAnticheatAttemptRequestSchema,
      responses: {
        200: MonkeyResponseSchema,
      },
    },
    reviewAnticheatAttempts: {
      summary: "review several held attempts",
      description:
        "Accept or reject several held attempts in one request. Each is handled as by the single review endpoint, one after another; the response lists what happened to each.",
      method: "POST",
      path: "/anticheat/review/bulk",
      body: ReviewAnticheatAttemptsRequestSchema,
      responses: {
        200: ReviewAnticheatAttemptsResponseSchema,
      },
    },
    sendForgotPasswordEmail: {
      summary: "send forgot password email",
      description: "Send a forgot password email to the given user email",
      method: "POST",
      path: "/sendForgotPasswordEmail",
      body: SendForgotPasswordEmailRequestSchema,
      responses: {
        200: MonkeyResponseSchema,
      },
    },
  },
  {
    pathPrefix: "/admin",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "admin",
      authenticationOptions: { noCache: true },
      rateLimit: "adminLimit",
      requirePermission: "admin",
      requireConfiguration: {
        path: "admin.endpointsEnabled",
        invalidMessage: "Admin endpoints are currently disabled.",
      },
    }),

    commonResponses: CommonResponses,
  },
);
