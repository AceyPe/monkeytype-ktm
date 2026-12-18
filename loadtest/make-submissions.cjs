/**
 * Builds realistic practice test results for the submission load test, one
 * file per run. Every result is a 15-second "time 15" test (the shortest the
 * backend accepts) with its own key timings, so no two share a hash.
 *
 *   node loadtest/make-submissions.cjs <uid>[,<uid>...] [count per uid] > submissions.json
 *
 * The result hash covers the uid, so the uids must be the accounts whose
 * tokens the k6 run will use, in the same order.
 */
const path = require("path");
const objectHash = require(
  path.join(__dirname, "../backend/node_modules/object-hash"),
);

const [uidArg, countArg] = process.argv.slice(2);
if (uidArg === undefined) {
  console.error("usage: make-submissions.cjs <uid>[,<uid>...] [count]");
  process.exit(1);
}
const uids = uidArg.split(",").map((uid) => uid.trim());
const count = Number(countArg ?? 200);

const SECONDS = 15;
const KEYS = "asdfjklqweruiopzxcvnm".split("");
const CODES = KEYS.map((key) => `Key${key.toUpperCase()}`);

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function makeResult(uid) {
  const wpm = round2(rand(55, 95));
  const correct = Math.round((wpm * 5 * SECONDS) / 60);
  const incorrect = Math.floor(rand(0, 4));
  const extra = Math.floor(rand(0, 2));
  const missed = Math.floor(rand(0, 2));
  const keypresses = correct + incorrect + extra;
  const rawWpm = round2(((correct + incorrect + extra) * 60) / (5 * SECONDS));
  const acc = round2((100 * correct) / (correct + incorrect));

  // keys spread over the test, about the gap a typist at this speed leaves
  const gap = (SECONDS * 1000) / keypresses;
  const keySpacing = Array.from({ length: keypresses - 1 }, () =>
    round2(Math.max(20, gap * rand(0.55, 1.45))),
  );
  const keyDuration = Array.from({ length: keypresses }, () =>
    round2(rand(55, 125)),
  );
  const keyCodes = Array.from(
    { length: keypresses },
    () => CODES[Math.floor(Math.random() * CODES.length)],
  );
  const perSecond = Array.from({ length: SECONDS }, () =>
    round2(wpm * rand(0.85, 1.15)),
  );

  const result = {
    wpm,
    rawWpm,
    charStats: [correct, incorrect, extra, missed],
    charTotal: correct + incorrect + extra + missed,
    acc,
    mode: "time",
    mode2: String(SECONDS),
    timestamp: Date.now(),
    testDuration: SECONDS,
    consistency: round2(rand(60, 85)),
    keyConsistency: round2(rand(40, 70)),
    wpmConsistency: round2(rand(70, 90)),
    chartData: {
      wpm: perSecond,
      burst: perSecond.map((value) => Math.round(value * rand(0.9, 1.25))),
      err: perSecond.map(() => (Math.random() < 0.15 ? 1 : 0)),
    },
    uid,
    restartCount: 0,
    incompleteTestSeconds: 0,
    incompleteTests: [],
    afkDuration: 0,
    tags: [],
    bailedOut: false,
    blindMode: false,
    lazyMode: false,
    funbox: [],
    language: "english",
    difficulty: "normal",
    numbers: false,
    punctuation: false,
    stopOnLetter: false,
    keySpacing,
    keyDuration,
    keyCodes,
    keyOverlap: round2(rand(0, 300)),
    lastKeyToEnd: round2(rand(20, 200)),
    startToFirstKey: round2(rand(100, 400)),
  };
  result.hash = objectHash(result);
  return result;
}

const out = uids.map((uid) =>
  Array.from({ length: count }, () => makeResult(uid)),
);
process.stdout.write(JSON.stringify(out));
console.error(`built ${count} results for each of ${uids.length} account(s)`);
