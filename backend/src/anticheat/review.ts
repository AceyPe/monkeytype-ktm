import { ObjectId } from "mongodb";
import { getCurrentDayTimestamp } from "@monkeytype/util/date-and-time";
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

export type ReviewAction = "accept" | "keep" | "ban" | "unban";

/**
 * Applies an admin's decision on a held attempt:
 *   accept  the attempt goes on its leaderboard (and counts as a personal best)
 *   keep    it stays off its leaderboard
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
    } else {
      await acceptPractice(uid, held, dailyLeaderboardsConfig);
    }
    await setStatus("accepted");
    // a false positive: don't let it count toward flagging the user
    await Store.forgiveSuspicious(uid);
    return "Attempt accepted";
  }

  if (held.status === "accepted") {
    throw new MonkeyError(
      409,
      "This attempt was already accepted onto the leaderboard",
    );
  }

  if (action === "keep") {
    await setStatus("kept");
    return "Attempt kept off the leaderboard";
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
      return "User banned from this contest's leaderboard";
    }
    await setStatus("banned");
    return "Attempt banned from the leaderboard";
  }

  // unban
  if (held.leaderboard.kind === "contest") {
    await Bans.removeBan(uid, Bans.contestBanKey(held.leaderboard.contestId));
  }
  await setStatus("kept");
  return held.leaderboard.kind === "contest"
    ? "Contest ban lifted (this attempt stays off the leaderboard)"
    : "Ban lifted (this attempt stays off the leaderboard)";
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
  // stored results omit default values (see buildDbResult); PBs need them
  const stored = held.result;
  const result = {
    ...stored,
    language: stored.language ?? "english",
    difficulty: stored.difficulty ?? "normal",
    lazyMode: stored.lazyMode ?? false,
    numbers: stored.numbers ?? false,
    punctuation: stored.punctuation ?? false,
    funbox: stored.funbox ?? [],
    tags: stored.tags ?? [],
  };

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
