import { z } from "zod";
import {
  CustomTextLimitModeSchema,
  CustomTextModeSchema,
  IdSchema,
  PercentageSchema,
  token,
  WpmSchema,
} from "./util";
import { LanguageSchema } from "./languages";
import { Mode, Mode2, Mode2Schema, ModeSchema } from "./shared";
import { DifficultySchema, FunboxSchema } from "./configs";

export const IncompleteTestSchema = z.object({
  acc: PercentageSchema,
  seconds: z.number().nonnegative(),
});
export type IncompleteTest = z.infer<typeof IncompleteTestSchema>;

export const OldChartDataSchema = z.object({
  wpm: z.array(z.number().nonnegative()).max(122),
  raw: z.array(z.number().int().nonnegative()).max(122),
  err: z.array(z.number().nonnegative()).max(122),
});
export type OldChartData = z.infer<typeof OldChartDataSchema>;

export const ChartDataSchema = z.object({
  wpm: z.array(z.number().nonnegative()).max(122),
  burst: z.array(z.number().int().nonnegative()).max(122),
  err: z.array(z.number().nonnegative()).max(122),
});
export type ChartData = z.infer<typeof ChartDataSchema>;

export const KeyStatsSchema = z.object({
  average: z.number().nonnegative(),
  sd: z.number().nonnegative(),
});
export type KeyStats = z.infer<typeof KeyStatsSchema>;

export const CompletedEventCustomTextSchema = z.object({
  textLen: z.number().int().nonnegative(),
  mode: CustomTextModeSchema,
  pipeDelimiter: z.boolean(),
  limit: z.object({
    mode: CustomTextLimitModeSchema,
    value: z.number().nonnegative(),
  }),
});
export type CompletedEventCustomText = z.infer<
  typeof CompletedEventCustomTextSchema
>;

export const CharStatsSchema = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
]);
export type CharStats = z.infer<typeof CharStatsSchema>;

const ResultBaseSchema = z.object({
  wpm: WpmSchema,
  rawWpm: WpmSchema,
  charStats: CharStatsSchema,
  acc: PercentageSchema.min(50),
  mode: ModeSchema,
  mode2: Mode2Schema,
  quoteLength: z.number().int().nonnegative().max(3).optional(),
  timestamp: z.number().int().nonnegative(),
  testDuration: z.number().min(1),
  consistency: PercentageSchema,
  keyConsistency: PercentageSchema,
  chartData: ChartDataSchema.or(z.literal("toolong")),
  uid: IdSchema,

  //required on POST but optional in the database and might be removed to save space
  restartCount: z.number().int().nonnegative().optional(),
  incompleteTestSeconds: z.number().nonnegative().optional(),
  afkDuration: z.number().nonnegative().optional(),
  tags: z.array(IdSchema).optional(),
  bailedOut: z.boolean().optional(),
  blindMode: z.boolean().optional(),
  lazyMode: z.boolean().optional(),
  funbox: FunboxSchema.optional(),
  language: LanguageSchema.optional(),
  difficulty: DifficultySchema.optional(),
  numbers: z.boolean().optional(),
  punctuation: z.boolean().optional(),
});

/** Set on a result typed in a contest or mini-contest; absent for practice. */
export const ResultContestSchema = z.object({
  kind: z.enum(["contest", "miniContest"]),
  id: IdSchema,
  title: z.string(),
});
export type ResultContest = z.infer<typeof ResultContestSchema>;

/**
 * Set on a result taken out of the user's history, stats and leaderboards:
 * hidden by an admin, or an attempt the anticheat review rejected. Only admins
 * ever receive hidden results.
 */
export const ResultHiddenSchema = z.object({
  by: z.enum(["admin", "anticheat"]),
  at: z.number().int().nonnegative(),
});
export type ResultHidden = z.infer<typeof ResultHiddenSchema>;

export const ResultSchema = ResultBaseSchema.extend({
  _id: IdSchema,
  keySpacingStats: KeyStatsSchema.optional(),
  keyDurationStats: KeyStatsSchema.optional(),
  name: z.string(),
  isPb: z.boolean().optional(), //true or undefined
  contest: ResultContestSchema.optional(),
  /**
   * Set on a contest attempt restored from the logs after its full data was
   * discarded: only uid, timestamp, mode, mode2, testDuration, contest and,
   * when it set a new best, wpm are real. Every other stat is missing.
   */
  partial: z.boolean().optional(),
  hidden: ResultHiddenSchema.optional(),
});

