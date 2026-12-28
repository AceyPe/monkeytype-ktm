import { Collection, ObjectId } from "mongodb";
import { CompletedEvent, Replay } from "@monkeytype/schemas/results";
import * as db from "../init/db";
import { getUsersCollection } from "../dal/user";
import type { DBResult } from "../utils/result";
import { getPublicDisplayName } from "../utils/user-email";
import {
  AnticheatDecision,
  DBUserAnticheat,
  HeldLeaderboard,
  ResultSource,
  REJECTED_STATUSES,
  ReviewStatus,
} from "./types";

/** What a held attempt needs to go on its leaderboard once accepted. */
export type HeldAttempt = {
  status: ReviewStatus;
  leaderboard: HeldLeaderboard;
  /** the result as it would have been saved */
  result: DBResult;
  /** practice: the stored result, and the day its daily leaderboard belongs to */
  resultId?: string;
  dayTimestamp?: number;
  /** practice: could count as a personal best / daily entry when submitted */
  pbEligible?: boolean;
  dailyEligible?: boolean;
  reviewedBy?: string;
  reviewedAt?: number;
};

/** One non-clean result, kept with its raw key data so an admin can review it. */
export type DBAnticheatEvidence = {
  _id: ObjectId;
  uid: string;
  timestamp: number;
  source: ResultSource;
  contestId?: string;
  verdict: AnticheatDecision["verdict"];
  signals: AnticheatDecision["signals"];
  metrics?: AnticheatDecision["metrics"];
  wpm: number;
  rawWpm: number;
  acc: number;
  mode: string;
  mode2: string;
  testDuration: number;
  keySpacing: CompletedEvent["keySpacing"];
  keyDuration: CompletedEvent["keyDuration"];
  keyCodes: CompletedEvent["keyCodes"];
  /** set when the attempt is held off its leaderboard for review */
  review?: HeldAttempt;
  hasReplay?: boolean;
  replay?: Replay;
};

const getEvidenceCollection = (): Collection<DBAnticheatEvidence> =>
  db.collection<DBAnticheatEvidence>("anticheat-evidence");

let indexesEnsured = false;
async function ensureIndexes(): Promise<void> {
  if (indexesEnsured) return;
  indexesEnsured = true;
  await getEvidenceCollection().createIndex({ uid: 1, timestamp: -1 });
  await getEvidenceCollection().createIndex({ timestamp: -1 });
  await getEvidenceCollection().createIndex({
    "review.status": 1,
    timestamp: -1,
  });
}

export async function saveEvidence(
  event: CompletedEvent,
  report: AnticheatDecision,
  source: ResultSource,
  contestId: string | undefined,
): Promise<ObjectId> {
  await ensureIndexes();
  const _id = new ObjectId();
  await getEvidenceCollection().insertOne({
    _id,
    uid: event.uid,
    timestamp: Date.now(),
    source,
    ...(contestId !== undefined ? { contestId } : {}),
    verdict: report.verdict,
    signals: report.signals,
    metrics: report.metrics ?? null,
    wpm: event.wpm,
    rawWpm: event.rawWpm,
    acc: event.acc,
    mode: event.mode,
    mode2: event.mode2,
    testDuration: event.testDuration,
    keySpacing: event.keySpacing,
    keyDuration: event.keyDuration,
    keyCodes: event.keyCodes,
    hasReplay: event.replay !== undefined,
    ...(event.replay !== undefined ? { replay: event.replay } : {}),
  });
  return _id;
}

/** Marks stored evidence as an attempt held off its leaderboard. */
export async function holdAttempt(
  evidenceId: ObjectId,
  held: Omit<HeldAttempt, "status">,
): Promise<void> {
  await getEvidenceCollection().updateOne(
    { _id: evidenceId },
    { $set: { review: { ...held, status: "pending" } } },
  );
}

export async function getEvidenceById(
  id: string,
): Promise<DBAnticheatEvidence | null> {
  return await getEvidenceCollection().findOne(
    { _id: new ObjectId(id) },
    { projection: { replay: 0 } },
  );
}

export async function getReplay(id: string): Promise<Replay | null> {
  const doc = await getEvidenceCollection().findOne(
    { _id: new ObjectId(id) },
    { projection: { replay: 1 } },
  );
  return doc?.replay ?? null;
}

