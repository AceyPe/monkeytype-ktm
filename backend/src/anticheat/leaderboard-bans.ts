import { Collection, ObjectId } from "mongodb";
import * as db from "../init/db";

/**
 * Users an admin banned from a contest leaderboard. Their results stay
 * stored; the contest leaderboard leaves them out until the ban is lifted.
 * (Practice bans only reject the one attempt, see anticheat/review.ts.)
 */
type DBLeaderboardBan = {
  _id: ObjectId;
  uid: string;
  /** see contestBanKey */
  key: string;
  createdAt: number;
  by: string;
  evidenceId: string;
};

const getCollection = (): Collection<DBLeaderboardBan> =>
  db.collection<DBLeaderboardBan>("leaderboard-bans");

let indexesEnsured = false;
async function ensureIndexes(): Promise<void> {
  if (indexesEnsured) return;
  indexesEnsured = true;
  await getCollection().createIndex({ key: 1, uid: 1 }, { unique: true });
}

export function contestBanKey(contestId: string): string {
  return `contest:${contestId}`;
}

export async function addBan(
  uid: string,
  key: string,
  by: string,
  evidenceId: string,
): Promise<void> {
  await ensureIndexes();
  await getCollection().updateOne(
    { key, uid },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        createdAt: Date.now(),
        by,
        evidenceId,
      },
    },
    { upsert: true },
  );
}

export async function removeBan(uid: string, key: string): Promise<void> {
  await getCollection().deleteOne({ key, uid });
}

export async function getBannedUids(key: string): Promise<string[]> {
  await ensureIndexes();
  const bans = await getCollection()
    .find({ key }, { projection: { uid: 1 } })
    .toArray();
  return bans.map((b) => b.uid);
}

export async function isBanned(uid: string, key: string): Promise<boolean> {
  await ensureIndexes();
  return (await getCollection().countDocuments({ key, uid })) > 0;
}
