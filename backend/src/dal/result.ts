import {
  Collection,
  type DeleteResult,
  Filter,
  ObjectId,
  type UpdateResult,
} from "mongodb";
import MonkeyError from "../utils/error";
import * as db from "../init/db";
import { getUser, getTags } from "./user";
import { DBResult, replaceLegacyValues } from "../utils/result";
import { tryCatch } from "@monkeytype/util/trycatch";
import { ResultHidden } from "@monkeytype/schemas/results";

export const getResultCollection = (): Collection<DBResult> =>
  db.collection<DBResult>("results");

/** Matches results the user can see: not hidden by an admin or the anticheat review. */
export const NOT_HIDDEN = { hidden: { $exists: false } } as const;

export async function addResult(
  uid: string,
  result: DBResult,
): Promise<{ insertedId: ObjectId }> {
  const { data: user } = await tryCatch(getUser(uid, "add result"));

  if (!user) throw new MonkeyError(404, "User not found", "add result");
  if (result.uid === undefined) result.uid = uid;
  // result.ir = true;
  const res = await getResultCollection().insertOne(result);
  return {
    insertedId: res.insertedId,
  };
}

/**
 * Deletes the user's results. With keepHidden (a reset by the user) the
 * results hidden from them stay, so admins keep the record of them.
 */
export async function deleteAll(
  uid: string,
  keepHidden = false,
): Promise<DeleteResult> {
  return await getResultCollection().deleteMany({
    uid,
    ...(keepHidden ? NOT_HIDDEN : {}),
  });
}

export async function updateTags(
  uid: string,
  resultId: string,
  tags: string[],
): Promise<UpdateResult> {
  const result = await getResultCollection().findOne({
    _id: new ObjectId(resultId),
    uid,
    ...NOT_HIDDEN,
  });
  if (!result) throw new MonkeyError(404, "Result not found");
  const userTags = await getTags(uid);
  const userTagIds = new Set(userTags.map((tag) => tag._id.toString()));
  let validTags = true;
  tags.forEach((tagId) => {
    if (!userTagIds.has(tagId)) validTags = false;
  });
  if (!validTags) {
    throw new MonkeyError(422, "One of the tag id's is not valid");
  }
  return await getResultCollection().updateOne(
    { _id: new ObjectId(resultId), uid },
    { $set: { tags } },
  );
}

/** A result of the user; a hidden one only with includeHidden (admins). */
export async function getResult(
  uid: string,
  id: string,
  includeHidden = false,
): Promise<DBResult> {
  const result = await getResultCollection().findOne({
    _id: new ObjectId(id),
    uid,
    ...(includeHidden ? {} : NOT_HIDDEN),
  });

  if (!result) throw new MonkeyError(404, "Result not found");
  return replaceLegacyValues(result);
}

export async function getLastResult(uid: string): Promise<DBResult> {
  // a partial result has no stats to show
  const lastResult = await getResultCollection().findOne(
    { uid, partial: { $ne: true }, ...NOT_HIDDEN },
    { sort: { timestamp: -1 } },
  );

  if (lastResult === null) throw new MonkeyError(404, "No last result found");
  return replaceLegacyValues(lastResult);
}

export async function getLastResultTimestamp(uid: string): Promise<number> {
  const lastResult = await getResultCollection().findOne(
    { uid },
    {
      projection: { timestamp: 1, _id: 0 },
      sort: { timestamp: -1 },
    },
  );

  if (lastResult === null) throw new MonkeyError(404, "No last result found");
  return lastResult.timestamp;
}

export async function getResultByTimestamp(
  uid: string,
  timestamp: number,
): Promise<DBResult | null> {
  const result = await getResultCollection().findOne({ uid, timestamp });
  if (result === null) return null;
  return replaceLegacyValues(result);
}

type GetResultsOpts = {
  onOrAfterTimestamp?: number;
  limit?: number;
  offset?: number;
  /** admins: also hidden results (marked with their hidden field) */
  includeHidden?: boolean;
};

