import * as ResultDAL from "../../dal/result";
import * as PublicDAL from "../../dal/public";
import {
  isDevEnvironment,
  omit,
  replaceObjectId,
  replaceObjectIds,
} from "../../utils/misc";
import objectHash from "object-hash";
import Logger from "../../utils/logger";
import "dotenv/config";
import { MonkeyResponse } from "../../utils/monkey-response";
import MonkeyError from "../../utils/error";
import { isTestTooShort } from "../../utils/validation";
import {
  implemented as anticheatImplemented,
  validateKeys,
  checkResult as checkWithAnticheat,
  holdAttempt,
  applyDecision as applyAnticheatDecision,
  isFlagged as isAnticheatFlagged,
} from "../../anticheat/index";
import MonkeyStatusCodes from "../../constants/monkey-status-codes";
import {
  incrementResult,
  incrementDailyLeaderboard,
} from "../../utils/prometheus";
import GeorgeQueue from "../../queues/george-queue";
import {
  getDailyLeaderboard,
  getLeaderboardDisplayName,
} from "../../utils/daily-leaderboards";
import AutoRoleList from "../../constants/auto-roles";
import * as UserDAL from "../../dal/user";
import { buildMonkeyMail } from "../../utils/monkey-mail";
import * as WeeklyXpLeaderboard from "../../services/weekly-xp-leaderboard";
import { canFunboxGetPb } from "../../utils/pb";
import { buildDbResult } from "../../utils/result";
import { Configuration } from "@monkeytype/schemas/configuration";
import { addImportantLog, addLog } from "../../dal/logs";
import {
  AddResultRequest,
  AddResultResponse,
  GetLastResultResponse,
  GetResultByIdPath,
  AdminResultsUidPath,
  AdminResultByIdPath,
  GetResultByIdResponse,
  GetResultsQuery,
  GetResultsResponse,
  UpdateResultTagsRequest,
  UpdateResultTagsResponse,
  SetResultHiddenRequest,
  SetResultHiddenResponse,
  SetResultsHiddenRequest,
  SetResultsHiddenResponse,
} from "@monkeytype/contracts/results";
import { ObjectId } from "mongodb";
import { hideResult, unhideResult } from "../../utils/hidden-results";
import {
  putBackOnLeaderboards,
  rejectPendingForHiddenResult,
  takeOffLeaderboards,
} from "../../anticheat/review";
import {
  CompletedEvent,
  KeyStats,
  PostResultResponse,
  ResultHidden,
  XpBreakdown,
} from "@monkeytype/schemas/results";
import {
  isSafeNumber,
  mapRange,
  roundTo2,
  stdDev,
} from "@monkeytype/util/numbers";
import {
  getCurrentDayTimestamp,
  getStartOfDayTimestamp,
} from "@monkeytype/util/date-and-time";
import { MonkeyRequest } from "../types";
import { getFunbox, checkCompatibility } from "@monkeytype/funbox";
import { tryCatch } from "@monkeytype/util/trycatch";
import { getCachedConfiguration } from "../../init/configuration";
import * as ContestDAL from "../../dal/contest";
import { isContestShapedResult } from "./contest-result";

if (anticheatImplemented()) {
  Logger.success("Anticheat service configured");
} else {
  Logger.warning(
    "ANTICHEAT_URL / ANTICHEAT_SECRET not set. Results will not be checked.",
  );
}

export async function getResults(
  req: MonkeyRequest<GetResultsQuery>,
): Promise<GetResultsResponse> {
  const { uid } = req.ctx.decodedToken;
  return new MonkeyResponse(
    "Results retrieved",
    await fetchResults(uid, req.query, req.ctx.configuration, true),
  );
}

/**
 * Admin only: the same results GET /results returns, for any user, plus the
 * results hidden from that user (marked with their hidden field).
 */
export async function getResultsForUserAsAdmin(
  req: MonkeyRequest<GetResultsQuery, undefined, AdminResultsUidPath>,
): Promise<GetResultsResponse> {
  return new MonkeyResponse(
    "Results retrieved",
    await fetchResults(
      req.params.uid,
      req.query,
      req.ctx.configuration,
      false,
      true,
    ),
  );
}

