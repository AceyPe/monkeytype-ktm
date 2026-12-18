/**
 * One-off: puts the attempts of contests held before every attempt was kept
 * into each user's test history (the "results" collection).
 *
 * Before that change only each user's best attempt per contest was stored (in
 * "contest-results"); the other attempts survive only as "contest_result_saved"
 * log lines: a time, whether the attempt set a new best and the best wpm after.
 *
 * - the best attempt is copied in full (stats and chart)
 * - every other attempt becomes a partial result (`partial: true`): uid, time,
 *   mode, duration, contest and, when it set a new best, its wpm
 *
 * Every inserted document has `backfilled: true`. To undo:
 *   db.results.deleteMany({ backfilled: true })
 *
 * Contests whose document was deleted are skipped (no title to show), and so
 * is any contest that already has backfilled results, so it is safe to rerun.
 *
 * Usage (from backend/):
 *   node scripts/backfill-contest-history.cjs .env           dry run
 *   node scripts/backfill-contest-history.cjs .env --write   insert
 */
const fs = require("fs");
const { MongoClient, ObjectId } = require("mongodb");

const [envPath, flag] = process.argv.slice(2);
if (envPath === undefined) {
  console.error("usage: node backfill-contest-history.cjs <.env> [--write]");
  process.exit(1);
}
const write = flag === "--write";

const env = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split("\n")
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1).replace(/^["']|["']$/g, "")];
    }),
);

// contest results are always time 60 (see isContestShapedResult)
const CONTEST_MODE = { mode: "time", mode2: "60", testDuration: 60 };

async function findContest(db, contestId) {
  const _id = new ObjectId(contestId);
  const mini = await db.collection("mini-contests").findOne({ _id });
  if (mini !== null) {
    return { kind: "miniContest", id: contestId, title: mini.title };
  }
  const contest = await db.collection("contests").findOne({ _id });
  if (contest !== null) {
    return { kind: "contest", id: contestId, title: contest.title };
  }
  return null;
}

/** The log line of the attempt stored as the best: the last new best with its wpm. */
function findBestLog(logs, best) {
  const candidates = logs.filter(
    (log) =>
      log.message.improved === true &&
      Math.abs(log.message.wpm - best.wpm) < 0.005 &&
      log.timestamp >= best.timestamp - 1000,
  );
  return candidates.length > 0 ? candidates[candidates.length - 1] : null;
}

async function main() {
  const client = new MongoClient(env.DB_URI);
  await client.connect();
  const db = client.db(env.DB_NAME);
  const results = db.collection("results");

  const contestIds = await db
    .collection("logs")
    .distinct("message.contestId", { event: "contest_result_saved" });

  let totalFull = 0;
  let totalPartial = 0;

  for (const contestId of contestIds) {
    const contest = await findContest(db, contestId);
    if (contest === null) {
      console.log(`skip ${contestId}: contest was deleted`);
      continue;
    }
    const already = await results.countDocuments({
      backfilled: true,
      "contest.id": contestId,
    });
    if (already > 0) {
      console.log(`skip "${contest.title}": already backfilled (${already})`);
      continue;
    }
    // attempts saved since every attempt is kept are in the history already
    const firstKept = await results.findOne(
      { "contest.id": contestId, backfilled: { $ne: true } },
      { sort: { timestamp: 1 }, projection: { timestamp: 1 } },
    );
    const before = firstKept?.timestamp ?? Infinity;

    const logs = await db
      .collection("logs")
      .find({
        event: "contest_result_saved",
        "message.contestId": contestId,
        timestamp: { $lt: before },
      })
      .sort({ timestamp: 1 })
      .toArray();
    const bests = await db
      .collection("contest-results")
      .find({ contestId, timestamp: { $lt: before } })
      .toArray();
    const bestByUid = new Map(bests.map((best) => [best.uid, best]));

    const logsByUid = new Map();
    for (const log of logs) {
      const list = logsByUid.get(log.uid) ?? [];
      list.push(log);
      logsByUid.set(log.uid, list);
    }

    const docs = [];
    const uids = new Set([...logsByUid.keys(), ...bestByUid.keys()]);
    for (const uid of uids) {
      const userLogs = logsByUid.get(uid) ?? [];
      const best = bestByUid.get(uid);
      const bestLog = best === undefined ? null : findBestLog(userLogs, best);

      if (best !== undefined) {
        const { _id, contestId: _contestId, ...stats } = best;
        docs.push({
          ...stats,
          _id: new ObjectId(),
          contest,
          backfilled: true,
        });
      }

      for (const log of userLogs) {
        if (log === bestLog) continue;
        const doc = {
          _id: new ObjectId(),
          uid,
          name: best?.name ?? "",
          timestamp: Math.floor(log.timestamp / 1000) * 1000,
          ...CONTEST_MODE,
          contest,
          partial: true,
          backfilled: true,
        };
        // a new best's wpm is that attempt's wpm, otherwise it is unknown
        if (log.message.improved === true) doc.wpm = log.message.wpm;
        docs.push(doc);
      }
    }

    const full = docs.filter((doc) => doc.partial !== true).length;
    const partial = docs.length - full;
    const partialWithWpm = docs.filter(
      (doc) => doc.partial === true && doc.wpm !== undefined,
    ).length;
    totalFull += full;
    totalPartial += partial;
    console.log(
      `"${contest.title}": ${uids.size} users, ${logs.length} logged attempts -> ` +
        `${full} full + ${partial} partial (${partialWithWpm} with wpm)`,
    );

    if (write && docs.length > 0) {
      const inserted = await results.insertMany(docs);
      console.log(`  inserted ${inserted.insertedCount}`);
    }
  }

  console.log(
    `${write ? "inserted" : "dry run, would insert"}: ` +
      `${totalFull} full + ${totalPartial} partial results`,
  );
  await client.close();
}

main().catch((error) => {
  console.error("ERR", error.message);
  process.exit(1);
});