export async function setReviewStatus(
  id: ObjectId,
  status: ReviewStatus,
  reviewedBy: string,
): Promise<void> {
  await getEvidenceCollection().updateOne(
    { _id: id },
    {
      $set: {
        "review.status": status,
        "review.reviewedBy": reviewedBy,
        "review.reviewedAt": Date.now(),
      },
    },
  );
}

/**
 * Ids of the attempts still waiting for review that ended as this stored
 * result: a practice attempt by its result id, a contest attempt by its
 * contest and timestamp.
 */
export async function findPendingForResult(
  uid: string,
  result: Pick<DBResult, "_id" | "timestamp" | "contest">,
): Promise<ObjectId[]> {
  const contestId =
    result.contest?.kind === "contest" ? result.contest.id : undefined;
  const docs = await getEvidenceCollection()
    .find(
      {
        uid,
        "review.status": "pending",
        $or: [
          { "review.resultId": result._id.toHexString() },
          ...(contestId !== undefined
            ? [
                {
                  "review.leaderboard.kind": "contest",
                  "review.leaderboard.contestId": contestId,
                  "review.result.timestamp": result.timestamp,
                },
              ]
            : []),
        ],
      } as Record<string, unknown>,
      { projection: { _id: 1 } },
    )
    .toArray();
  return docs.map((doc) => doc._id);
}

/** Attempts of this user still held off the leaderboards. */
export async function countPendingAttempts(uid: string): Promise<number> {
  await ensureIndexes();
  return await getEvidenceCollection().countDocuments({
    uid,
    "review.status": "pending",
  });
}

/** An accepted attempt was a false positive: don't count it toward a flag. */
export async function forgiveSuspicious(uid: string): Promise<void> {
  await getUsersCollection().updateOne(
    { uid, "anticheat.suspicious": { $gt: 0 } },
    { $inc: { "anticheat.suspicious": -1 } },
  );
}

/** A rejected attempt was accepted before: count it as suspicious again. */
export async function unforgiveSuspicious(uid: string): Promise<void> {
  await getUsersCollection().updateOne(
    { uid },
    { $inc: { "anticheat.suspicious": 1 } },
  );
}

/**
 * Whether this stored result is an attempt held for review and not accepted:
 * it must stay off the leaderboards whatever else happens to it.
 */
export async function isHeldUnaccepted(
  uid: string,
  result: { _id: ObjectId; timestamp: number; contest?: { id: string } },
): Promise<boolean> {
  await ensureIndexes();
  const match =
    result.contest !== undefined
      ? {
          "review.leaderboard.contestId": result.contest.id,
          "review.result.timestamp": result.timestamp,
        }
      : { "review.resultId": result._id.toHexString() };
  const held = await getEvidenceCollection().findOne(
    {
      uid,
      "review.status": { $exists: true, $ne: "accepted" },
      ...match,
    },
    { projection: { _id: 1 } },
  );
  return held !== null;
}

/** Timestamps of the user's attempts in a contest held off it and not accepted. */
export async function getUnacceptedContestTimestamps(
  uid: string,
  contestId: string,
): Promise<number[]> {
  const held = await getEvidenceCollection()
    .find(
      {
        uid,
        "review.leaderboard.kind": "contest",
        "review.leaderboard.contestId": contestId,
        "review.status": { $ne: "accepted" },
      },
      { projection: { "review.result.timestamp": 1 } },
    )
    .toArray();
  return held.flatMap((e) =>
    e.review?.result.timestamp !== undefined ? [e.review.result.timestamp] : [],
  );
}

/**
 * One user's evidence, or with no uid the most recent across all users.
 * With review, only attempts held for review that ended that way.
 */
