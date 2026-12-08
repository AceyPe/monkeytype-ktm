import { initContract } from "@ts-rest/core";
import { z } from "zod";
import { IdSchema } from "@monkeytype/schemas/util";
import {
  CommonResponses,
  meta,
  MonkeyResponseSchema,
  responseWithData,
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
  uid: IdSchema,
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type GetAnticheatEvidenceQuery = z.infer<
  typeof GetAnticheatEvidenceQuerySchema
>;

export const GetAnticheatEvidenceResponseSchema = responseWithData(
  z.array(
    z.object({
      timestamp: z.number(),
      source: z.enum(["practice", "contest"]),
      contestId: z.string().optional(),
      verdict: z.string(),
      signals: z.array(AnticheatSignalSchema),
      wpm: z.number(),
      rawWpm: z.number(),
      acc: z.number(),
      mode: z.string(),
      mode2: z.string(),
      testDuration: z.number(),
      keySpacing: z.array(z.number()).or(z.literal("toolong")),
      keyDuration: z.array(z.number()).or(z.literal("toolong")),
      keyCodes: z.array(z.string()).or(z.literal("toolong")).optional(),
    }),
  ),
);
export type GetAnticheatEvidenceResponse = z.infer<
  typeof GetAnticheatEvidenceResponseSchema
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
        "Suspicious results of one user, newest first, with the signals that fired and the raw key data.",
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
