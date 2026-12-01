import { z } from "zod";
import { IdSchema } from "./util";

export const ContestPrizeSchema = z
  .object({
    // a rank, or free text for prizes that aren't about a rank
    fromPosition: z.union([
      z.number().int().positive(),
      z.string().trim().min(1).max(100),
    ]),
    toPosition: z.number().int().positive().optional(),
    reward: z.string().min(1),
  })
  .strict()
  .superRefine((prize, ctx) => {
    if (
      typeof prize.fromPosition === "number" &&
      prize.toPosition !== undefined &&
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

export const MINI_CONTEST_SLUG_LENGTH = 26;
export const MiniContestSlugSchema = z
  .string()
  .length(MINI_CONTEST_SLUG_LENGTH)
  .regex(/^[a-z0-9]+$/);
export type MiniContestSlug = z.infer<typeof MiniContestSlugSchema>;

/** Only reachable through its slug, never listed next to regular contests. */
export const MiniContestSchema = ContestSchema.extend({
  slug: MiniContestSlugSchema,
}).strict();
export type MiniContest = z.infer<typeof MiniContestSchema>;
