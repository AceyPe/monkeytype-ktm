import { ObjectId } from "mongodb";
import {
  getCurrentDayTimestamp,
  getStartOfDayTimestamp,
} from "@monkeytype/util/date-and-time";
import { Configuration } from "@monkeytype/schemas/configuration";
import * as ContestResultDAL from "../dal/contest-result";
import * as ResultDAL from "../dal/result";
import * as UserDAL from "../dal/user";
import MonkeyError from "../utils/error";
import {
  getDailyLeaderboard,
  getLeaderboardDisplayName,
} from "../utils/daily-leaderboards";
import * as Bans from "./leaderboard-bans";
import * as Store from "./store";
import { ReviewStatus } from "./types";
import type { DBResult } from "../utils/result";
import { isContestResultBetter } from "../utils/contest-result";
import {
  canFunboxGetPb,
  checkAndUpdatePb,
  updateLeaderboardPersonalBests,
} from "../utils/pb";
import { hideResult, unhideResult } from "../utils/hidden-results";
import { PersonalBest } from "@monkeytype/schemas/shared";

export type ReviewAction = "accept" | "reject" | "ban" | "unban";

/**
 * Applies an admin's decision on a held attempt:
 *   accept  the attempt goes on its leaderboard (and counts as a personal best);
 *           a contest ban made from this attempt is lifted
 *   reject  this attempt stays off its leaderboard; the user is not banned.
 *           An accepted attempt is taken back off: the contest best, the
 *           personal best and today's daily entry it set fall back to the
 *           user's next best (a daily entry is removed, not replaced).
 *   ban     practice: this attempt stays off for good, nothing else changes.
 *           contest: the user is removed from that contest's leaderboard
 *           (all their entries) until unbanned.
 *   unban   contest only: lift the ban; the attempt itself stays off.
 * Returns a message for the admin.
 */
export async function reviewAttempt(
  evidenceId: string,
  action: ReviewAction,
  adminUid: string,
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"],
): Promise<string> {
  const evidence = await Store.getEvidenceById(evidenceId);
  const held = evidence?.review;
  if (evidence === null || held === undefined) {
    throw new MonkeyError(404, "This attempt was not held for review");
  }
  const { uid } = evidence;
  const id = new ObjectId(evidenceId);
  const setStatus = async (status: ReviewStatus): Promise<void> =>
    Store.setReviewStatus(id, status, adminUid);

  if (action === "accept") {
    if (held.status === "accepted") return "Already accepted";
    if (held.leaderboard.kind === "contest") {
      await ContestResultDAL.upsertBestContestResult(
        uid,
        held.leaderboard.contestId,
        held.result,
      );
      if (held.status === "banned") {
        await Bans.removeBan(
          uid,
          Bans.contestBanKey(held.leaderboard.contestId),
        );
      }
    } else {
      await acceptPractice(uid, held, dailyLeaderboardsConfig);
    }
    await setStatus("accepted");
    // a false positive: don't let it count toward flagging the user
    await Store.forgiveSuspicious(uid);
    await setAttemptHidden(uid, held, false);
    return "Attempt accepted";
  }

  if (action === "reject" && held.status === "accepted") {
    if (held.leaderboard.kind === "contest") {
      await rejectAcceptedContest(
        uid,
        held.leaderboard.contestId,
        held.result.timestamp,
      );
    } else {
      await rejectAcceptedPractice(uid, held, dailyLeaderboardsConfig);
    }
    await setStatus("rejected");
    // accepting forgave it: it counts toward flagging the user again
    await Store.unforgiveSuspicious(uid);
    await setAttemptHidden(uid, held, true);
    return "Attempt rejected and taken off the leaderboard";
  }

  if (held.status === "accepted") {
    throw new MonkeyError(
      409,
      "This attempt was already accepted onto the leaderboard",
    );
  }

  if (action === "reject") {
    if (held.status === "banned" && held.leaderboard.kind === "contest") {
      // rejecting is about this attempt only: lift an older contest ban
      await Bans.removeBan(uid, Bans.contestBanKey(held.leaderboard.contestId));
    }
    await setStatus("rejected");
    await setAttemptHidden(uid, held, true);
    return "Attempt rejected (kept off the leaderboard)";
  }

  if (action === "ban") {
    if (held.leaderboard.kind === "contest") {
      await Bans.addBan(
        uid,
        Bans.contestBanKey(held.leaderboard.contestId),
        adminUid,
        evidenceId,
      );
      await setStatus("banned");
      await setAttemptHidden(uid, held, true);
      return "User banned from this contest's leaderboard";
    }
    await setStatus("banned");
    await setAttemptHidden(uid, held, true);
    return "Attempt banned from the leaderboard";
  }

  // unban
  if (held.leaderboard.kind === "contest") {
    await Bans.removeBan(uid, Bans.contestBanKey(held.leaderboard.contestId));
  }
  await setStatus("rejected");
  await setAttemptHidden(uid, held, true);
  return held.leaderboard.kind === "contest"
    ? "Contest ban lifted (this attempt stays off the leaderboard)"
    : "Ban lifted (this attempt stays off the leaderboard)";
}