export type Result<M extends Mode> = Omit<
  z.infer<typeof ResultSchema>,
  "mode" | "mode2"
> & {
  mode: M;
  mode2: Mode2<M>;
};

export const ResultMinifiedSchema = ResultSchema.omit({
  name: true,
  keySpacingStats: true,
  keyDurationStats: true,
  chartData: true,
});
export type ResultMinified = z.infer<typeof ResultMinifiedSchema>;

export const ReplayActionSchema = z.enum([
  "correctLetter",
  "incorrectLetter",
  "backWord",
  "submitCorrectWord",
  "submitErrorWord",
  "setLetterIndex",
]);
export type ReplayAction = z.infer<typeof ReplayActionSchema>;

/** The test's replay: the words and every typing action, in ms from the start. */
export const ReplaySchema = z
  .object({
    words: z.array(z.string().max(100)).max(2000),
    events: z
      .array(
        z
          .object({
            action: ReplayActionSchema,
            value: z.string().max(10).or(z.number().int()).optional(),
            time: z.number().nonnegative(),
          })
          .strict(),
      )
      .max(10000),
  })
  .strict();
export type Replay = z.infer<typeof ReplaySchema>;

export const CompletedEventSchema = ResultBaseSchema.required({
  restartCount: true,
  incompleteTestSeconds: true,
  afkDuration: true,
  tags: true,
  bailedOut: true,
  blindMode: true,
  lazyMode: true,
  funbox: true,
  language: true,
  difficulty: true,
  numbers: true,
  punctuation: true,
})
  .extend({
    charTotal: z.number().int().nonnegative(),
    challenge: token().max(100).optional(),
    customText: CompletedEventCustomTextSchema.optional(),
    hash: token().max(100),
    keyDuration: z.array(z.number().nonnegative()).or(z.literal("toolong")),
    keySpacing: z.array(z.number().nonnegative()).or(z.literal("toolong")),
    // physical key (KeyboardEvent.code) of each keydown, index-aligned with
    // keyDuration. Used by the server-side anticheat to rebuild the keystroke
    // timeline (rollover, bigram rhythm, hand/finger effects).
    keyCodes: z
      .array(z.string().max(24))
      .max(6000)
      .or(z.literal("toolong"))
      .optional(),
    // what the user typed, for admins reviewing a held result (see
    // ReplaySchema); never stored with ordinary results
    replay: ReplaySchema.optional(),
    keyOverlap: z.number().nonnegative(),
    lastKeyToEnd: z.number().nonnegative(),
    startToFirstKey: z.number().nonnegative(),
    wpmConsistency: PercentageSchema,
    stopOnLetter: z.boolean(),
    incompleteTests: z.array(IncompleteTestSchema),
  })
  .strict();

export type CompletedEvent = z.infer<typeof CompletedEventSchema>;

export const XpBreakdownSchema = z.object({
  base: z.number().int().optional(),
  fullAccuracy: z.number().int().optional(),
  quote: z.number().int().optional(),
  corrected: z.number().int().optional(),
  punctuation: z.number().int().optional(),
  numbers: z.number().int().optional(),
  funbox: z.number().int().optional(),
  streak: z.number().int().optional(),
  incomplete: z.number().int().optional(),
  daily: z.number().int().optional(),
  accPenalty: z.number().int().optional(),
  configMultiplier: z.number().int().optional(),
});
export type XpBreakdown = z.infer<typeof XpBreakdownSchema>;

export const PostResultResponseSchema = z.object({
  insertedId: IdSchema,
  isPb: z.boolean(),
  /** held off the leaderboards (and personal bests) until an admin reviews it */
  underReview: z.boolean().optional(),
  tagPbs: z.array(IdSchema),
  dailyLeaderboardRank: z.number().int().nonnegative().optional(),
  weeklyXpLeaderboardRank: z.number().int().nonnegative().optional(),
  xp: z.number().int().nonnegative(),
  dailyXpBonus: z.boolean(),
  xpBreakdown: XpBreakdownSchema,
  streak: z.number().int().nonnegative(),
});
export type PostResultResponse = z.infer<typeof PostResultResponseSchema>;
