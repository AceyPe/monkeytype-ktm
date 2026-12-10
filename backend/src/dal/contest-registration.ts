import { ObjectId, type Collection } from "mongodb";
import * as db from "../init/db";

/** Only the ids are stored, user data is looked up when listing. */
type DBContestRegistration = {
  _id: ObjectId;
  contestId: string;
  uid: string;
  registeredAt: number;
};

const getCollection = (): Collection<DBContestRegistration> =>
  db.collection<DBContestRegistration>("contest-registrations");

export async function register(contestId: string, uid: string): Promise<void> {
  // upsert keeps a second click from creating a duplicate registration
  await getCollection().updateOne(
    { contestId, uid },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        contestId,
        uid,
        registeredAt: Date.now(),
      },
    },
    { upsert: true },
  );
}

export async function isRegistered(
  contestId: string,
  uid: string,
): Promise<boolean> {
  const found = await getCollection().findOne(
    { contestId, uid },
    { projection: { _id: 1 } },
  );
  return found !== null;
}

export async function getRegistrations(
  contestId: string,
): Promise<{ uid: string; registeredAt: number }[]> {
  return await getCollection()
    .find({ contestId }, { projection: { _id: 0, uid: 1, registeredAt: 1 } })
    .sort({ registeredAt: 1 })
    .toArray();
}

export async function deleteForContest(contestId: string): Promise<void> {
  await getCollection().deleteMany({ contestId });
}

export async function createIndicies(): Promise<void> {
  // one registration per user and contest, also used for lookups
  await getCollection().createIndex({ contestId: 1, uid: 1 }, { unique: true });
}
