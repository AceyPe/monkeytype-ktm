import { ObjectId, type Collection, type WithId } from "mongodb";
import {
  Contest,
  CreateContestRequest,
  UpdateContestRequest,
} from "@monkeytype/schemas/contests";
import * as db from "../init/db";
import { WithObjectId } from "../utils/misc";
import MonkeyError from "../utils/error";

type DBContest = WithObjectId<Contest>;

export const getContestsCollection = (): Collection<WithId<DBContest>> =>
  db.collection<DBContest>("contests");

export async function getContests(): Promise<DBContest[]> {
  return await getContestsCollection().find().sort({ date: -1 }).toArray();
}

export async function getContestById(
  contestId: string,
): Promise<DBContest | null> {
  return await getContestsCollection().findOne({
    _id: new ObjectId(contestId),
  });
}

export async function requireContest(contestId: string): Promise<DBContest> {
  const contest = await getContestById(contestId);
  if (contest === null) {
    throw new MonkeyError(404, "Contest not found");
  }
  return contest;
}

type ContestCreationResult = {
  contestId: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight UTC of the day a contest starts on. */
export function getContestDayStart(contestDate: number): number {
  return Math.floor(contestDate / DAY_MS) * DAY_MS;
}

/** Only one regular contest can run per UTC day. */
async function requireFreeDay(
  contestDate: number,
  ignoreContestId?: string,
): Promise<void> {
  const dayStart = getContestDayStart(contestDate);
  const existing = await getContestsCollection().findOne({
    date: { $gte: dayStart, $lt: dayStart + DAY_MS },
    ...(ignoreContestId !== undefined
      ? { _id: { $ne: new ObjectId(ignoreContestId) } }
      : {}),
  });
  if (existing !== null) {
    throw new MonkeyError(409, "Another contest is already on this day");
  }
}

export async function createContest(
  contest: CreateContestRequest,
): Promise<ContestCreationResult> {
  await requireFreeDay(contest.date);
  const result = await getContestsCollection().insertOne({
    ...contest,
    leaderboardPublic: false,
    _id: new ObjectId(),
    createdAt: Date.now(),
  });

  return {
    contestId: result.insertedId.toHexString(),
  };
}

export async function setContestLeaderboardPublic(
  contestId: string,
  leaderboardPublic: boolean,
): Promise<void> {
  const result = await getContestsCollection().updateOne(
    { _id: new ObjectId(contestId) },
    { $set: { leaderboardPublic } },
  );

  if (result.matchedCount === 0) {
    throw new MonkeyError(404, "Contest not found");
  }
}

export async function updateContest(
  contestId: string,
  contest: UpdateContestRequest,
): Promise<void> {
  await requireFreeDay(contest.date, contestId);
  const result = await getContestsCollection().updateOne(
    { _id: new ObjectId(contestId) },
    { $set: contest },
  );

  if (result.matchedCount === 0) {
    throw new MonkeyError(404, "Contest not found");
  }
}

function getUtcTodayStart(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

export function isContestDateToday(contestDate: number): boolean {
  return getContestDayStart(contestDate) === getUtcTodayStart();
}

/** Today's contest once it has started, null before its start time. */
export async function getTodaysContest(): Promise<DBContest | null> {
  const todayStart = getUtcTodayStart();
  return await getContestsCollection().findOne({
    date: { $gte: todayStart, $lte: Date.now() },
  });
}

/** A contest runs until 23:59:59 UTC of its day, when its countdown hits 0. */
export function getContestEndMs(contestDate: number): number {
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.floor(contestDate / dayMs) * dayMs + dayMs - 1000;
}

export async function requireTodaysContest(): Promise<DBContest> {
  const contest = await getTodaysContest();
  if (contest === null) {
    throw new MonkeyError(404, "No contest is active right now");
  }
  return contest;
}

export async function deleteContest(contestId: string): Promise<void> {
  const contest = await getContestsCollection().findOne({
    _id: new ObjectId(contestId),
  });

  if (contest === null) {
    throw new MonkeyError(404, "Contest not found");
  }

  // if (isContestDateToday(contest.date)) {
  //   throw new MonkeyError(403, "Cannot delete a contest scheduled for today");
  // }

  await getContestsCollection().deleteOne({ _id: new ObjectId(contestId) });
}
