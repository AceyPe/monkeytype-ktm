// Submission overload test: POSTs finished practice tests to /results at a
// rising rate, far past what the backend can answer, and keeps going so the
// peak it reaches (and how it behaves past it) shows up. Nothing aborts the
// run on slow answers; every request still in flight at the end is waited
// for, so saves the server finishes late are counted too.
//
// 1. build the results (the hash covers the uid, so use the token's account):
//      node loadtest/make-submissions.cjs <uid> 2000 > /tmp/submissions.json
// 2. run, with the token passed in the environment, never written to a file:
//      k6 run -e BASE_URL=https://api.ieeektm.org \
//        -e TOKENS="$KTM_TOKEN" -e SUBMISSIONS=/tmp/submissions.json \
//        --out json=/tmp/submit-results.json loadtest/submissions.js
// 3. per-10-second table (answers/s, saves/s, latency, statuses):
//      python3 loadtest/analyze.py /tmp/submit-results.json
//
// Optional:
//   -e MAX_RPS=1000       highest submission rate to try (per second)
//   -e RAMP_MINUTES=4     climb from 0 to MAX_RPS in 10 steps over this time
//   -e HOLD_MINUTES=1     then keep MAX_RPS up for this long
//   -e MAX_VUS=5000       requests allowed in flight at once
//   -e ABORT_P95_MS=...   stop early once the 95th percentile passes this
//
// Several accounts: comma-separated uids in step 1 and tokens in step 2, in
// the same order. With one account most answers are "invalid result spacing"
// (one save per 15s), except that requests checked at the same moment can all
// pass the check together; the "outcome" tag tells the answers apart.

import http from "k6/http";
import exec from "k6/execution";
import { SharedArray } from "k6/data";
import { Counter } from "k6/metrics";
import { check } from "k6";

const BASE_URL = (__ENV.BASE_URL || "http://localhost:5005").replace(/\/$/, "");
const TOKENS = (__ENV.TOKENS || "").split(",").filter((t) => t !== "");
const MAX_RPS = Number(__ENV.MAX_RPS || 1000);
const RAMP_MINUTES = Number(__ENV.RAMP_MINUTES || 4);
const HOLD_MINUTES = Number(__ENV.HOLD_MINUTES || 1);
const MAX_VUS = Number(__ENV.MAX_VUS || 5000);
const ABORT_P95_MS = Number(__ENV.ABORT_P95_MS || 0);

if (TOKENS.length === 0) throw new Error("set -e TOKENS=<token>[,<token>...]");

// the file has one list per account; flattened so that reading one result
// copies only that result (reading an element copies all of it)
const SUBMISSIONS = new SharedArray("submissions", () => {
  const lists = JSON.parse(open(__ENV.SUBMISSIONS || "submissions.json"));
  if (lists.length !== TOKENS.length) {
    throw new Error("one list of submissions per token, in the same order");
  }
  const perAccount = Math.min(...lists.map((list) => list.length));
  return lists.flatMap((list) => list.slice(0, perAccount));
});
const PER_ACCOUNT = SUBMISSIONS.length / TOKENS.length;

const outcomes = new Counter("submission_outcomes");
const saves = new Counter("submissions_saved");

const stepSeconds = Math.max(10, Math.round((RAMP_MINUTES * 60) / 10));
const stages = [];
for (let i = 1; i <= 10; i++) {
  const target = Math.round((MAX_RPS * i) / 10);
  stages.push({ target, duration: "5s" });
  stages.push({ target, duration: `${stepSeconds - 5}s` });
}
if (HOLD_MINUTES > 0) {
  stages.push({
    target: MAX_RPS,
    duration: `${Math.round(HOLD_MINUTES * 60)}s`,
  });
}

const thresholds = {
  // reported, never aborting: overload is the point of this run
  "submission_outcomes{outcome:server_error}": ["count<1000000000"],
  submissions_saved: ["count>=0"],
};
if (ABORT_P95_MS > 0) {
  thresholds.http_req_duration = [
    {
      threshold: `p(95)<${ABORT_P95_MS}`,
      abortOnFail: true,
      delayAbortEval: "15s",
    },
  ];
}

export const options = {
  scenarios: {
    submissions: {
      executor: "ramping-arrival-rate",
      startRate: 1,
      timeUnit: "1s",
      preAllocatedVUs: 200,
      maxVUs: MAX_VUS,
      stages,
      // wait for the answers still in flight when the ramp ends
      gracefulStop: "90s",
    },
  },
  thresholds,
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
};

function outcomeOf(res) {
  if (res.status === 200) return "saved";
  if (res.status === 0 || res.status >= 500) return "server_error";
  const body = res.body || "";
  if (body.indexOf("spacing") !== -1 || body.indexOf("Invalid result") !== -1)
    return "rejected_spacing";
  if (res.status === 429) return "rate_limited";
  return `rejected_${res.status}`;
}

export default function () {
  const n = exec.scenario.iterationInTest;
  const account = n % TOKENS.length;
  const index =
    account * PER_ACCOUNT + (Math.floor(n / TOKENS.length) % PER_ACCOUNT);
  const result = SUBMISSIONS[index];

  const res = http.post(`${BASE_URL}/results`, JSON.stringify({ result }), {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKENS[account]}`,
    },
    // a queued request may wait long, it is only lost if it waits past this
    timeout: "60s",
    tags: { name: "POST /results" },
    responseCallback: http.expectedStatuses({ min: 200, max: 499 }),
  });
  const outcome = outcomeOf(res);
  outcomes.add(1, { outcome, status: String(res.status) });
  if (outcome === "saved") saves.add(1);
  check(res, { "not a server error": () => outcome !== "server_error" });
}
