/**
 * Hidden results: a test an admin hid, or an attempt the anticheat review
 * rejected. A hidden result stays in the database and admins still see it in
 * the user's history (marked), but the user doesn't: it leaves their history,
 * their typing totals, test activity and stats, and the site's stats.
 *
 * This module only flips the mark and the totals. Taking the result off its
 * leaderboards (or putting it back) is in anticheat/review.ts.
 */

import { ObjectId } from "mongodb";
import { ResultHidden } from "@monkeytype/schemas/results";
import * as ResultDAL from "../dal/result";
import * as UserDAL from "../dal/user";
import * as PublicDAL from "../dal/public";
import type { DBResult } from "./result";

/** Seconds the result added to the typing totals when it was saved. */
function typedSeconds(result: DBResult): number {
  return (
    (result.testDuration ?? 0) +
    (result.incompleteTestSeconds ?? 0) -
    (result.afkDuration ?? 0)
  );
}

async function adjustTotals(
  uid: string,
  result: DBResult,
  delta: 1 | -1,
): Promise<void> {
  const seconds = typedSeconds(result);
  await Promise.all([
    UserDAL.adjustCompletedTest(uid, seconds, result.timestamp, delta),
    PublicDAL.adjustCompletedTest(seconds, delta),
  ]);
}

/**
 * Hides the result. Returns it (as it was before) when this hid it, null when
 * it was hidden already or doesn't exist.
 */
export async function hideResult(
  uid: string,
  resultId: ObjectId,
  by: ResultHidden["by"],
): Promise<DBResult | null> {
  const before = await ResultDAL.setHidden(uid, resultId, {
    by,
    at: Date.now(),
  });
  if (before !== null) await adjustTotals(uid, before, -1);
  return before;
}

/**
 * Shows the result again. Returns it (with its old hidden mark) when this
 * changed it, null when it wasn't hidden or doesn't exist.
 */
export async function unhideResult(
  uid: string,
  resultId: ObjectId,
): Promise<DBResult | null> {
  const before = await ResultDAL.setHidden(uid, resultId, null);
  if (before !== null) await adjustTotals(uid, before, 1);
  return before;
}
