/**
 * One-time backfill: rejects the attempts still waiting for anticheat review
 * whose test an admin had already hidden from the user's history, from before
 * hiding a test rejected its pending review automatically.
 *
 * Dry run by default (prints what it would reject). Pass --apply to write.
 *   npx tsx scripts/reject-hidden-pending-attempts.ts
 *   npx tsx scripts/reject-hidden-pending-attempts.ts --apply
 * Safe to run again: only pending attempts are touched.
 */
import { config } from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as db from "../src/init/db";
import * as ResultDAL from "../src/dal/result";
import { getLogsCollection } from "../src/dal/logs";
import { setReviewStatus } from "../src/anticheat/store";
import type { DBAnticheatEvidence } from "../src/anticheat/store";

const scriptDir = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(scriptDir, "../.env") });

const apply = process.argv.includes("--apply");

/** The admin who hid the result, from the logs; empty when not logged. */
async function hiddenBy(uid: string, resultId: string): Promise<string> {
  const log = await getLogsCollection().findOne(
    {
      event: "admin_result_hidden",
      "message.uid": uid,
      "message.resultId": resultId,
    } as Record<string, unknown>,
    { sort: { timestamp: -1 } },
  );
  return log?.uid ?? "";
}

async function main(): Promise<void> {
  await db.connect();

  const pending = await db
    .collection<DBAnticheatEvidence>("anticheat-evidence")
    .find({ "review.status": "pending" }, { projection: { uid: 1, review: 1 } })
    .toArray();

  let toReject = 0;
  for (const evidence of pending) {
    const held = evidence.review;
    if (held === undefined) continue;

    const stored =
      held.leaderboard.kind === "contest"
        ? await ResultDAL.findContestAttempt(
            evidence.uid,
            held.leaderboard.contestId,
            held.result.timestamp,
          )
        : held.resultId !== undefined
          ? await ResultDAL.getResult(evidence.uid, held.resultId, true).catch(
              () => null,
            )
          : null;
    if (stored?.hidden?.by !== "admin") continue;

    toReject++;
    const admin = await hiddenBy(evidence.uid, stored._id.toHexString());
    console.log(
      `${apply ? "rejecting" : "would reject"} ${evidence._id.toHexString()} ${held.leaderboard.kind} ${stored.wpm} wpm (${new Date(stored.timestamp).toISOString()}), hidden by ${admin === "" ? "unknown admin" : admin}`,
    );
    // a pending attempt is off its leaderboard and its test is hidden
    // already, so rejecting it only changes its review status
    if (apply) {
      await setReviewStatus(
        evidence._id,
        "rejected",
        admin === "" ? "admin-hidden" : admin,
      );
    }
  }

  console.log(
    `\n${pending.length} pending attempts: ${toReject} ${apply ? "rejected" : "to reject"} (their test was hidden by an admin)`,
  );
  if (!apply && toReject > 0) console.log("Dry run. Pass --apply to reject.");
  await db.close();
}

main().catch(async (e: unknown) => {
  console.error(e);
  process.exitCode = 1;
  await db.close();
});