async function fetchResults(
  uid: string,
  query: GetResultsQuery,
  configuration: Configuration,
  log: boolean,
  includeHidden = false,
): Promise<GetResultsResponse["data"]> {
  const premiumFeaturesEnabled = configuration.users.premium.enabled;
  const { onOrAfterTimestamp = NaN, offset = 0 } = query;
  const userHasPremium = await UserDAL.checkIfUserIsPremium(uid);

  const maxLimit =
    premiumFeaturesEnabled && userHasPremium
      ? configuration.results.limits.premiumUser
      : configuration.results.limits.regularUser;

  let limit =
    query.limit ?? Math.min(configuration.results.maxBatchSize, maxLimit);

  //check if premium features are disabled and current call exceeds the limit for regular users
  if (
    userHasPremium &&
    !premiumFeaturesEnabled &&
    limit + offset > configuration.results.limits.regularUser
  ) {
    throw new MonkeyError(503, "Premium feature disabled.");
  }

  if (limit + offset > maxLimit) {
    if (offset < maxLimit) {
      //batch is partly in the allowed ranged. Set the limit to the max allowed and return partly results.
      limit = maxLimit - offset;
    } else {
      throw new MonkeyError(422, `Max results limit of ${maxLimit} exceeded.`);
    }
  }

  const results = await ResultDAL.getResults(uid, {
    onOrAfterTimestamp,
    limit,
    offset,
    includeHidden,
  });
  if (log) {
    void addLog(
      "user_results_requested",
      {
        limit,
        offset,
        onOrAfterTimestamp,
        isPremium: userHasPremium,
      },
      uid,
    );
  }

  return replaceObjectIds(results);
}

export async function getResultById(
  req: MonkeyRequest<undefined, undefined, GetResultByIdPath>,
): Promise<GetResultByIdResponse> {
  const { uid } = req.ctx.decodedToken;
  const { resultId } = req.params;

  const result = await ResultDAL.getResult(uid, resultId);
  return new MonkeyResponse("Result retrieved", replaceObjectId(result));
}

/** Admin only: a single result of any user, including chart data. */
export async function getResultByIdForUserAsAdmin(
  req: MonkeyRequest<undefined, undefined, AdminResultByIdPath>,
): Promise<GetResultByIdResponse> {
  const { uid, resultId } = req.params;

  const result = await ResultDAL.getResult(uid, resultId, true);
  return new MonkeyResponse("Result retrieved", replaceObjectId(result));
}

/**
 * Hides one of the user's results from them, their stats, the site stats and
 * every leaderboard (it stays stored, and admins still see it), or shows it
 * again, including attempts the anticheat review rejected. Hiding a test still
 * waiting for the anticheat review rejects it. Returns the result's mark now.
 * Throws 404 for an unknown result.
 */
async function applyResultHidden(
  uid: string,
  resultId: string,
  hidden: boolean,
  adminUid: string,
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"],
): Promise<ResultHidden | null> {
  const current = await ResultDAL.getResult(uid, resultId, true);
  const id = new ObjectId(resultId);

  if (hidden) {
    const before = await hideResult(uid, id, "admin");
    if (before !== null) {
      await takeOffLeaderboards(uid, before, dailyLeaderboardsConfig);
      void addImportantLog(
        "admin_result_hidden",
        { resultId, wpm: before.wpm, mode: before.mode, mode2: before.mode2 },
        uid,
      );
      void addLog("admin_result_hidden", { uid, resultId }, adminUid);
    }
    // a hidden test still waiting for the anticheat review counts as rejected
    await rejectPendingForHiddenResult(
      uid,
      current,
      adminUid,
      dailyLeaderboardsConfig,
    );
  } else {
    const before = await unhideResult(uid, id);
    if (before !== null) {
      await putBackOnLeaderboards(uid, before);
      void addImportantLog("admin_result_shown", { resultId }, uid);
      void addLog("admin_result_shown", { uid, resultId }, adminUid);
    }
  }

  const after = await ResultDAL.getResult(uid, resultId, true);
  return after.hidden ?? null;
}

