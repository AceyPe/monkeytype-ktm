import { z } from "zod";
import { IdSchema } from "./util";

export const ContestPrizeSchema = z
  .object({
    // a rank, or free text for prizes that aren't about a rank
    fromPosition: z.union([
      z.number().int().positive(),
      z.string().trim().min(1).max(100),
    ]),
    toPosition: z
      .union([z.number().int().positive(), z.string().trim().min(1).max(100)])
      .optional(),
    reward: z.string().min(1),
  })
  .strict()
  .superRefine((prize, ctx) => {
    if (
      typeof prize.fromPosition === "number" &&
      typeof prize.toPosition === "number" &&
      prize.toPosition < prize.fromPosition
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "To position must be greater than or equal to from position",
        path: ["toPosition"],
      });
    }
  });
export type ContestPrize = z.infer<typeof ContestPrizeSchema>;

/** Text of a "Check details" popup, empty means the built-in default. */
export const ContestInfoTextSchema = z.string().max(10_000);

export const ContestSchema = z
  .object({
    _id: IdSchema,
    title: z.string().min(1),
    date: z.number().int().nonnegative(),
    prizes: z.array(ContestPrizeSchema).min(1),
    // shown from the countdown bar before a contest starts, mini-contests
    // have no countdown bar so they only use activeInfo
    upcomingInfo: ContestInfoTextSchema.optional(),
    // shown on the contest or mini-contest page while it runs
    activeInfo: ContestInfoTextSchema.optional(),
    createdAt: z.number().int().nonnegative(),
    leaderboardPublic: z.boolean(),
  })
  .strict();
export type Contest = z.infer<typeof ContestSchema>;

export const CreateContestRequestSchema = ContestSchema.omit({
  _id: true,
  createdAt: true,
  leaderboardPublic: true,
}).strict();
export type CreateContestRequest = z.infer<typeof CreateContestRequestSchema>;

export const UpdateContestRequestSchema = CreateContestRequestSchema;
export type UpdateContestRequest = z.infer<typeof UpdateContestRequestSchema>;

/** Length of the random slug used when none is picked. */
export const MINI_CONTEST_SLUG_LENGTH = 26;
export const MiniContestSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lowercase letters, numbers and single dashes",
  );
export type MiniContestSlug = z.infer<typeof MiniContestSlugSchema>;

/** "auto" starts at `date`, "manual" when an admin presses start. */
export const MiniContestStartModeSchema = z.enum(["auto", "manual"]);
export type MiniContestStartMode = z.infer<typeof MiniContestStartModeSchema>;

export const MINI_CONTEST_DEFAULT_DURATION_MINUTES = 15;
export const MiniContestDurationSchema = z
  .number()
  .int()
  .min(1)
  .max(99 * 60 + 59);

/** Only reachable through its slug, never listed next to regular contests. */
export const MiniContestSchema = ContestSchema.extend({
  slug: MiniContestSlugSchema,
  // both missing on mini-contests made before they existed, those start
  // automatically and run until the end of their UTC day
  startMode: MiniContestStartModeSchema.optional(),
  durationMinutes: MiniContestDurationSchema.optional(),
  // when a manually started mini-contest was started
  startedAt: z.number().int().nonnegative().optional(),
}).strict();
export type MiniContest = z.infer<typeof MiniContestSchema>;

export const CreateMiniContestRequestSchema = CreateContestRequestSchema.extend(
  {
    // a random one is picked when left out
    slug: MiniContestSlugSchema.optional(),
    startMode: MiniContestStartModeSchema,
    durationMinutes: MiniContestDurationSchema,
  },
).strict();
export type CreateMiniContestRequest = z.infer<
  typeof CreateMiniContestRequestSchema
>;

export const UpdateMiniContestRequestSchema = CreateMiniContestRequestSchema;
export type UpdateMiniContestRequest = z.infer<
  typeof UpdateMiniContestRequestSchema
>;

type MiniContestTiming = Pick<
  MiniContest,
  "date" | "startMode" | "durationMinutes" | "startedAt"
>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When it starts, null while a manual mini-contest waits to be started. */
export function getMiniContestStartMs(
  contest: MiniContestTiming,
): number | null {
  if (contest.startMode === "manual") return contest.startedAt ?? null;
  return contest.date;
}

/** When it ends, null while a manual mini-contest waits to be started. */
export function getMiniContestEndMs(contest: MiniContestTiming): number | null {
  const start = getMiniContestStartMs(contest);
  if (start === null) return null;
  if (contest.durationMinutes === undefined) {
    return Math.floor(start / DAY_MS) * DAY_MS + DAY_MS - 1000;
  }
  return start + contest.durationMinutes * 60 * 1000;
}

export type MiniContestStatus = "waiting" | "scheduled" | "active" | "ended";

export function getMiniContestStatus(
  contest: MiniContestTiming,
  now = Date.now(),
): MiniContestStatus {
  const start = getMiniContestStartMs(contest);
  const end = getMiniContestEndMs(contest);
  if (start === null || end === null) return "waiting";
  if (now < start) return "scheduled";
  return now < end ? "active" : "ended";
}

/** IEEE SSO membership status of an active member. */
export const ACTIVE_IEEE_MEMBER_STATUS = "AC";

export const ContestRegistrationStatusSchema = z
  .object({
    registered: z.boolean(),
  })
  .strict();
export type ContestRegistrationStatus = z.infer<
  typeof ContestRegistrationStatusSchema
>;

/** A registration joined with the user's current profile data. */
export const ContestRegisteredUserSchema = z
  .object({
    uid: z.string(),
    displayName: z.string(),
    email: z.string().optional(),
    geocode: z.string().optional(),
    grade: z.string().optional(),
    status: z.string().optional(),
    registeredAt: z.number().int().nonnegative(),
    // false when the user account was removed after registering
    userFound: z.boolean(),
  })
  .strict();
export type ContestRegisteredUser = z.infer<typeof ContestRegisteredUserSchema>;
