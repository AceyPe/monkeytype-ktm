// Breakpoint test: raises the request rate step by step until the backend
// breaks (too many errors or too slow), then stops. Read-only requests only.
//
//   k6 run -e BASE_URL=https://api.ieeektm.org loadtest/breakpoint.js
//
// Optional:
//   -e MAX_RPS=2000        highest rate to try (requests per second)
//   -e RAMP_MINUTES=10     how long the climb from 0 to MAX_RPS takes
//   -e LEADERBOARD_ID=...  a contest/mini-contest id with a public leaderboard
//
// k6 aborts once, over the whole run so far, more than 5% of requests failed
// or the 95th percentile is above 3s. Those totals lag behind, so the exact
// breaking point is read from the per-second results:
//   k6 run --out json=results.json ... && python3 loadtest/analyze.py results.json

import http from "k6/http";
import { check } from "k6";

const BASE_URL = (__ENV.BASE_URL || "http://localhost:5005").replace(/\/$/, "");
const MAX_RPS = Number(__ENV.MAX_RPS || 2000);
const RAMP_MINUTES = Number(__ENV.RAMP_MINUTES || 10);
const LEADERBOARD_ID = __ENV.LEADERBOARD_ID || "";

// what a visitor's browser asks for, weighted roughly by how often
const ENDPOINTS = [
  { name: "health", path: "/", weight: 2 },
  { name: "configuration", path: "/configuration", weight: 3 },
  { name: "psas", path: "/psas", weight: 3 },
  { name: "contests", path: "/contests", weight: 2 },
  { name: "miniContestsPublic", path: "/mini-contests/public", weight: 2 },
  { name: "typingStats", path: "/public/typingStats", weight: 1 },
];
if (LEADERBOARD_ID !== "") {
  ENDPOINTS.push({
    name: "miniContestLeaderboard",
    path: `/mini-contests/${LEADERBOARD_ID}/leaderboard?page=0&pageSize=50`,
    weight: 3,
  });
}
const TOTAL_WEIGHT = ENDPOINTS.reduce((sum, e) => sum + e.weight, 0);

function pickEndpoint() {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const endpoint of ENDPOINTS) {
    roll -= endpoint.weight;
    if (roll <= 0) return endpoint;
  }
  return ENDPOINTS[0];
}

// ten equal steps up to MAX_RPS, each held for a tenth of the ramp time
const stepSeconds = Math.max(10, Math.round((RAMP_MINUTES * 60) / 10));
const stages = [];
for (let i = 1; i <= 10; i++) {
  const target = Math.round((MAX_RPS * i) / 10);
  stages.push({ target, duration: "10s" });
  stages.push({ target, duration: `${stepSeconds - 10}s` });
}

export const options = {
  scenarios: {
    breakpoint: {
      executor: "ramping-arrival-rate",
      startRate: 1,
      timeUnit: "1s",
      preAllocatedVUs: 100,
      maxVUs: 3000,
      stages,
    },
  },
  thresholds: {
    http_req_failed: [
      { threshold: "rate<0.05", abortOnFail: true, delayAbortEval: "10s" },
    ],
    http_req_duration: [
      { threshold: "p(95)<3000", abortOnFail: true, delayAbortEval: "10s" },
    ],
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  discardResponseBodies: true,
};

export default function () {
  const endpoint = pickEndpoint();
  const res = http.get(`${BASE_URL}${endpoint.path}`, {
    tags: { endpoint: endpoint.name },
    timeout: "10s",
  });
  check(res, { "status is 2xx": (r) => r.status >= 200 && r.status < 300 });
}