/** Admin only: hides one result from the user, or shows it again. */
export async function setResultHiddenAsAdmin(
  req: MonkeyRequest<undefined, SetResultHiddenRequest, AdminResultByIdPath>,
): Promise<SetResultHiddenResponse> {
  const { uid: adminUid } = req.ctx.decodedToken;
  const { uid, resultId } = req.params;
  const { hidden } = req.body;

  const mark = await applyResultHidden(
    uid,
    resultId,
    hidden,
    adminUid,
    req.ctx.configuration.dailyLeaderboards,
  );
  return new MonkeyResponse(hidden ? "Result hidden" : "Result shown again", {
    hidden: mark,
  });
}

/**
 * Admin only: hides several results from the user, or shows them again, in
 * one request. They are handled one after another (each can change the same
 * personal best or contest best), and one failing doesn't stop the rest.
 */
export async function setResultsHiddenAsAdmin(
  req: MonkeyRequest<undefined, SetResultsHiddenRequest, AdminResultsUidPath>,
): Promise<SetResultsHiddenResponse> {
  const { uid: adminUid } = req.ctx.decodedToken;
  const { uid } = req.params;
  const { resultIds, hidden } = req.body;
  const dailyLeaderboardsConfig = req.ctx.configuration.dailyLeaderboards;

  const results: SetResultsHiddenResponse["data"]["results"] = [];
  for (const resultId of new Set(resultIds)) {
    try {
      const mark = await applyResultHidden(
        uid,
        resultId,
        hidden,
        adminUid,
        dailyLeaderboardsConfig,
      );
      results.push({ resultId, hidden: mark });
    } catch (e) {
      if (!(e instanceof MonkeyError)) throw e;
      results.push({ resultId, error: e.message });
    }
  }

  const done = results.filter((it) => it.error === undefined).length;
  return new MonkeyResponse(
    `${done} of ${results.length} results ${hidden ? "hidden" : "shown again"}`,
    { results },
  );
}

export async function getLastResult(
  req: MonkeyRequest,
): Promise<GetLastResultResponse> {
  const { uid } = req.ctx.decodedToken;
  const result = await ResultDAL.getLastResult(uid);
  return new MonkeyResponse("Result retrieved", replaceObjectId(result));
}

export async function deleteAll(req: MonkeyRequest): Promise<MonkeyResponse> {
  const { uid } = req.ctx.decodedToken;

  // results hidden from the user stay: admins keep the record of them
  await ResultDAL.deleteAll(uid, true);
  void addLog("user_results_deleted", "", uid);
  return new MonkeyResponse("All results deleted", null);
}

export async function updateTags(
  req: MonkeyRequest<undefined, UpdateResultTagsRequest>,
): Promise<UpdateResultTagsResponse> {
  const { uid } = req.ctx.decodedToken;
  const { tagIds, resultId } = req.body;

  await ResultDAL.updateTags(uid, resultId, tagIds);
  const result = await ResultDAL.getResult(uid, resultId);

  if (!result.difficulty) {
    result.difficulty = "normal";
  }
  if (!(result.language ?? "")) {
    result.language = "english";
  }
  if (result.funbox === undefined) {
    result.funbox = [];
  }
  if (!result.lazyMode) {
    result.lazyMode = false;
  }
  if (!result.punctuation) {
    result.punctuation = false;
  }
  if (!result.numbers) {
    result.numbers = false;
  }

  const user = await UserDAL.getPartialUser(uid, "update tags", ["tags"]);
  const tagPbs = await UserDAL.checkIfTagPb(uid, user, result);
  return new MonkeyResponse("Result tags updated", {
    tagPbs,
  });
}

