import objectHash from "object-hash";
import {
  AddContestResultRequest,
  AddContestResultResponse,
  GetContestBestResultResponse,
  GetContestLeaderboardParams,
  GetContestLeaderboardQuery,
  GetContestLeaderboardResponse,
} from "@monkeytype/contracts/contests";
import {
  CompletedEvent,
  KeyStats,
  ResultContest,
} from "@monkeytype/schemas/results";
import { ObjectId } from "mongodb";
import { isSafeNumber, roundTo2, stdDev } from "@monkeytype/util/numbers";
import { checkCompatibility } from "@monkeytype/funbox";
import { tryCatch } from "@monkeytype/util/trycatch";
import {
  implemented as anticheatImplemented,
  applyDecision as applyAnticheatDecision,
  checkResult as checkWithAnticheat,
  holdAttempt,
  validateKeys,
  type AppliedDecision,
} from "../../anticheat/index";
import MonkeyStatusCodes from "../../constants/monkey-status-codes";
import { isAdmin } from "../../dal/admin-uids";
import * as ContestDAL from "../../dal/contest";
import * as ContestRegistrationDAL from "../../dal/contest-registration";
import * as ContestResultDAL from "../../dal/contest-result";
import * as ResultDAL from "../../dal/result";
import {
  resolveRankFilterTarget,
  resolveRankSortOptions,
} from "../../utils/geocode-rank-scope";
import { addLog } from "../../dal/logs";
import * as UserDAL from "../../dal/user";
import * as PublicDAL from "../../dal/public";
import { omit } from "../../utils/misc";
import MonkeyError from "../../utils/error";
import { MonkeyResponse } from "../../utils/monkey-response";
import { buildDbResult } from "../../utils/result";
import {
  toContestResultSummary,
  validateContestCompletedEvent,
} from "../../utils/contest-result";
import { isTestTooShort } from "../../utils/validation";
import { MonkeyRequest } from "../types";

export function isContestShapedResult(completedEvent: CompletedEvent): boolean {
  return (
    completedEvent.mode === "time" &&
    completedEvent.mode2 === "60" &&
    !completedEvent.punctuation &&
    !completedEvent.numbers &&
    completedEvent.funbox.length === 0
  );
}

