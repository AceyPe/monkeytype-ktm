import { randomInt } from "crypto";
import { ObjectId, type Collection, type WithId } from "mongodb";
import {
  CreateMiniContestRequest,
  getMiniContestStatus,
  MINI_CONTEST_SLUG_LENGTH,
  MiniContest,
  UpdateMiniContestRequest,
} from "@monkeytype/schemas/contests";
import * as db from "../init/db";
import { WithObjectId } from "../utils/misc";
import MonkeyError from "../utils/error";

export type DBMiniContest = WithObjectId<MiniContest>;

const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export const getMiniContestsCollection = (): Collection<
  WithId<DBMiniContest>
> => db.collection<DBMiniContest>("mini-contests");

let indexesEnsured = false;

async function ensureIndexes(): Promise<void> {
  if (indexesEnsured) return;
  await getMiniContestsCollection().createIndex({ slug: 1 }, { unique: true });
  indexesEnsured = true;
}

export function generateSlug(): string {
  return Array.from(
    { length: MINI_CONTEST_SLUG_LENGTH },
    () => SLUG_ALPHABET[randomInt(SLUG_ALPHABET.length)],
  ).join("");
}

export async function getMiniContests(): Promise<DBMiniContest[]> {
  return await getMiniContestsCollection().find().sort({ date: -1 }).toArray();
}

export async function getPublicMiniContests(): Promise<DBMiniContest[]> {
  return await getMiniContestsCollection()
    .find({ leaderboardPublic: true })
    .sort({ date: -1 })
    .toArray();
}

export async function requireMiniContest(
  contestId: string,
): Promise<DBMiniContest> {
  const contest = await getMiniContestsCollection().findOne({
    _id: new ObjectId(contestId),
  });
  if (contest === null) {
    throw new MonkeyError(404, "Mini-contest not found");
  }
  return contest;
}

export async function requireMiniContestBySlug(
  slug: string,
): Promise<DBMiniContest> {
  await ensureIndexes();
  const contest = await getMiniContestsCollection().findOne({ slug });
  if (contest === null) {
    throw new MonkeyError(404, "Mini-contest not found");
  }
  return contest;
}

// a run that started just before the end still gets saved
const RESULT_GRACE_MS = 90 * 1000;

export async function requireActiveMiniContest(
  slug: string,
): Promise<DBMiniContest> {
  const contest = await requireMiniContestBySlug(slug);
  if (
    getMiniContestStatus(contest) !== "active" &&
    getMiniContestStatus(contest, Date.now() - RESULT_GRACE_MS) !== "active"
  ) {
    throw new MonkeyError(403, "This mini-contest is not active right now");
  }
  return contest;
}

const SLUG_TAKEN_MESSAGE = "Slug is taken. Pick another.";

async function requireFreeSlug(
  slug: string,
  ignoreContestId?: string,
): Promise<void> {
  await ensureIndexes();
  const existing = await getMiniContestsCollection().findOne({
    slug,
    ...(ignoreContestId !== undefined
      ? { _id: { $ne: new ObjectId(ignoreContestId) } }
      : {}),
  });
  if (existing !== null) {
    throw new MonkeyError(409, SLUG_TAKEN_MESSAGE);
  }
}

/** The unique index still catches two admins saving the same slug at once. */
function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export async function createMiniContest(
  contest: CreateMiniContestRequest,
): Promise<{ contestId: string; slug: string }> {
  const slug = contest.slug ?? generateSlug();
  await requireFreeSlug(slug);
  try {
    const result = await getMiniContestsCollection().insertOne({
      ...contest,
      slug,
      leaderboardPublic: false,
      _id: new ObjectId(),
      createdAt: Date.now(),
    });
    return { contestId: result.insertedId.toHexString(), slug };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new MonkeyError(409, SLUG_TAKEN_MESSAGE);
    }
    throw error;
  }
}

async function setFields(
  contestId: string,
  fields: Partial<Omit<MiniContest, "_id">>,
  unset: (keyof MiniContest)[] = [],
): Promise<void> {
  const result = await getMiniContestsCollection().updateOne(
    { _id: new ObjectId(contestId) },
    {
      $set: fields,
      ...(unset.length > 0
        ? { $unset: Object.fromEntries(unset.map((key) => [key, ""])) }
        : {}),
    },
  );

  if (result.matchedCount === 0) {
    throw new MonkeyError(404, "Mini-contest not found");
  }
}

export async function updateMiniContest(
  contestId: string,
  contest: UpdateMiniContestRequest,
): Promise<void> {
  const { slug, ...fields } = contest;
  if (slug !== undefined) {
    await requireFreeSlug(slug, contestId);
  }
  try {
    await setFields(
      contestId,
      slug !== undefined ? { ...fields, slug } : fields,
      // a start time from an earlier manual start means nothing once it
      // starts automatically
      contest.startMode === "auto" ? ["startedAt"] : [],
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new MonkeyError(409, SLUG_TAKEN_MESSAGE);
    }
    throw error;
  }
}

export async function startMiniContest(contestId: string): Promise<void> {
  const contest = await requireMiniContest(contestId);
  if (contest.startMode !== "manual") {
    throw new MonkeyError(409, "This mini-contest starts automatically");
  }
  if (contest.startedAt !== undefined) {
    throw new MonkeyError(409, "This mini-contest has already been started");
  }
  // only the first press counts, even if two admins press it together
  const result = await getMiniContestsCollection().updateOne(
    { _id: contest._id, startedAt: { $exists: false } },
    { $set: { startedAt: Date.now() } },
  );
  if (result.modifiedCount === 0) {
    throw new MonkeyError(409, "This mini-contest has already been started");
  }
}

export async function setMiniContestLeaderboardPublic(
  contestId: string,
  leaderboardPublic: boolean,
): Promise<void> {
  await setFields(contestId, { leaderboardPublic });
}

export async function deleteMiniContest(contestId: string): Promise<void> {
  const result = await getMiniContestsCollection().deleteOne({
    _id: new ObjectId(contestId),
  });

  if (result.deletedCount === 0) {
    throw new MonkeyError(404, "Mini-contest not found");
  }
}
