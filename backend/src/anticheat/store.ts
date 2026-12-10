import { Collection, ObjectId } from "mongodb";
import { CompletedEvent, Replay } from "@monkeytype/schemas/results";
import * as db from "../init/db";
import { getUsersCollection } from "../dal/user";
import type { DBResult } from "../utils/result";
import {
  AnticheatDecision,
  DBUserAnticheat,
  HeldLeaderboard,
  ResultSource,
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

/** One user's evidence, or with no uid the most recent across all users. */
export async function getEvidence(
  uid: string | undefined,
  limit: number,
  pendingOnly = false,
): Promise<(DBAnticheatEvidence & { name?: string })[]> {
  await ensureIndexes();
  const filter = {
    ...(uid !== undefined ? { uid } : {}),
    ...(pendingOnly ? { "review.status": "pending" as const } : {}),
  };
  const evidence = await getEvidenceCollection()
    .find(filter, {
      projection: { replay: 0, "review.result": 0 },
    })
    .sort({ timestamp: -1 })
    .limit(limit)
    .toArray();

  const uids = [...new Set(evidence.map((e) => e.uid))];
  const users = await getUsersCollection()
    .find({ uid: { $in: uids } }, { projection: { uid: 1, name: 1 } })
    .toArray();
  const names = new Map(users.map((u) => [u.uid, u.name]));
  return evidence.map((e) => ({ ...e, name: names.get(e.uid) }));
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
    name: u.name,
    firstName: u.firstName,
    lastName: u.lastName,
    anticheat: u.anticheat ?? {},
  }));
}