async function validateContestResultSubmission<TParams>(
  req: MonkeyRequest<undefined, AddContestResultRequest, TParams>,
  completedEvent: CompletedEvent,
  uid: string,
  contestId: string,
): Promise<{
  keySpacingStats?: KeyStats;
  keyDurationStats?: KeyStats;
  anticheat: AppliedDecision;
}> {
  const user = await UserDAL.getUser(uid, "add contest result");

  if (user.needsToChangeName) {
    throw new MonkeyError(
      403,
      "Please change your name before submitting a contest result",
    );
  }

  validateContestCompletedEvent(completedEvent);

  if (isTestTooShort(completedEvent)) {
    const status = MonkeyStatusCodes.TEST_TOO_SHORT;
    throw new MonkeyError(status.code, status.message);
  }

  if (user.lbOptOut !== true && completedEvent.acc < 75) {
    throw new MonkeyError(400, "Accuracy too low");
  }

  const resulthash = completedEvent.hash;
  if (req.ctx.configuration.results.objectHashCheckEnabled) {
    const serverhash = objectHash(omit(completedEvent, ["hash"]));
    if (serverhash !== resulthash) {
      const status = MonkeyStatusCodes.RESULT_HASH_INVALID;
      throw new MonkeyError(status.code, "Incorrect result hash");
    }
  }

  if (!checkCompatibility(completedEvent.funbox)) {
    throw new MonkeyError(400, "Impossible funbox combination");
  }

  let keySpacingStats: KeyStats | undefined;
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

  let keyDurationStats: KeyStats | undefined;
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

  const anticheatDecision = await checkWithAnticheat(completedEvent, user);
  if (anticheatDecision?.valid === false) {
    const status = MonkeyStatusCodes.RESULT_DATA_INVALID;
    throw new MonkeyError(status.code, "Result data doesn't make sense");
  }

  const { data: lastResultTimestamp } = await tryCatch(
    ContestResultDAL.getLastContestResultTimestamp(uid, contestId),
  );

  completedEvent.timestamp = Math.floor(Date.now() / 1000) * 1000;

  const testDurationMilis = completedEvent.testDuration * 1000;
  const incompleteTestsMilis = completedEvent.incompleteTestSeconds * 1000;
  const earliestPossible =
    (lastResultTimestamp ?? 0) + testDurationMilis + incompleteTestsMilis;
  const nowNoMilis = Math.floor(Date.now() / 1000) * 1000;
  if (
    isSafeNumber(lastResultTimestamp) &&
    nowNoMilis < earliestPossible - 1000
  ) {
    const status = MonkeyStatusCodes.RESULT_SPACING_INVALID;
    throw new MonkeyError(status.code, "Invalid result spacing");
  }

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
        const status = MonkeyStatusCodes.BOT_DETECTED;
        throw new MonkeyError(status.code, "Possible bot detected");
      }
    }
  }

  // flagged users' contest results are still saved, but hidden from the
  // contest leaderboard (see getContestLeaderboard); suspicious attempts are
  // held for review (see saveContestResult)
  const anticheat = await applyAnticheatDecision({
    decision: anticheatDecision,
    event: completedEvent,
    user,
    source: "contest",
    contestId,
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

  return { keySpacingStats, keyDurationStats, anticheat };
}

/** A contest test lasts 60s, so an honest user never submits faster. */
export const CONTEST_SUBMISSION_COOLDOWN_MS = 50 * 1000;

/**
 * When each user last submitted a contest result. Kept in memory so spam is
 * turned away before it costs any database work; independent of the global
 * rate limiter switch (see RATE_LIMITING_DISABLED).
 */
const lastSubmissionAt = new Map<string, number>();

function pruneSubmissionCooldowns(now: number): void {
  for (const [uid, at] of lastSubmissionAt) {
    if (now - at >= CONTEST_SUBMISSION_COOLDOWN_MS) {
      lastSubmissionAt.delete(uid);
    }
  }
}

setInterval(
  () => pruneSubmissionCooldowns(Date.now()),
  CONTEST_SUBMISSION_COOLDOWN_MS,
).unref();

/** Allows one contest submission per user every 50 seconds. */
export function enforceContestSubmissionCooldown(
  uid: string,
  now = Date.now(),
): void {
  const last = lastSubmissionAt.get(uid);
  if (last !== undefined && now - last < CONTEST_SUBMISSION_COOLDOWN_MS) {
    const waitSeconds = Math.ceil(
      (CONTEST_SUBMISSION_COOLDOWN_MS - (now - last)) / 1000,
    );
    throw new MonkeyError(
      429,
      `You can submit one contest test every ${CONTEST_SUBMISSION_COOLDOWN_MS / 1000} seconds, try again in ${waitSeconds}s`,
    );
  }
  lastSubmissionAt.set(uid, now);
}

//visible for testing
export function resetContestSubmissionCooldowns(): void {
  lastSubmissionAt.clear();
}

export async function saveContestResult<TParams>(
  req: MonkeyRequest<undefined, AddContestResultRequest, TParams>,
  contest: ResultContest,
): Promise<AddContestResultResponse> {
  const contestId = contest.id;
  const { uid } = req.ctx.decodedToken;
  enforceContestSubmissionCooldown(uid);
  const completedEvent = req.body.result;
  completedEvent.uid = uid;

  const { anticheat } = await validateContestResultSubmission(
    req,
    completedEvent,
    uid,
    contestId,
  );

  const user = await UserDAL.getUser(uid, "add contest result");
  const dbresult = buildDbResult(completedEvent, user.name, false);

  // contest tests count toward the user's and the site's typing totals,
  // the same as practice tests
  const typedSeconds =
    completedEvent.testDuration +
    completedEvent.incompleteTestSeconds -
    (completedEvent.afkDuration ?? 0);
  void UserDAL.updateTypingStats(
    uid,
    completedEvent.restartCount,
    typedSeconds,
  );
  void PublicDAL.updateStats(completedEvent.restartCount, typedSeconds);

  // every attempt also goes into the user's test history; the contest
  // collection only keeps the best one
  const { error: historyError } = await tryCatch(
    (async () =>
      ResultDAL.getResultCollection().insertOne({
        ...dbresult,
        _id: new ObjectId(),
        contest,
      }))(),
  );
  if (historyError) {
    void addLog(
      "contest_result_history_failed",
      { contestId, error: String(historyError) },
      uid,
    );
  }

  if (anticheat.hold && anticheat.evidenceId !== null) {
    // off the leaderboard until an admin accepts it; the earlier best stays
    await holdAttempt(anticheat.evidenceId, {
      leaderboard: { kind: "contest", contestId },
      result: dbresult,
    });
    const best = await ContestResultDAL.getBestContestResult(uid, contestId);
    void addLog("contest_result_held", { contestId, wpm: dbresult.wpm }, uid);
    return new MonkeyResponse("Contest result held for review", {
      insertedId: anticheat.evidenceId.toHexString(),
      improved: false,
      best: best === null ? null : toContestResultSummary(best),
      underReview: true,
    });
  }

  const upserted = await ContestResultDAL.upsertBestContestResult(
    uid,
    contestId,
    dbresult,
  );

  void addLog(
    "contest_result_saved",
    {
      contestId,
      improved: upserted.improved,
      wpm: upserted.best.wpm,
    },
    uid,
  );

  return new MonkeyResponse("Contest result saved", {
    insertedId: upserted.insertedId.toHexString(),
    improved: upserted.improved,
    best: upserted.best,
  });
}

export async function addTodayContestResult(
  req: MonkeyRequest<undefined, AddContestResultRequest>,
): Promise<AddContestResultResponse> {
  const contest = await ContestDAL.requireTodaysContest();
  // a contest runs until 23:59:59 UTC of its day, as its countdown shows
  if (Date.now() >= ContestDAL.getContestEndMs(contest.date)) {
    throw new MonkeyError(403, "This contest has ended");
  }
  const contestId = contest._id.toHexString();
  const response = await saveContestResult(req, {
    kind: "contest",
    id: contestId,
    title: contest.title,
  });

  // on the contest day anyone may join without registering first; joining
  // (a run the server accepted) counts them as registered. The upsert keeps
  // the original registeredAt of users who registered ahead of time.
  const uid = req.ctx.decodedToken.uid;
  const { error: registrationError } = await tryCatch(
    ContestRegistrationDAL.register(contestId, uid),
  );
  if (registrationError) {
    void addLog(
      "contest_auto_registration_failed",
      { contestId, error: String(registrationError) },
      uid,
    );
  }

  return response;
}

export async function getTodayContestBestResult(
  req: MonkeyRequest,
): Promise<GetContestBestResultResponse> {
  const contest = await ContestDAL.requireTodaysContest();
  return await getBestResultForContest(
    req.ctx.decodedToken.uid,
    contest._id.toHexString(),
  );
}

export async function getBestResultForContest(
  uid: string,
  contestId: string,
): Promise<GetContestBestResultResponse> {
  const best = await ContestResultDAL.getBestContestResult(uid, contestId);
  if (best === null) {
    return new MonkeyResponse("No contest result yet", null);
  }

  return new MonkeyResponse(
    "Contest best result retrieved",
    toContestResultSummary(best),
  );
}

export async function getContestLeaderboard(
  req: MonkeyRequest<
    GetContestLeaderboardQuery,
    undefined,
    GetContestLeaderboardParams
  >,
): Promise<GetContestLeaderboardResponse> {
  const contest = await ContestDAL.requireContest(req.params.contestId);
  return await getLeaderboardForContest(req, contest);
}

export async function getLeaderboardForContest(
  req: MonkeyRequest<
    GetContestLeaderboardQuery,
    undefined,
    GetContestLeaderboardParams
  >,
  contest: { leaderboardPublic: boolean },
  // who may still see it while it is private
  canSeePrivate: (uid: string) => Promise<boolean> = isAdmin,
): Promise<GetContestLeaderboardResponse> {
  const { contestId } = req.params;
  const {
    page,
    pageSize,
    rankScope,
    regionFilter,
    sectionFilter,
    rankSortBy,
    rankSortDirection,
  } = req.query;

  if (!contest.leaderboardPublic) {
    const uid = req.ctx.decodedToken.uid;
    const requesterIsAdmin = uid !== "" && (await canSeePrivate(uid));
    if (!requesterIsAdmin) {
      throw new MonkeyError(403, "Contest leaderboard is not public");
    }
  }

  const rankFilter = resolveRankFilterTarget({
    rankScope,
    regionFilter,
    sectionFilter,
  });
  const rankSort = resolveRankSortOptions({ rankSortBy, rankSortDirection });

  const leaderboard = await ContestResultDAL.getContestLeaderboard(
    contestId,
    page,
    pageSize,
    rankFilter,
    rankSort,
  );

  return new MonkeyResponse("Contest leaderboard retrieved", {
    count: leaderboard.count,
    entries: leaderboard.entries,
    pageSize,
  });
}
