import { describe, it, expect, beforeEach, vi } from "vitest";
import { ObjectId } from "mongodb";
import { setup } from "../../__testData__/controller-test";
import * as Db from "../../../src/init/db";
import * as ContestDal from "../../../src/dal/contest";
import * as ContestRegistrationDal from "../../../src/dal/contest-registration";
import * as ContestResultDal from "../../../src/dal/contest-result";
import * as LogsDal from "../../../src/dal/logs";
import * as PublicDal from "../../../src/dal/public";
import * as UserDal from "../../../src/dal/user";
import {
  CONTEST_SUBMISSION_COOLDOWN_MS,
  enforceContestSubmissionCooldown,
  resetContestSubmissionCooldowns,
} from "../../../src/api/controllers/contest-result";

const { mockApp, uid } = setup();

const contestId = new ObjectId();

const result = {
  acc: 86,
  afkDuration: 5,
  bailedOut: false,
  blindMode: false,
  charStats: [400, 2, 3, 5],
  chartData: { wpm: [1, 2, 3], burst: [50, 55, 56], err: [0, 2, 0] },
  consistency: 23.5,
  difficulty: "normal",
  funbox: [],
  hash: "hash",
  incompleteTestSeconds: 2,
  incompleteTests: [{ acc: 75, seconds: 10 }],
  keyConsistency: 12,
  keyDuration: [0, 3, 5],
  keySpacing: [0, 2, 4],
  language: "english",
  lazyMode: false,
  mode: "time",
  mode2: "60",
  numbers: false,
  punctuation: false,
  rawWpm: 99,
  restartCount: 4,
  tags: [],
  testDuration: 60,
  timestamp: 1000,
  uid,
  wpmConsistency: 55,
  wpm: 80,
  stopOnLetter: false,
  charTotal: 5,
  keyOverlap: 7,
  lastKeyToEnd: 9,
  startToFirstKey: 11,
};

describe("Contest day auto registration", () => {
  const registerMock = vi.spyOn(ContestRegistrationDal, "register");
  const upsertMock = vi.spyOn(ContestResultDal, "upsertBestContestResult");
  const addLogMock = vi.spyOn(LogsDal, "addLog");
  const best = { wpm: 80, rawWpm: 99, acc: 86, consistency: 23.5 };

  beforeEach(() => {
    vi.clearAllMocks();
    resetContestSubmissionCooldowns();
    vi.spyOn(ContestDal, "requireTodaysContest").mockResolvedValue({
      _id: contestId,
      title: "KTM",
      date: Date.now() - 60_000,
      prizes: [{ fromPosition: 1, reward: "$300" }],
      createdAt: 0,
      leaderboardPublic: false,
    });
    vi.spyOn(ContestDal, "getContestEndMs").mockReturnValue(
      Date.now() + 60_000,
    );
    vi.spyOn(Db, "collection").mockReturnValue({
      insertOne: async () => ({ insertedId: new ObjectId() }),
    } as never);
    vi.spyOn(UserDal, "getUser").mockResolvedValue({
      uid,
      name: "bob",
    } as Awaited<ReturnType<typeof UserDal.getUser>>);
    vi.spyOn(UserDal, "updateTypingStats").mockResolvedValue();
    vi.spyOn(PublicDal, "updateStats").mockResolvedValue(true);
    vi.spyOn(
      ContestResultDal,
      "getLastContestResultTimestamp",
    ).mockResolvedValue(undefined);
    addLogMock.mockResolvedValue();
    upsertMock.mockResolvedValue({
      insertedId: new ObjectId(),
      improved: true,
      best,
    });
    registerMock.mockResolvedValue();
  });

  it("registers a user once they join today's contest", async () => {
    await mockApp
      .post("/contests/today/result")
      .set("Authorization", `Bearer ${uid}`)
      .send({ result })
      .expect(200);

    expect(registerMock).toHaveBeenCalledWith(contestId.toHexString(), uid);
  });

  it("does not register when the result is rejected", async () => {
    await mockApp
      .post("/contests/today/result")
      .set("Authorization", `Bearer ${uid}`)
      .send({ result: { ...result, acc: 50 } })
      .expect(400);

    expect(registerMock).not.toHaveBeenCalled();
  });

  it("still saves the result if registering fails", async () => {
    registerMock.mockRejectedValue(new Error("db down"));

    const { body } = await mockApp
      .post("/contests/today/result")
      .set("Authorization", `Bearer ${uid}`)
      .send({ result })
      .expect(200);

    expect(body.data.best).toEqual(best);
    expect(addLogMock).toHaveBeenCalledWith(
      "contest_auto_registration_failed",
      expect.objectContaining({ contestId: contestId.toHexString() }),
      uid,
    );
  });

  it("allows one submission every 50 seconds", async () => {
    await mockApp
      .post("/contests/today/result")
      .set("Authorization", `Bearer ${uid}`)
      .send({ result })
      .expect(200);

    const { body } = await mockApp
      .post("/contests/today/result")
      .set("Authorization", `Bearer ${uid}`)
      .send({ result })
      .expect(429);

    expect(body.message).toContain("one contest test every 50 seconds");
    expect(upsertMock).toHaveBeenCalledTimes(1);
  });
});

describe("enforceContestSubmissionCooldown", () => {
  beforeEach(() => resetContestSubmissionCooldowns());

  it("blocks until the cooldown has passed", () => {
    enforceContestSubmissionCooldown("a", 0);
    expect(() =>
      enforceContestSubmissionCooldown("a", CONTEST_SUBMISSION_COOLDOWN_MS - 1),
    ).toThrow("try again in 1s");
    expect(() =>
      enforceContestSubmissionCooldown("a", CONTEST_SUBMISSION_COOLDOWN_MS),
    ).not.toThrow();
  });

  it("tracks each user separately", () => {
    enforceContestSubmissionCooldown("a", 0);
    expect(() => enforceContestSubmissionCooldown("b", 1000)).not.toThrow();
  });
});
