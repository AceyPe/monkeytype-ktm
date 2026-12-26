import { SiteStats } from "@monkeytype/contracts/analytics";
import * as db from "../init/db";
import { getUsersCollection } from "./user";

const CACHE_TTL_MS = 5 * 60 * 1000;

let cache: { stats: SiteStats; expiresAt: number } | null = null;

type PublicStats = {
  _id: string;
  testsStarted?: number;
  timeTyping?: number;
};

type CodeCount = { _id: string | null; users: number };

async function countUsersBy(field: "grade" | "status"): Promise<CodeCount[]> {
  return getUsersCollection()
    .aggregate<CodeCount>([
      { $group: { _id: `$${field}`, users: { $sum: 1 } } },
      { $sort: { users: -1 } },
    ])
    .toArray();
}

/** All-time typing totals and the IEEE membership breakdown of users. */
export async function getSiteStats(): Promise<SiteStats> {
  if (cache !== null && cache.expiresAt > Date.now()) return cache.stats;

  const [publicStats, typing, grades, statuses] = await Promise.all([
    // the site wide counters, they include tests by accounts deleted since
    db.collection<PublicStats>("public").findOne({ _id: "stats" }),
    // results only exist for completed tests, a word is 5 characters like wpm
    db
      .collection("results")
      .aggregate<{ averageWpm: number; wordsTyped: number }>([
        // hidden results don't count anywhere
        { $match: { hidden: { $exists: false } } },
        {
          $group: {
            _id: null,
            averageWpm: { $avg: "$wpm" },
            wordsTyped: {
              $sum: {
                $multiply: ["$wpm", { $divide: ["$testDuration", 60] }],
              },
            },
          },
        },
      ])
      .next(),
    countUsersBy("grade"),
    countUsersBy("status"),
  ]);

  const toCodes = (rows: CodeCount[]): SiteStats["grades"] =>
    rows.map((row) => ({
      code: row._id === null || row._id === "" ? null : row._id,
      users: row.users,
    }));

  const stats: SiteStats = {
    testsStarted: publicStats?.testsStarted ?? 0,
    timeTypingSeconds: publicStats?.timeTyping ?? 0,
    wordsTyped: Math.round(typing?.wordsTyped ?? 0),
    averageWpm: typing?.averageWpm ?? 0,
    grades: toCodes(grades),
    statuses: toCodes(statuses),
  };

  cache = { stats, expiresAt: Date.now() + CACHE_TTL_MS };
  return stats;
}