export async function getEvidence(
  uid: string | undefined,
  limit: number,
  review?: "pending" | "accepted" | "rejected",
  filters: { search?: string; minWpm?: number; maxWpm?: number } = {},
): Promise<(DBAnticheatEvidence & { name?: string; email?: string })[]> {
  await ensureIndexes();
  let uids: string[] | undefined;
  if (filters.search !== undefined) {
    uids = await findUids(filters.search);
    if (uid !== undefined) uids = uids.filter((u) => u === uid);
    if (uids.length === 0) return [];
  }
  const wpm = {
    ...(filters.minWpm !== undefined ? { $gte: filters.minWpm } : {}),
    ...(filters.maxWpm !== undefined ? { $lte: filters.maxWpm } : {}),
  };
  const filter = {
    ...(uids !== undefined
      ? { uid: { $in: uids } }
      : uid !== undefined
        ? { uid }
        : {}),
    ...(Object.keys(wpm).length > 0 ? { wpm } : {}),
    ...(review === "rejected"
      ? { "review.status": { $in: REJECTED_STATUSES } }
      : review !== undefined
        ? { "review.status": review }
        : {}),
  };
  const evidence = await getEvidenceCollection()
    .find(filter, {
      projection: { replay: 0, "review.result": 0 },
    })
    .sort({ timestamp: -1 })
    .limit(limit)
    .toArray();

  const evidenceUids = [...new Set(evidence.map((e) => e.uid))];
  const users = await getUsersCollection()
    .find(
      { uid: { $in: evidenceUids } },
      {
        projection: { uid: 1, name: 1, email: 1, firstName: 1, lastName: 1 },
      },
    )
    .toArray();
  const byUid = new Map(users.map((u) => [u.uid, u]));
  return evidence.map((e) => {
    const user = byUid.get(e.uid);
    return {
      ...e,
      name: user !== undefined ? getPublicDisplayName(user) : undefined,
      email: user?.email,
    };
  });
}

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Users whose username, first or last name, email or uid contains text. */
async function findUids(text: string): Promise<string[]> {
  const pattern = { $regex: escapeRegex(text), $options: "i" };
  const users = await getUsersCollection()
    .find(
      {
        $or: [
          { name: pattern },
          { firstName: pattern },
          { lastName: pattern },
          { email: pattern },
          { uid: text },
        ],
      },
      { projection: { uid: 1 } },
    )
    .limit(500)
    .toArray();
  return users.map((u) => u.uid);
}

/** Updates the user's counters and speed baseline as the service decided. */
export async function recordAnalysis(
  uid: string,
  decision: AnticheatDecision,
  wpm: number,
): Promise<void> {
  await getUsersCollection().updateOne(
    { uid },
    {
      $inc: {
        "anticheat.analyzed": 1,
        "anticheat.suspicious": decision.suspicious ? 1 : 0,
      },
      ...(decision.addToBaseline
        ? {
            $push: {
              "anticheat.recentWpm": {
                $each: [wpm],
                $slice: -decision.baselineSize,
              },
            },
          }
        : {}),
    },
  );
}

export async function flagUser(uid: string, reason: string): Promise<void> {
  await getUsersCollection().updateOne(
    { uid },
    {
      $set: {
        "anticheat.flagged": true,
        "anticheat.flaggedAt": Date.now(),
        "anticheat.flagReason": reason,
      },
    },
  );
}

/** Admin decision after review. Unflagging also resets the suspicion counters. */
export async function setUserFlag(
  uid: string,
  flagged: boolean,
  exempt: boolean | undefined,
): Promise<void> {
  const set: Record<string, unknown> = flagged
    ? {
        "anticheat.flagged": true,
        "anticheat.flaggedAt": Date.now(),
        "anticheat.flagReason": "set by admin",
      }
    : { "anticheat.analyzed": 0, "anticheat.suspicious": 0 };
  if (exempt !== undefined) set["anticheat.exempt"] = exempt;

  const unset: Record<string, ""> = flagged
    ? {}
    : {
        "anticheat.flagged": "",
        "anticheat.flaggedAt": "",
        "anticheat.flagReason": "",
      };

  await getUsersCollection().updateOne(
    { uid },
    { $set: set, ...(flagged ? {} : { $unset: unset }) },
  );
}

export async function getFlaggedUsers(): Promise<
  {
    uid: string;
    name: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    anticheat: DBUserAnticheat;
  }[]
> {
  const users = await getUsersCollection()
    .find(
      { "anticheat.flagged": true },
      {
        projection: {
          uid: 1,
          name: 1,
          email: 1,
          firstName: 1,
          lastName: 1,
          anticheat: 1,
        },
      },
    )
    .sort({ "anticheat.flaggedAt": -1 })
    .toArray();
  return users.map((u) => ({
    uid: u.uid,
    name: getPublicDisplayName(u),
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    anticheat: u.anticheat ?? {},
  }));
}