export async function addResult(
  req: MonkeyRequest<undefined, AddResultRequest>,
): Promise<AddResultResponse> {
  const { uid } = req.ctx.decodedToken;

  const user = await UserDAL.getUser(uid, "add result");

  if (user.needsToChangeName) {
    throw new MonkeyError(
      403,
      "Please change your name before submitting a result",
    );
  }

  const completedEvent = req.body.result;
  completedEvent.uid = uid;

  if (isContestShapedResult(completedEvent)) {
    const todaysContest = await ContestDAL.getTodaysContest();
    if (todaysContest !== null) {
      throw new MonkeyError(
        400,
        "Contest results must be submitted from the contest page",
      );
    }
  }

  if (isTestTooShort(completedEvent)) {
    const status = MonkeyStatusCodes.TEST_TOO_SHORT;
    throw new MonkeyError(status.code, status.message);
  }

  if (user.lbOptOut !== true && completedEvent.acc < 75) {
    throw new MonkeyError(400, "Accuracy too low");
  }

  const resulthash = completedEvent.hash;
  if (req.ctx.configuration.results.objectHashCheckEnabled) {
    const objectToHash = omit(completedEvent, ["hash"]);
    const serverhash = objectHash(objectToHash);
    if (serverhash !== resulthash) {
      void addLog(
        "incorrect_result_hash",
        {
          serverhash,
          resulthash,
          result: completedEvent,
        },
        uid,
      );
      const status = MonkeyStatusCodes.RESULT_HASH_INVALID;
      throw new MonkeyError(status.code, "Incorrect result hash");
    }
  } else {
    Logger.warning("Object hash check is disabled, skipping hash check");
  }

  if (completedEvent.funbox.length !== new Set(completedEvent.funbox).size) {
    throw new MonkeyError(400, "Duplicate funboxes");
  }

  if (!checkCompatibility(completedEvent.funbox)) {
    throw new MonkeyError(400, "Impossible funbox combination");
  }

  let keySpacingStats: KeyStats | undefined = undefined;
  if (
    completedEvent.keySpacing !== "toolong" &&
    completedEvent.keySpacing.length > 0
  ) {
    keySpacingStats = {
      average:
        completedEvent.keySpacing.reduce(
          (previous, current) => (current += previous),
        ) / completedEvent.keySpacing.length,
      sd: stdDev(completedEvent.keySpacing),
    };
  }

  let keyDurationStats: KeyStats | undefined = undefined;
  if (
    completedEvent.keyDuration !== "toolong" &&
    completedEvent.keyDuration.length > 0
  ) {
    keyDurationStats = {
      average:
        completedEvent.keyDuration.reduce(
          (previous, current) => (current += previous),
        ) / completedEvent.keyDuration.length,
      sd: stdDev(completedEvent.keyDuration),
    };
  }

  if (user.suspicious && completedEvent.testDuration <= 120) {
    await addImportantLog("suspicious_user_result", completedEvent, uid);
  }

  if (
    completedEvent.mode === "time" &&
    (completedEvent.mode2 === "60" || completedEvent.mode2 === "15") &&
    completedEvent.wpm > 250 &&
    user.lbOptOut !== true
  ) {
    await addImportantLog("highwpm_user_result", completedEvent, uid);
  }

  const anticheatDecision = await checkWithAnticheat(completedEvent, user);
  if (anticheatDecision?.valid === false) {
    const status = MonkeyStatusCodes.RESULT_DATA_INVALID;
    throw new MonkeyError(status.code, "Result data doesn't make sense");
  }

  //dont use - result timestamp is unreliable, can be changed by system time and stuff
  // if (result.timestamp > Math.round(Date.now() / 1000) * 1000 + 10) {
  //   log(
  //     "time_traveler",
  //     {
  //       resultTimestamp: result.timestamp,
  //       serverTimestamp: Math.round(Date.now() / 1000) * 1000 + 10,
  //     },
  //     uid
  //   );
  //   return res.status(400).json({ message: "Time traveler detected" });

  const { data: lastResultTimestamp } = await tryCatch(
    ResultDAL.getLastResultTimestamp(uid),
  );

  //convert result test duration to miliseconds
  completedEvent.timestamp = Math.floor(Date.now() / 1000) * 1000;

  //check if now is earlier than last result plus duration (-1 second as a buffer)
  const testDurationMilis = completedEvent.testDuration * 1000;
  const incompleteTestsMilis = completedEvent.incompleteTestSeconds * 1000;
  const earliestPossible =
    (lastResultTimestamp ?? 0) + testDurationMilis + incompleteTestsMilis;
  const nowNoMilis = Math.floor(Date.now() / 1000) * 1000;
  if (
    isSafeNumber(lastResultTimestamp) &&
    nowNoMilis < earliestPossible - 1000
  ) {
    void addLog(
      "invalid_result_spacing",
      {
        lastTimestamp: lastResultTimestamp,
        earliestPossible,
        now: nowNoMilis,
        testDuration: testDurationMilis,
        difference: nowNoMilis - earliestPossible,
      },
      uid,
    );
    const status = MonkeyStatusCodes.RESULT_SPACING_INVALID;
    throw new MonkeyError(status.code, "Invalid result spacing");
  }

  //check keyspacing and duration here for bots
  if (
    completedEvent.mode === "time" &&
    completedEvent.wpm > 130 &&
    completedEvent.testDuration < 122 &&
    (user.verified === false || user.verified === undefined) &&
    user.lbOptOut !== true
  ) {
    if (!keySpacingStats || !keyDurationStats) {
      const status = MonkeyStatusCodes.MISSING_KEY_DATA;
      throw new MonkeyError(status.code, "Missing key data");
    }
    if (completedEvent.keyOverlap === undefined) {
      throw new MonkeyError(400, "Old key data format");
    }
    if (anticheatImplemented()) {
      if (
        !validateKeys(completedEvent, keySpacingStats, keyDurationStats, uid)
      ) {
        //autoban
        const autoBanConfig = req.ctx.configuration.users.autoBan;
        if (autoBanConfig.enabled) {
          const didUserGetBanned = await UserDAL.recordAutoBanEvent(
            uid,
            autoBanConfig.maxCount,
            autoBanConfig.maxHours,
          );
          if (didUserGetBanned) {
            const mail = buildMonkeyMail({
              subject: "Banned",
              body: "Your account has been automatically banned for triggering the anticheat system. If you believe this is a mistake, please contact support.",
            });
            await UserDAL.addToInbox(
              uid,
              [mail],
              req.ctx.configuration.users.inbox,
            );
            user.banned = true;
          }
        }
        const status = MonkeyStatusCodes.BOT_DETECTED;
        throw new MonkeyError(status.code, "Possible bot detected");
      }
    } else {
      Logger.warning(
        "No anticheat module found. Key data will not be validated.",
      );
    }
  }

  if (req.ctx.configuration.users.lastHashesCheck.enabled) {
    let lastHashes = user.lastReultHashes ?? [];
    if (lastHashes.includes(resulthash)) {
      void addLog(
        "duplicate_result",
        {
          lastHashes,
          resulthash,
          result: completedEvent,
        },
        uid,
      );
      const status = MonkeyStatusCodes.DUPLICATE_RESULT;
      throw new MonkeyError(status.code, "Duplicate result");
    } else {
      lastHashes.unshift(resulthash);
      const maxHashes = req.ctx.configuration.users.lastHashesCheck.maxHashes;
      if (lastHashes.length > maxHashes) {
        lastHashes = lastHashes.slice(0, maxHashes);
      }
      await UserDAL.updateLastHashes(uid, lastHashes);
    }
  }

  // may flag the user, which keeps them off the leaderboards below (the
  // result itself is still saved). A suspicious attempt is held: saved to
  // the history, but no personal best or daily leaderboard until an admin
  // accepts it (see anticheat/review.ts)
  const anticheat = await applyAnticheatDecision({
    decision: anticheatDecision,
    event: completedEvent,
    user,
    source: "practice",
    dailyLeaderboardsConfig: req.ctx.configuration.dailyLeaderboards,
  });

  if (keyDurationStats) {
    keyDurationStats.average = roundTo2(keyDurationStats.average);
    keyDurationStats.sd = roundTo2(keyDurationStats.sd);
  }
  if (keySpacingStats) {
    keySpacingStats.average = roundTo2(keySpacingStats.average);
    keySpacingStats.sd = roundTo2(keySpacingStats.sd);
  }

  const held = anticheat.hold && anticheat.evidenceId !== null;

  let isPb = false;
  let tagPbs: string[] = [];

  if (!completedEvent.bailedOut && !held) {
    [isPb, tagPbs] = await Promise.all([
      UserDAL.checkIfPb(uid, user, completedEvent),
      UserDAL.checkIfTagPb(uid, user, completedEvent),
    ]);
  }

  if (completedEvent.mode === "time" && completedEvent.mode2 === "60") {
    void UserDAL.incrementBananas(uid, completedEvent.wpm);
    if (
      isPb &&
      user.discordId !== undefined &&
      user.discordId !== "" &&
      user.lbOptOut !== true
    ) {
      void GeorgeQueue.updateDiscordRole(user.discordId, completedEvent.wpm);
    }
  }

  if (
    completedEvent.challenge !== null &&
    completedEvent.challenge !== undefined &&
    AutoRoleList.includes(completedEvent.challenge) &&
    user.discordId !== undefined &&
    user.discordId !== ""
  ) {
    void GeorgeQueue.awardChallenge(user.discordId, completedEvent.challenge);
  } else {
    delete completedEvent.challenge;
  }

  const afk = completedEvent.afkDuration ?? 0;
  const totalDurationTypedSeconds =
    completedEvent.testDuration + completedEvent.incompleteTestSeconds - afk;
  void UserDAL.updateTypingStats(
    uid,
    completedEvent.restartCount,
    totalDurationTypedSeconds,
  );
  void PublicDAL.updateStats(
    completedEvent.restartCount,
    totalDurationTypedSeconds,
  );

  const dailyLeaderboardsConfig = req.ctx.configuration.dailyLeaderboards;
  const dailyLeaderboard = getDailyLeaderboard(
    completedEvent.language,
    completedEvent.mode,
    completedEvent.mode2,
    dailyLeaderboardsConfig,
  );

  let dailyLeaderboardRank = -1;

  const stopOnLetterTriggered =
    completedEvent.stopOnLetter && completedEvent.acc < 100;

  const minTimeTyping = (await getCachedConfiguration(true)).leaderboards
    .minTimeTyping;

  const userEligibleForLeaderboard =
    user.banned !== true &&
    user.lbOptOut !== true &&
    !isAnticheatFlagged(user) &&
    (isDevEnvironment() || (user.timeTyping ?? 0) > minTimeTyping);

  const validResultCriteria =
    canFunboxGetPb(completedEvent) &&
    !completedEvent.bailedOut &&
    userEligibleForLeaderboard &&
    !stopOnLetterTriggered;

  const selectedBadgeId = user.inventory?.badges?.find((b) => b.selected)?.id;
  const isPremium =
    (await UserDAL.checkIfUserIsPremium(user.uid, user)) || undefined;

  if (dailyLeaderboard && validResultCriteria && !held) {
    const leaderboardName = getLeaderboardDisplayName(user);
    incrementDailyLeaderboard(
      completedEvent.mode,
      completedEvent.mode2,
      completedEvent.language,
    );
    dailyLeaderboardRank = await dailyLeaderboard.addResult(
      {
        name: leaderboardName,
        firstName: user.firstName,
        lastName: user.lastName,
        geocode: user.geocode,
        wpm: completedEvent.wpm,
        raw: completedEvent.rawWpm,
        acc: completedEvent.acc,
        consistency: completedEvent.consistency,
        timestamp: completedEvent.timestamp,
        uid,
        discordAvatar: user.discordAvatar,
        discordId: user.discordId,
        badgeId: selectedBadgeId,
        isPremium,
      },
      dailyLeaderboardsConfig,
    );
    if (
      dailyLeaderboardRank >= 1 &&
      dailyLeaderboardRank <= 10 &&
      completedEvent.testDuration <= 120
    ) {
      const now = Date.now();
      const reset = getCurrentDayTimestamp();
      const limit = 6 * 60 * 60 * 1000;
      if (now - reset >= limit) {
        await addLog("daily_leaderboard_top_10_result", completedEvent, uid);
      }
    }
  }

  const streak = await UserDAL.updateStreak(uid, completedEvent.timestamp);
  const badgeWaitingInInbox = (
    user.inbox?.flatMap((i) =>
      (i.rewards ?? []).map((r) => (r.type === "badge" ? r.item.id : null)),
    ) ?? []
  ).includes(14);

  const shouldGetBadge =
    streak >= 365 &&
    user.inventory?.badges?.find((b) => b.id === 14) === undefined &&
    !badgeWaitingInInbox;

  if (shouldGetBadge) {
    const mail = buildMonkeyMail({
      subject: "Badge",
      body: "Congratulations for reaching a 365 day streak! You have been awarded a special badge. Now, go touch some grass.",
      rewards: [
        {
          type: "badge",
          item: {
            id: 14,
          },
        },
      ],
    });
    await UserDAL.addToInbox(uid, [mail], req.ctx.configuration.users.inbox);
  }

  const xpGained = await calculateXp(
    completedEvent,
    req.ctx.configuration.users.xp,
    lastResultTimestamp,
    user.xp ?? 0,
    streak,
  );

  if (xpGained.xp < 0) {
    throw new MonkeyError(
      500,
      "Calculated XP is negative",
      JSON.stringify({
        xpGained,
        result: completedEvent,
      }),
      uid,
    );
  }

  const weeklyXpLeaderboardConfig = req.ctx.configuration.leaderboards.weeklyXp;
  let weeklyXpLeaderboardRank = -1;

  const weeklyXpLeaderboard = WeeklyXpLeaderboard.get(
    weeklyXpLeaderboardConfig,
  );
  if (userEligibleForLeaderboard && xpGained.xp > 0 && weeklyXpLeaderboard) {
    const leaderboardName = getLeaderboardDisplayName(user);
    weeklyXpLeaderboardRank = await weeklyXpLeaderboard.addResult(
      weeklyXpLeaderboardConfig,
      {
        entry: {
          uid,
          name: leaderboardName,
          firstName: user.firstName,
          lastName: user.lastName,
          geocode: user.geocode,
          discordAvatar: user.discordAvatar,
          discordId: user.discordId,
          badgeId: selectedBadgeId,
          lastActivityTimestamp: Date.now(),
          isPremium,
          timeTypedSeconds: totalDurationTypedSeconds,
        },
        xpGained: xpGained.xp,
      },
    );
  }

  const dbresult = buildDbResult(completedEvent, user.name, isPb);
  if (keySpacingStats !== undefined) {
    dbresult.keySpacingStats = keySpacingStats;
  }
  if (keyDurationStats !== undefined) {
    dbresult.keyDurationStats = keyDurationStats;
  }

  const addedResult = await ResultDAL.addResult(uid, dbresult);

  if (held && anticheat.evidenceId !== null) {
    await holdAttempt(anticheat.evidenceId, {
      leaderboard: {
        kind: "practice",
        language: completedEvent.language,
        mode: completedEvent.mode,
        mode2: completedEvent.mode2,
      },
      result: dbresult,
      resultId: addedResult.insertedId.toHexString(),
      dayTimestamp: getCurrentDayTimestamp(),
      pbEligible:
        !completedEvent.bailedOut &&
        canFunboxGetPb(completedEvent) &&
        !stopOnLetterTriggered,
      dailyEligible: dailyLeaderboard !== null && validResultCriteria,
    });
  }

  await UserDAL.incrementXp(uid, xpGained.xp);
  await UserDAL.incrementTestActivity(user, completedEvent.timestamp);

  if (isPb) {
    void addLog(
      "user_new_pb",
      `${completedEvent.mode + " " + completedEvent.mode2} ${
        completedEvent.wpm
      } ${completedEvent.acc}% ${completedEvent.rawWpm} ${
        completedEvent.consistency
      }% (${addedResult.insertedId})`,
      uid,
    );
  }

  const data: PostResultResponse = {
    isPb,
    ...(held ? { underReview: true } : {}),
    tagPbs,
    insertedId: addedResult.insertedId.toHexString(),
    xp: xpGained.xp,
    dailyXpBonus: xpGained.dailyBonus ?? false,
    xpBreakdown: xpGained.breakdown ?? {},
    streak,
  };

  if (dailyLeaderboardRank !== -1) {
    data.dailyLeaderboardRank = dailyLeaderboardRank;
  }

  if (weeklyXpLeaderboardRank !== -1) {
    data.weeklyXpLeaderboardRank = weeklyXpLeaderboardRank;
  }

  incrementResult(completedEvent, dbresult.isPb);

  return new MonkeyResponse("Result saved", data);
}