export async function getResults(
  uid: string,
  opts?: GetResultsOpts,
): Promise<DBResult[]> {
  const { onOrAfterTimestamp, offset, limit, includeHidden } = opts ?? {};

  const condition: Filter<DBResult> = {
    uid,
    ...(includeHidden === true ? {} : NOT_HIDDEN),
  };
  if (
    onOrAfterTimestamp !== undefined &&
    onOrAfterTimestamp !== null &&
    !isNaN(onOrAfterTimestamp)
  ) {
    condition.timestamp = { $gte: onOrAfterTimestamp };
  }

  let query = getResultCollection()
    .find(condition, {
      projection: {
        chartData: 0,
        keySpacingStats: 0,
        keyDurationStats: 0,
        name: 0,
      },
    })
    .sort({ timestamp: -1 });

  if (limit !== undefined) {
    query = query.limit(limit);
  }
  if (offset !== undefined) {
    query = query.skip(offset);
  }

  const results = await query.toArray();
  if (results === undefined) throw new MonkeyError(404, "Result not found");
  return results.map(replaceLegacyValues);
}

/** Sets isPb on a stored result (a held attempt that became a PB once accepted). */
export async function markResultAsPb(uid: string, id: string): Promise<void> {
  await getResultCollection().updateOne(
    { uid, _id: new ObjectId(id) },
    { $set: { isPb: true } },
  );
}

export async function unmarkResultAsPb(uid: string, id: string): Promise<void> {
  await getResultCollection().updateOne(
    { uid, _id: new ObjectId(id) },
    { $unset: { isPb: "" } },
  );
}

/** Every attempt of a contest in the user's test history, hidden ones left out. */
export async function getContestHistory(
  uid: string,
  contestId: string,
): Promise<DBResult[]> {
  return await getResultCollection()
    .find({ uid, "contest.id": contestId, ...NOT_HIDDEN } as Record<
      string,
      unknown
    >)
    .toArray();
}

/** The stored contest attempt with this timestamp, if any. */
export async function findContestAttempt(
  uid: string,
  contestId: string,
  timestamp: number,
): Promise<DBResult | null> {
  return await getResultCollection().findOne({
    uid,
    "contest.id": contestId,
    timestamp,
  } as Record<string, unknown>);
}

/**
 * Sets or clears the hidden mark. Returns the result as it was before when
 * this changed it, null when it was already in that state (or not found), so
 * callers apply side effects exactly once.
 */
export async function setHidden(
  uid: string,
  id: ObjectId,
  hidden: ResultHidden | null,
): Promise<DBResult | null> {
  return await getResultCollection().findOneAndUpdate(
    hidden === null
      ? { _id: id, uid, hidden: { $exists: true } }
      : { _id: id, uid, ...NOT_HIDDEN },
    hidden === null ? { $unset: { hidden: "" } } : { $set: { hidden } },
    { returnDocument: "before" },
  );
}

export async function countHidden(
  uid: string,
): Promise<{ admin: number; anticheat: number }> {
  const rows = await getResultCollection()
    .aggregate<{ _id: ResultHidden["by"]; count: number }>([
      { $match: { uid, hidden: { $exists: true } } },
      { $group: { _id: "$hidden.by", count: { $sum: 1 } } },
    ])
    .toArray();
  const count = (by: ResultHidden["by"]): number =>
    rows.find((row) => row._id === by)?.count ?? 0;
  return { admin: count("admin"), anticheat: count("anticheat") };
}

/** The user's results that set a personal best in this mode, oldest first. */
export async function getPbResults(
  uid: string,
  mode: string,
  mode2: string,
): Promise<DBResult[]> {
  return await getResultCollection()
    .find({ uid, mode, mode2, isPb: true, ...NOT_HIDDEN } as Record<
      string,
      unknown
    >)
    .sort({ timestamp: 1 })
    .toArray();
}