/**
 * An admin hid this result by hand: an attempt of it still waiting for review
 * is rejected, so the anticheat dashboard agrees with the user's history.
 * Returns how many were rejected.
 */
export async function rejectPendingForHiddenResult(
  uid: string,
  result: Pick<DBResult, "_id" | "timestamp" | "contest">,
  adminUid: string,
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"],
): Promise<number> {
  const ids = await Store.findPendingForResult(uid, result);
  for (const id of ids) {
    await reviewAttempt(
      id.toHexString(),
      "reject",
      adminUid,
      dailyLeaderboardsConfig,
    );
  }
  return ids.length;
}

/** The attempt's entry in the user's test history, if it was stored. */
async function findStoredAttempt(
  uid: string,
  held: Store.HeldAttempt,
): Promise<DBResult | null> {
  if (held.leaderboard.kind === "contest") {
    return await ResultDAL.findContestAttempt(
      uid,
      held.leaderboard.contestId,
      held.result.timestamp,
    );
  }
  if (held.resultId === undefined) return null;
  return await ResultDAL.getResult(uid, held.resultId, true).catch(() => null);
}

/**
 * A rejected attempt is hidden from the user (admins still see it in the
 * user's history); accepting shows it again, unless an admin hid it by hand.
 */
export async function setAttemptHidden(
  uid: string,
  held: Store.HeldAttempt,
  hidden: boolean,
): Promise<void> {
  const stored = await findStoredAttempt(uid, held);
  if (stored === null) return;
  if (hidden) {
    await hideResult(uid, stored._id, "anticheat");
  } else if (stored.hidden?.by === "anticheat") {
    await unhideResult(uid, stored._id);
  }
}

/**
 * Takes a result an admin just hid off every leaderboard it is on: its
 * personal best falls back to the next best visible result, today's daily
 * entry is removed, and a contest best falls back to the next best attempt.
 */
export async function takeOffLeaderboards(
  uid: string,
  stored: DBResult,
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"],
): Promise<void> {
  if (stored.contest !== undefined) {
    await rejectAcceptedContest(uid, stored.contest.id, stored.timestamp);
    return;
  }

  const result = withDefaults(stored);
  const resultId = stored._id.toHexString();
  if (stored.isPb === true) {
    await ResultDAL.unmarkResultAsPb(uid, resultId);
    await rebuildPersonalBest(uid, result, resultId);
  }

  if (getStartOfDayTimestamp(result.timestamp) === getCurrentDayTimestamp()) {
    const daily = getDailyLeaderboard(
      result.language,
      result.mode,
      result.mode2,
      dailyLeaderboardsConfig,
    );
    await daily?.removeResult(uid, result.timestamp, dailyLeaderboardsConfig);
  }
}

