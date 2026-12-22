/** A check that fired on a result, as reported by the anticheat service. */
export type AnticheatSignal = {
  id: string;
  severity: "strong" | "weak";
  value: number | null;
  detail: string;
};

/**
 * Measurements of one result's typing (hold-time shape, rhythm, pauses,
 * rollover, letter-pair consistency), stored for review. The service owns the
 * field names; the backend stores and shows them as they come.
 */
export type AnticheatMetrics = Record<string, number | null>;

/** The service's answer for one result. The backend applies it as-is. */
export type AnticheatDecision = {
  /** false: reject the submission */
  valid: boolean;
  verdict: string;
  signals: AnticheatSignal[];
  keystrokes: number;
  /** absent from older service versions */
  metrics?: AnticheatMetrics | null;
  countAnalysis: boolean;
  suspicious: boolean;
  /** keep the attempt off the leaderboards until an admin reviews it (absent from older services) */
  hold?: boolean;
  addToBaseline: boolean;
  baselineSize: number;
  flagReason: string | null;
};

export type ResultSource = "practice" | "contest";

/** Stored on the user document. Never sent to the user (see getRelevantUserInfo). */
export type DBUserAnticheat = {
  flagged?: boolean;
  flaggedAt?: number;
  flagReason?: string;
  /** Set by an admin after a live check: never flagged again. */
  exempt?: boolean;
  analyzed?: number;
  suspicious?: number;
  /** wpm of recent clean results, the baseline for speed jumps */
  recentWpm?: number[];
};

/** The leaderboard a held attempt belongs to. */
export type HeldLeaderboard =
  | { kind: "contest"; contestId: string }
  | { kind: "practice"; language: string; mode: string; mode2: string };

/** "kept" is the older name of "rejected"; "banned" is no longer set from the dashboard. */
export type ReviewStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "kept"
  | "banned";

/** The statuses the dashboard lists under "rejected". */
export const REJECTED_STATUSES: ReviewStatus[] = ["rejected", "kept", "banned"];
