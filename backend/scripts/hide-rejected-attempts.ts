/**
 * One-time backfill: hides from their users the attempts the anticheat review
 * rejected before rejected attempts were hidden automatically. Admins still
 * see them in the user's history, marked "rejected".
 *
 * Dry run by default (prints what it would hide). Pass --apply to write.
 *   npx tsx scripts/hide-rejected-attempts.ts
 *   npx tsx scripts/hide-rejected-attempts.ts --apply
 * Safe to run again: an attempt already hidden is skipped.
 */
import { config } from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as db from "../src/init/db";
import * as ResultDAL from "../src/dal/result";
import { setAttemptHidden } from "../src/anticheat/review";
import type { DBAnticheatEvidence } from "../src/anticheat/store";
import { REJECTED_STATUSES } from "../src/anticheat/types";

const scriptDir = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(scriptDir, "../.env") });

const apply = process.argv.includes("--apply");

async function main(): Promise<void> {
  await db.connect();

  const rejected = await db
    .collection<DBAnticheatEvidence>("anticheat-evidence")
    .find(
      { "review.status": { $in: REJECTED_STATUSES } },
      { projection: { uid: 1, review: 1 } },
    )
    .toArray();

  let toHide = 0;
  let alreadyHidden = 0;
  let notStored = 0;
  for (const evidence of rejected) {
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

    if (stored === null) {
      notStored++;
      continue;
    }
    if (stored.hidden !== undefined) {
      alreadyHidden++;
      continue;
    }

    toHide++;
    console.log(
      `${apply ? "hiding" : "would hide"} ${evidence.uid} ${held.leaderboard.kind} ${stored.wpm} wpm (${new Date(stored.timestamp).toISOString()}, ${held.status})`,
    );
    if (apply) await setAttemptHidden(evidence.uid, held, true);
  }

  console.log(
    `\n${rejected.length} rejected attempts: ${toHide} ${apply ? "hidden" : "to hide"}, ${alreadyHidden} already hidden, ${notStored} not in any history`,
  );
  if (!apply && toHide > 0) console.log("Dry run. Pass --apply to hide them.");
  await db.close();
}

main().catch(async (e: unknown) => {
  console.error(e);
  process.exitCode = 1;
  await db.close();
});
