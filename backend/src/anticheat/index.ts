/**
 * Client for the anticheat service.
 *
 * The rules live in a separate private service on the same server. This
 * module sends it each finished test (server-to-server, after the test, so
 * typing never waits on it) and applies its decision: reject the submission,
 * store evidence, flag the user, update the user's speed baseline. Flagged
 * users are hidden from every leaderboard; their results are still saved.
 *
 * Environment (backend/.env):
 *   ANTICHEAT_URL         e.g. http://127.0.0.1:5006
 *   ANTICHEAT_SECRET      shared secret, same value as the service's
 *   ANTICHEAT_TIMEOUT_MS  optional, default 3000
 * Without URL and secret every result is accepted unchecked.
 */

import { ObjectId } from "mongodb";
import { CompletedEvent, KeyStats } from "@monkeytype/schemas/results";
import { Configuration } from "@monkeytype/schemas/configuration";
import Logger from "../utils/logger";
import { addImportantLog, addLog } from "../dal/logs";
import { purgeUserFromDailyLeaderboards } from "../utils/daily-leaderboards";
import * as Store from "./store";
import { AnticheatDecision, DBUserAnticheat, ResultSource } from "./types";

export type { AnticheatDecision, DBUserAnticheat } from "./types";

const serviceUrl = (process.env["ANTICHEAT_URL"] ?? "").replace(/\/$/, "");
const serviceSecret = process.env["ANTICHEAT_SECRET"] ?? "";
const timeoutMs = Number(process.env["ANTICHEAT_TIMEOUT_MS"] ?? 3000);

export function implemented(): boolean {
  return serviceUrl !== "" && serviceSecret !== "";
}

export type AnticheatUser = {
  uid: string;
  anticheat?: DBUserAnticheat;
};

/**
 * Asks the service about one result. null when the service is not configured
 * or not reachable: the result is then accepted unchecked (and logged), so an
 * anticheat outage never loses a contestant's result.
 */
export async function checkResult(
  event: CompletedEvent,
  user: AnticheatUser,
): Promise<AnticheatDecision | null> {
  if (!implemented()) return null;

  try {
    const response = await fetch(`${serviceUrl}/v1/check`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${serviceSecret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        result: {
          wpm: event.wpm,
          rawWpm: event.rawWpm,
          charStats: event.charStats,
          testDuration: event.testDuration,
          consistency: event.consistency,
          keySpacing: event.keySpacing,
          keyDuration: event.keyDuration,
          keyCodes: event.keyCodes,
          // picks per-mode speed limits in the service (e.g. words 10)
          mode: event.mode,
          mode2: event.mode2,
        },
        user: {
          flagged: user.anticheat?.flagged,
          exempt: user.anticheat?.exempt,
          analyzed: user.anticheat?.analyzed,
          suspicious: user.anticheat?.suspicious,
          recentWpm: user.anticheat?.recentWpm,
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`status ${response.status}`);
    }
    return (await response.json()) as AnticheatDecision;
  } catch (e) {
    Logger.error(`Anticheat service unavailable: ${String(e)}`);
    void addLog("anticheat_unavailable", { error: String(e) }, user.uid);
    return null;
  }
}

/** What the caller must do with the attempt after applyDecision. */
export type AppliedDecision = {
  /** keep the attempt off the leaderboards (see Store.holdAttempt) */
  hold: boolean;
  /** the stored evidence, to attach the held attempt to */
  evidenceId: ObjectId | null;
};

/**
 * Applies the service's decision. Never throws. Updates user.anticheat in
 * place so the caller's leaderboard checks see the new state.
 */
export async function applyDecision(options: {
  decision: AnticheatDecision | null;
  event: CompletedEvent;
  user: AnticheatUser;
  source: ResultSource;
  contestId?: string;
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"];
}): Promise<AppliedDecision> {
  const { decision, event, user, source, contestId } = options;
  const none: AppliedDecision = { hold: false, evidenceId: null };
  if (decision === null || !decision.countAnalysis) return none;

  let evidenceId: ObjectId | null = null;
  try {
    await Store.recordAnalysis(user.uid, decision, event.wpm);
    if (decision.suspicious) {
      evidenceId = await Store.saveEvidence(event, decision, source, contestId);
    }
    if (decision.flagReason !== null) {
      await Store.flagUser(user.uid, decision.flagReason);
      user.anticheat = {
        ...user.anticheat,
        flagged: true,
        flagReason: decision.flagReason,
      };
      await purgeUserFromDailyLeaderboards(
        user.uid,
        options.dailyLeaderboardsConfig,
      );
      void addImportantLog(
        "anticheat_user_flagged",
        {
          reason: decision.flagReason,
          source,
          contestId,
          wpm: event.wpm,
          signals: decision.signals,
        },
        user.uid,
      );
    }
  } catch (e) {
    Logger.error(
      `Anticheat decision not applied for ${user.uid}: ${String(e)}`,
    );
  }
  // only hold what was stored: an attempt nobody can review must not vanish
  return { hold: decision.hold === true && evidenceId !== null, evidenceId };
}

/**
 * Upstream hook whose false return auto-bans. Behavioural checks run in the
 * service (flag and review, never auto-ban), so this accepts everything.
 */
export function validateKeys(
  _result: CompletedEvent,
  _keySpacingStats: KeyStats,
  _keyDurationStats: KeyStats,
  _uid: string,
): boolean {
  return true;
}

export function isFlagged(user: AnticheatUser): boolean {
  return user.anticheat?.flagged === true;
}

export {
  countPendingAttempts,
  getEvidence,
  getFlaggedUsers,
  getReplay,
  holdAttempt,
  setUserFlag,
} from "./store";