/**
 * Puts a result an admin shows again back where it counts: a contest attempt
 * becomes the contest best if it beats it, a practice result becomes a
 * personal best if it beats it. Today's daily leaderboard is not refilled.
 * An attempt still held for review (or rejected) stays off.
 */
export async function putBackOnLeaderboards(
  uid: string,
  stored: DBResult,
): Promise<void> {
  if (stored.partial === true) return;
  if (await Store.isHeldUnaccepted(uid, stored)) return;

  if (stored.contest !== undefined) {
    await ContestResultDAL.upsertBestContestResult(
      uid,
      stored.contest.id,
      stored,
    );
    return;
  }

  const result = withDefaults(stored);
  if (result.bailedOut === true || !canFunboxGetPb(result)) return;
  const user = await UserDAL.getPartialUser(uid, "show hidden result", [
    "personalBests",
    "lbPersonalBests",
  ]);
  if (await UserDAL.checkIfPb(uid, user, result)) {
    await ResultDAL.markResultAsPb(uid, stored._id.toHexString());
  }
}

/** Stored results omit default values (see buildDbResult); PBs need them. */
function withDefaults(stored: DBResult): DBResult & {
  language: string;
  difficulty: NonNullable<DBResult["difficulty"]>;
  lazyMode: boolean;
  numbers: boolean;
  punctuation: boolean;
  funbox: NonNullable<DBResult["funbox"]>;
  tags: NonNullable<DBResult["tags"]>;
} {
  return {
    ...stored,
    language: stored.language ?? "english",
    difficulty: stored.difficulty ?? "normal",
    lazyMode: stored.lazyMode ?? false,
    numbers: stored.numbers ?? false,
    punctuation: stored.punctuation ?? false,
    funbox: stored.funbox ?? [],
    tags: stored.tags ?? [],
  };
}

/**
 * Takes an accepted contest attempt back off: if it is still the user's best,
 * their best becomes the next best attempt in their history that wasn't held
 * back (or they leave the contest's results when there is none).
 */
async function rejectAcceptedContest(
  uid: string,
  contestId: string,
  timestamp: number,
): Promise<void> {
  const best = await ContestResultDAL.getBestContestResult(uid, contestId);
  if (best === null || best.timestamp !== timestamp) return;

  const off = new Set(
    await Store.getUnacceptedContestTimestamps(uid, contestId),
  );
  off.add(timestamp);
  let next: DBResult | null = null;
  for (const attempt of await ResultDAL.getContestHistory(uid, contestId)) {
    if (off.has(attempt.timestamp)) continue;
    if (next === null || isContestResultBetter(attempt, next)) next = attempt;
  }
  await ContestResultDAL.setBestContestResult(uid, contestId, next);
}

/**
 * Takes an accepted practice attempt back off: its personal best falls back
 * to the best earlier result of the same kind, and its entry on today's daily
 * leaderboard is removed.
 */
async function rejectAcceptedPractice(
  uid: string,
  held: Store.HeldAttempt,
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"],
): Promise<void> {
  const result = withDefaults(held.result);

  if (held.resultId !== undefined) {
    await ResultDAL.unmarkResultAsPb(uid, held.resultId);
  }
  if (held.pbEligible === true) {
    await rebuildPersonalBest(uid, result, held.resultId);
  }

  if (
    held.dailyEligible === true &&
    held.dayTimestamp === getCurrentDayTimestamp()
  ) {
    const daily = getDailyLeaderboard(
      result.language,
      result.mode,
      result.mode2,
      dailyLeaderboardsConfig,
    );
    await daily?.removeResult(uid, result.timestamp, dailyLeaderboardsConfig);
  }
}

type PbResult = ReturnType<typeof withDefaults>;

function samePbKind(a: PbResult, b: PersonalBest | PbResult): boolean {
  return (
    a.language === b.language &&
    a.difficulty === b.difficulty &&
    a.punctuation === (b.punctuation ?? false) &&
    a.numbers === (b.numbers ?? false) &&
    a.lazyMode === (b.lazyMode ?? false)
  );
}

