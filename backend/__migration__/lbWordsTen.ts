import "dotenv/config";
import * as DB from "../src/init/db";
import * as LeaderboardsDAL from "../src/dal/leaderboards";
import { Collection, Document } from "mongodb";
import readlineSync from "readline-sync";
import { DBUser } from "../src/dal/user";
import { PersonalBest } from "@monkeytype/schemas/shared";

/**
 * The words 10 leaderboard was added after users already had words 10 PBs.
 * Leaderboard PBs are only written when a user sets a new PB, so existing
 * PBs never reached `lbPersonalBests.words.10` and the leaderboard was empty.
 * This copies the best non-lazy words 10 PB per language into it, then
 * rebuilds the english words 10 leaderboard. Safe to run more than once.
 */

const batchSize = 100;

let appRunning = true;
let userCollection: Collection<DBUser>;

const filter = {
  "personalBests.words.10.0": { $exists: true },
  banned: { $ne: true },
  lbOptOut: { $ne: true },
};

process.on("SIGINT", () => {
  console.log("\nshutting down...");
  appRunning = false;
});

if (require.main === module) {
  void main();
}

async function main(): Promise<void> {
  try {
    console.log(`Connecting to database ${process.env["DB_NAME"]}...`);

    if (!readlineSync.keyInYN("Ready to start migration?")) {
      appRunning = false;
    }

    if (appRunning) {
      await DB.connect();
      console.log("Connected to database");
      await migrate();
    }

    console.log(`\nMigration ${appRunning ? "done" : "aborted"}.`);
  } catch (e) {
    console.log("error occured:", { e });
  } finally {
    await DB.close();
  }
}

function getBestPerLanguage(pbs: PersonalBest[]): Record<string, PersonalBest> {
  const best: Record<string, PersonalBest> = {};
  for (const pb of pbs) {
    if (pb.lazyMode === true || !(pb.wpm > 0)) continue;
    const current = best[pb.language];
    if (current === undefined || current.wpm < pb.wpm) {
      best[pb.language] = pb;
    }
  }
  return best;
}

export async function migrate(): Promise<void> {
  userCollection = DB.collection("users");

  const total = await userCollection.countDocuments(filter);
  console.log(`Users with a words 10 PB: ${total}`);

  const cursor = userCollection.find(filter, {
    projection: { uid: 1, "personalBests.words.10": 1, lbPersonalBests: 1 },
  });

  let checked = 0;
  let updated = 0;
  let ops: { updateOne: { filter: Document; update: Document } }[] = [];

  const flush = async (): Promise<void> => {
    if (ops.length === 0) return;
    await userCollection.bulkWrite(ops);
    ops = [];
  };

  for await (const user of cursor) {
    if (!appRunning) break;
    checked++;

    const pbs = (user.personalBests?.words?.["10"] ?? []) as PersonalBest[];
    const existing = user.lbPersonalBests?.words?.[10] ?? {};
    const set: Record<string, PersonalBest> = {};

    for (const [language, pb] of Object.entries(getBestPerLanguage(pbs))) {
      if ((existing[language]?.wpm ?? 0) < pb.wpm) {
        set[`lbPersonalBests.words.10.${language}`] = pb;
      }
    }

    if (Object.keys(set).length > 0) {
      updated++;
      ops.push({
        updateOne: { filter: { uid: user.uid }, update: { $set: set } },
      });
      if (ops.length >= batchSize) await flush();
    }

    process.stdout.write(`\rchecked ${checked}/${total}, updated ${updated}`);
  }
  await flush();
  console.log("");

  if (!appRunning) return;

  console.log("Rebuilding words 10 english leaderboard...");
  await LeaderboardsDAL.update("words", "10", "english");
  const count = await LeaderboardsDAL.getCollection({
    language: "english",
    mode: "words",
    mode2: "10",
  }).countDocuments();
  console.log(`Leaderboard now has ${count} entries`);
}