type XpResult = {
  xp: number;
  dailyBonus?: boolean;
  breakdown?: XpBreakdown;
};

async function calculateXp(
  result: CompletedEvent,
  xpConfiguration: Configuration["users"]["xp"],
  lastResultTimestamp: number | null,
  currentTotalXp: number,
  streak: number,
): Promise<XpResult> {
  const {
    mode,
    acc,
    testDuration,
    incompleteTestSeconds,
    incompleteTests,
    afkDuration,
    charStats,
    punctuation,
    numbers,
    funbox: resultFunboxes,
  } = result;

  const {
    enabled,
    gainMultiplier,
    maxDailyBonus,
    minDailyBonus,
    funboxBonus: funboxBonusConfiguration,
  } = xpConfiguration;

  if (mode === "zen" || !enabled) {
    return {
      xp: 0,
    };
  }

  const breakdown: XpBreakdown = {};

  const baseXp = Math.round((testDuration - afkDuration) * 2);
  breakdown.base = baseXp;

  let modifier = 1;

  const correctedEverything = charStats
    .slice(1)
    .every((charStat: number) => charStat === 0);

  if (acc === 100) {
    modifier += 0.5;
    breakdown.fullAccuracy = Math.round(baseXp * 0.5);
  } else if (correctedEverything) {
    // corrected everything bonus
    modifier += 0.25;
    breakdown["corrected"] = Math.round(baseXp * 0.25);
  }

  if (mode === "quote") {
    // real sentences bonus
    modifier += 0.5;
    breakdown.quote = Math.round(baseXp * 0.5);
  } else {
    // punctuation bonus
    if (punctuation) {
      modifier += 0.4;
      breakdown.punctuation = Math.round(baseXp * 0.4);
    }
    if (numbers) {
      modifier += 0.1;
      breakdown.numbers = Math.round(baseXp * 0.1);
    }
  }

  if (funboxBonusConfiguration > 0 && resultFunboxes.length !== 0) {
    const funboxModifier = resultFunboxes.reduce((sum, funboxName) => {
      const funbox = getFunbox(funboxName);
      const difficultyLevel = funbox?.difficultyLevel ?? 0;
      return sum + Math.max(difficultyLevel * funboxBonusConfiguration, 0);
    }, 0);

    if (funboxModifier > 0) {
      modifier += funboxModifier;
      breakdown.funbox = Math.round(baseXp * funboxModifier);
    }
  }

  if (xpConfiguration.streak.enabled) {
    const streakModifier = parseFloat(
      mapRange(
        streak,
        0,
        xpConfiguration.streak.maxStreakDays,
        0,
        xpConfiguration.streak.maxStreakMultiplier,
        true,
      ).toFixed(1),
    );

    if (streakModifier > 0) {
      modifier += streakModifier;
      breakdown.streak = Math.round(baseXp * streakModifier);
    }
  }

  let incompleteXp = 0;
  if (incompleteTests !== undefined && incompleteTests.length > 0) {
    incompleteTests.forEach((it: { acc: number; seconds: number }) => {
      let modifier = (it.acc - 50) / 50;
      if (modifier < 0) modifier = 0;
      incompleteXp += Math.round(it.seconds * modifier);
    });
    breakdown.incomplete = incompleteXp;
  } else if (incompleteTestSeconds && incompleteTestSeconds > 0) {
    incompleteXp = Math.round(incompleteTestSeconds);
    breakdown.incomplete = incompleteXp;
  }

  const accuracyModifier = (acc - 50) / 50;

  let dailyBonus = 0;
  if (isSafeNumber(lastResultTimestamp)) {
    const lastResultDay = getStartOfDayTimestamp(lastResultTimestamp);
    const today = getCurrentDayTimestamp();
    if (lastResultDay !== today) {
      const proportionalXp = Math.round(currentTotalXp * 0.05);
      dailyBonus = Math.max(
        Math.min(maxDailyBonus, proportionalXp),
        minDailyBonus,
      );
      breakdown.daily = dailyBonus;
    }
  }

  const xpWithModifiers = Math.round(baseXp * modifier);

  const xpAfterAccuracy = Math.round(xpWithModifiers * accuracyModifier);
  breakdown.accPenalty = xpWithModifiers - xpAfterAccuracy;

  const totalXp =
    Math.round((xpAfterAccuracy + incompleteXp) * gainMultiplier) + dailyBonus;

  if (gainMultiplier > 1) {
    // breakdown.push([
    //   "configMultiplier",
    //   Math.round((xpAfterAccuracy + incompleteXp) * (gainMultiplier - 1)),
    // ]);
    breakdown.configMultiplier = gainMultiplier;
  }

  const isAwardingDailyBonus = dailyBonus > 0;

  return {
    xp: totalXp,
    dailyBonus: isAwardingDailyBonus,
    breakdown,
  };
}
