/** A check that fired on a result, as reported by the anticheat service. */
export type AnticheatSignal = {
  id: string;
  severity: "strong" | "weak";
  value: number | null;
  detail: string;
};

/** The service's answer for one result. The backend applies it as-is. */
export type AnticheatDecision = {
  /** false: reject the submission */
  valid: boolean;
  verdict: string;
  signals: AnticheatSignal[];
  keystrokes: number;
  countAnalysis: boolean;
  suspicious: boolean;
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