/**
 * If the rejected result is still the personal best of its kind, replaces it
 * with the best of the user's other results that set a personal best.
 */
async function rebuildPersonalBest(
  uid: string,
  result: PbResult,
  resultId: string | undefined,
): Promise<void> {
  const user = await UserDAL.getPartialUser(uid, "reject accepted attempt", [
    "personalBests",
    "lbPersonalBests",
  ]);
  const personalBests = user.personalBests;
  const byMode = personalBests?.[result.mode] as
    | Record<string, PersonalBest[] | undefined>
    | undefined;
  const list = byMode?.[result.mode2];
  const index =
    list?.findIndex((pb) => samePbKind(result, pb) && pb.wpm === result.wpm) ??
    -1;
  // beaten since (or never a personal best): nothing to take back
  if (personalBests === undefined || list === undefined || index === -1) return;
  list.splice(index, 1);

  for (const earlier of await ResultDAL.getPbResults(
    uid,
    result.mode,
    result.mode2,
  )) {
    if (resultId !== undefined && earlier._id.toHexString() === resultId) {
      continue;
    }
    const candidate = withDefaults(earlier);
    if (!samePbKind(result, candidate)) continue;
    checkAndUpdatePb(personalBests, undefined, candidate);
  }

  // the language's all-time leaderboard entry, if this result was it
  let lbPersonalBests = user.lbPersonalBests;
  const lbByMode = lbPersonalBests?.[result.mode as "time"] as
    | Record<string, Record<string, PersonalBest> | undefined>
    | undefined;
  const lbEntries = lbByMode?.[result.mode2];
  if (
    lbPersonalBests !== undefined &&
    lbEntries?.[result.language]?.wpm === result.wpm
  ) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- keyed by language
    delete lbEntries[result.language];
    lbPersonalBests =
      updateLeaderboardPersonalBests(personalBests, lbPersonalBests, result) ??
      lbPersonalBests;
  }

  await UserDAL.setPersonalBests(uid, personalBests, lbPersonalBests);
}

/** Personal best (feeds the all-time leaderboards) and, same day only, the daily leaderboard. */
async function acceptPractice(
  uid: string,
  held: Store.HeldAttempt,
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"],
): Promise<void> {
  const user = await UserDAL.getPartialUser(uid, "accept held attempt", [
    "uid",
    "name",
    "firstName",
    "lastName",
    "geocode",
    "personalBests",
    "lbPersonalBests",
    "banned",
    "lbOptOut",
    "discordAvatar",
    "discordId",
    "inventory",
  ]);
  const result = withDefaults(held.result);

  if (held.pbEligible !== true) return;
  const isPb = await UserDAL.checkIfPb(uid, user, result);
  if (isPb && held.resultId !== undefined) {
    await ResultDAL.markResultAsPb(uid, held.resultId);
  }

  // the daily leaderboard of a past day is closed
  if (held.dailyEligible !== true) return;
  if (held.dayTimestamp !== getCurrentDayTimestamp()) return;
  if (user.banned === true || user.lbOptOut === true) return;

  const daily = getDailyLeaderboard(
    result.language,
    result.mode,
    result.mode2,
    dailyLeaderboardsConfig,
  );
  if (daily === null) return;

  await daily.addResult(
    {
      name: getLeaderboardDisplayName(user),
      firstName: user.firstName,
      lastName: user.lastName,
      geocode: user.geocode,
      wpm: result.wpm,
      raw: result.rawWpm,
      acc: result.acc,
      consistency: result.consistency,
      timestamp: result.timestamp,
      uid,
      discordAvatar: user.discordAvatar,
      discordId: user.discordId,
      badgeId: user.inventory?.badges?.find((b) => b.selected)?.id,
    },
    dailyLeaderboardsConfig,
  );
}
