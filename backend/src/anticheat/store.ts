import { Collection, ObjectId } from "mongodb";
import { CompletedEvent } from "@monkeytype/schemas/results";
import * as db from "../init/db";
import { getUsersCollection } from "../dal/user";
import { AnticheatDecision, DBUserAnticheat, ResultSource } from "./types";

/** One non-clean result, kept with its raw key data so an admin can review it. */
export type DBAnticheatEvidence = {
  _id: ObjectId;
  uid: string;
  timestamp: number;
  source: ResultSource;
  contestId?: string;
  verdict: AnticheatDecision["verdict"];
  signals: AnticheatDecision["signals"];
  wpm: number;
  rawWpm: number;
  acc: number;
  mode: string;
  mode2: string;
  testDuration: number;
  keySpacing: CompletedEvent["keySpacing"];
  keyDuration: CompletedEvent["keyDuration"];
  keyCodes: CompletedEvent["keyCodes"];
};

const getEvidenceCollection = (): Collection<DBAnticheatEvidence> =>
  db.collection<DBAnticheatEvidence>("anticheat-evidence");

let indexesEnsured = false;
async function ensureIndexes(): Promise<void> {
  if (indexesEnsured) return;
  indexesEnsured = true;
  await getEvidenceCollection().createIndex({ uid: 1, timestamp: -1 });
}

export async function saveEvidence(
  event: CompletedEvent,
  report: AnticheatDecision,
  source: ResultSource,
  contestId: string | undefined,
): Promise<void> {
  await ensureIndexes();
  await getEvidenceCollection().insertOne({
    _id: new ObjectId(),
    uid: event.uid,
    timestamp: Date.now(),
    source,
    ...(contestId !== undefined ? { contestId } : {}),
    verdict: report.verdict,
    signals: report.signals,
    wpm: event.wpm,
    rawWpm: event.rawWpm,
    acc: event.acc,
    mode: event.mode,
    mode2: event.mode2,
    testDuration: event.testDuration,
    keySpacing: event.keySpacing,
    keyDuration: event.keyDuration,
    keyCodes: event.keyCodes,
  });
}

export async function getEvidence(
  uid: string,
  limit: number,
): Promise<DBAnticheatEvidence[]> {
  await ensureIndexes();
  return await getEvidenceCollection()
    .find({ uid })
    .sort({ timestamp: -1 })
    .limit(limit)
    .toArray();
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
