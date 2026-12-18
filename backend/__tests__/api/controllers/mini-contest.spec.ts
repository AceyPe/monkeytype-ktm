import { describe, it, expect, beforeEach, vi } from "vitest";
import { ObjectId } from "mongodb";
import {
  getMiniContestStatus,
  MiniContestSlugSchema,
} from "@monkeytype/schemas/contests";
import { DEFAULT_SEO } from "@monkeytype/schemas/seo";
import { setup } from "../../__testData__/controller-test";
import * as Db from "../../../src/init/db";
import * as AdminUidsDal from "../../../src/dal/admin-uids";
import * as ContestDal from "../../../src/dal/contest";
import * as ContestResultDal from "../../../src/dal/contest-result";
import * as LogsDal from "../../../src/dal/logs";
import * as PublicDal from "../../../src/dal/public";
import * as UserDal from "../../../src/dal/user";
import * as MiniContestDal from "../../../src/dal/mini-contest";
import { resetContestSubmissionCooldowns } from "../../../src/api/controllers/contest-result";

const { mockApp, uid } = setup();
// kept before the spies below replace it
const realCreateMiniContest = MiniContestDal.createMiniContest;

const slug = MiniContestDal.generateSlug();
const today = new Date().setUTCHours(0, 0, 0, 0);
const body = {
  title: "mini",
  date: today,
  prizes: [{ fromPosition: 1, reward: "cup" }],
};
const miniBody = { ...body, startMode: "auto", durationMinutes: 15 };
const contest: MiniContestDal.DBMiniContest = {
  ...body,
  _id: new ObjectId(),
  slug,
  createdAt: 1,
  leaderboardPublic: true,
};
const id = contest._id.toHexString();

const result = {
  acc: 86,
  afkDuration: 5,
  bailedOut: false,
  blindMode: false,
  // 400 correct chars in 60s = 80 wpm (the anticheat rejects wpm the chars can't support)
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

describe("MiniContestController", () => {
  const isAdminMock = vi.spyOn(AdminUidsDal, "isAdmin");
  const canManageMock = vi.spyOn(AdminUidsDal, "canManageMiniContests");
  const getAllMock = vi.spyOn(MiniContestDal, "getMiniContests");
  const getPublicMock = vi.spyOn(MiniContestDal, "getPublicMiniContests");
  const createMock = vi.spyOn(MiniContestDal, "createMiniContest");
  const bySlugMock = vi.spyOn(MiniContestDal, "requireMiniContestBySlug");
  const requireMock = vi.spyOn(MiniContestDal, "requireMiniContest");
  const bestMock = vi.spyOn(ContestResultDal, "getBestContestResult");
  const leaderboardMock = vi.spyOn(ContestResultDal, "getContestLeaderboard");
  const todaysContestMock = vi.spyOn(ContestDal, "getTodaysContest");

  beforeEach(() => {
    vi.clearAllMocks();
    isAdminMock.mockResolvedValue(true);
    canManageMock.mockResolvedValue(true);
    getAllMock.mockResolvedValue([contest]);
    getPublicMock.mockResolvedValue([contest]);
    createMock.mockResolvedValue({ contestId: id, slug });
    bySlugMock.mockResolvedValue(contest);
    requireMock.mockResolvedValue(contest);
    bestMock.mockResolvedValue(null);
    leaderboardMock.mockResolvedValue({ entries: [], count: 0 });
  });

  it("generates valid and unique slugs", () => {
    const slugs = Array.from({ length: 200 }, MiniContestDal.generateSlug);
    for (const it of slugs) {
      expect(MiniContestSlugSchema.safeParse(it).success).toBe(true);
    }
    expect(new Set(slugs).size).toBe(200);
  });

  it("lists slugs for admins", async () => {
    const res = await mockApp
      .get("/mini-contests")
      .set("Authorization", `Bearer ${uid}`)
      .expect(200);
    expect(res.body.data).toEqual([{ ...contest, _id: id }]);
  });

  it("creates with a generated link", async () => {
    const res = await mockApp
      .post("/mini-contests")
      .set("Authorization", `Bearer ${uid}`)
      .send(miniBody)
      .expect(200);
    expect(res.body.data).toEqual({ contestId: id, slug });
    expect(createMock).toHaveBeenCalledWith(miniBody);
  });

  it("accepts a picked slug", async () => {
    await mockApp
      .post("/mini-contests")
      .set("Authorization", `Bearer ${uid}`)
      .send({ ...miniBody, slug: "ieee-day-2027" })
      .expect(200);
    expect(createMock).toHaveBeenCalledWith({
      ...miniBody,
      slug: "ieee-day-2027",
    });
  });

  it.each(["Has-Caps", "two--dashes", "-edge", "spa ce", "a".repeat(65)])(
    "rejects the slug %s",
    async (badSlug) => {
      await mockApp
        .post("/mini-contests")
        .set("Authorization", `Bearer ${uid}`)
        .send({ ...miniBody, slug: badSlug })
        .expect(422);
      expect(createMock).not.toHaveBeenCalled();
    },
  );

  it("requires a start mode and duration", async () => {
    await mockApp
      .post("/mini-contests")
      .set("Authorization", `Bearer ${uid}`)
      .send(body)
      .expect(422);
    expect(createMock).not.toHaveBeenCalled();
  });

  describe("slug is taken", () => {
    const mockSlugOwner = (owner: object | null): void => {
      vi.spyOn(Db, "collection").mockReturnValue({
        createIndex: async () => "slug_1",
        findOne: async () => owner,
      } as never);
    };

    it("on create", async () => {
      createMock.mockImplementation(realCreateMiniContest);
      mockSlugOwner(contest);
      const res = await mockApp
        .post("/mini-contests")
        .set("Authorization", `Bearer ${uid}`)
        .send({ ...miniBody, slug })
        .expect(409);
      expect(res.body.message).toBe("Slug is taken. Pick another.");
    });

    it("on update", async () => {
      mockSlugOwner(contest);
      const res = await mockApp
        .patch(`/mini-contests/${new ObjectId().toHexString()}`)
        .set("Authorization", `Bearer ${uid}`)
        .send({ ...miniBody, slug })
        .expect(409);
      expect(res.body.message).toBe("Slug is taken. Pick another.");
    });
  });

  describe("start", () => {
    const mockStored = (
      stored: Partial<MiniContestDal.DBMiniContest>,
      modifiedCount = 1,
    ): ReturnType<typeof vi.fn> => {
      const updateOne = vi.fn(async () => ({ matchedCount: 1, modifiedCount }));
      vi.spyOn(Db, "collection").mockReturnValue({
        findOne: async () => ({ ...contest, ...stored }),
        updateOne,
      } as never);
      return updateOne;
    };

    it("starts a manual mini-contest now", async () => {
      const updateOne = mockStored({ startMode: "manual" });
      await mockApp
        .post(`/mini-contests/${id}/start`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);
      expect(updateOne).toHaveBeenCalledWith(
        { _id: contest._id, startedAt: { $exists: false } },
        { $set: { startedAt: expect.any(Number) } },
      );
    });

    it.each([
      [
        { startMode: "auto" as const },
        "This mini-contest starts automatically",
      ],
      [
        { startMode: "manual" as const, startedAt: 5 },
        "This mini-contest has already been started",
      ],
    ])("refuses %o", async (stored, message) => {
      mockStored(stored);
      const res = await mockApp
        .post(`/mini-contests/${id}/start`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(409);
      expect(res.body.message).toBe(message);
    });

    it("rejects non admins", async () => {
      isAdminMock.mockResolvedValue(false);
      canManageMock.mockResolvedValue(false);
      await mockApp
        .post(`/mini-contests/${id}/start`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(403);
    });
  });

  describe("status", () => {
    const now = Date.UTC(2027, 0, 1, 12);
    const minute = 60 * 1000;

    it("runs an automatic one for its duration", () => {
      const auto = {
        date: now,
        startMode: "auto",
        durationMinutes: 15,
      } as const;
      expect(getMiniContestStatus(auto, now - 1)).toBe("scheduled");
      expect(getMiniContestStatus(auto, now)).toBe("active");
      expect(getMiniContestStatus(auto, now + 15 * minute - 1)).toBe("active");
      expect(getMiniContestStatus(auto, now + 15 * minute)).toBe("ended");
    });

    it("waits for a manual one to be started", () => {
      const manual = {
        date: 0,
        startMode: "manual",
        durationMinutes: 15,
      } as const;
      expect(getMiniContestStatus(manual, now)).toBe("waiting");
      const started = { ...manual, startedAt: now };
      expect(getMiniContestStatus(started, now + minute)).toBe("active");
      expect(getMiniContestStatus(started, now + 15 * minute)).toBe("ended");
    });

    it("runs an old one without a duration until the end of its day", () => {
      expect(getMiniContestStatus({ date: now }, now + 11 * 60 * minute)).toBe(
        "active",
      );
      expect(getMiniContestStatus({ date: now }, now + 12 * 60 * minute)).toBe(
        "ended",
      );
    });
  });

  it.each([
    ["get", "/mini-contests"],
    ["post", "/mini-contests"],
    ["patch", `/mini-contests/${id}`],
    ["delete", `/mini-contests/${id}`],
    ["patch", `/mini-contests/${id}/leaderboard-public`],
  ] as const)("rejects non admins on %s %s", async (method, path) => {
    isAdminMock.mockResolvedValue(false);
    canManageMock.mockResolvedValue(false);
    const req = mockApp[method](path).set("Authorization", `Bearer ${uid}`);
    if (method === "post") req.send(miniBody);
    if (method === "patch") {
      req.send(
        path.endsWith("public") ? { leaderboardPublic: true } : miniBody,
      );
    }
    await req.expect(403);
  });

  describe("mini-contest creators", () => {
    beforeEach(() => {
      isAdminMock.mockResolvedValue(false);
      canManageMock.mockResolvedValue(true);
    });

    it.each([
      ["get", "/mini-contests"],
      ["post", "/mini-contests"],
      ["patch", `/mini-contests/${id}`],
      ["delete", `/mini-contests/${id}`],
      ["patch", `/mini-contests/${id}/leaderboard-public`],
    ] as const)("can use %s %s", async (method, path) => {
      vi.spyOn(MiniContestDal, "updateMiniContest").mockResolvedValue();
      vi.spyOn(MiniContestDal, "deleteMiniContest").mockResolvedValue();
      vi.spyOn(
        MiniContestDal,
        "setMiniContestLeaderboardPublic",
      ).mockResolvedValue();
      const req = mockApp[method](path).set("Authorization", `Bearer ${uid}`);
      if (method === "post") req.send(miniBody);
      if (method === "patch") {
        req.send(
          path.endsWith("public") ? { leaderboardPublic: true } : miniBody,
        );
      }
      await req.expect(200);
    });

    it("sees private mini-contest leaderboards", async () => {
      requireMock.mockResolvedValue({ ...contest, leaderboardPublic: false });
      await mockApp
        .get(`/mini-contests/${id}/leaderboard`)
        .set("Authorization", `Bearer ${uid}`)
        .query({ page: 0, pageSize: 50 })
        .expect(200);
    });

    it.each([
      ["post", "/contests", body],
      ["get", "/users/list", undefined],
      ["put", "/seo", DEFAULT_SEO],
    ] as const)("cannot use %s %s", async (method, path, payload) => {
      const req = mockApp[method](path).set("Authorization", `Bearer ${uid}`);
      if (payload !== undefined) req.send(payload);
      await req.expect(403);
    });
  });

  it("does not reveal slugs publicly", async () => {
    const res = await mockApp.get("/mini-contests/public").expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain(slug);
  });

  it("requires authentication to open a link", async () => {
    await mockApp.get(`/mini-contests/link/${slug}`).expect(401);
  });

  it("opens a link for non admins", async () => {
    isAdminMock.mockResolvedValue(false);
    const res = await mockApp
      .get(`/mini-contests/link/${slug}`)
      .set("Authorization", `Bearer ${uid}`)
      .expect(200);
    expect(res.body.data.title).toBe("mini");
  });

  it("gets the best result of the linked mini-contest only", async () => {
    await mockApp
      .get(`/mini-contests/link/${slug}/result`)
      .set("Authorization", `Bearer ${uid}`)
      .expect(200);
    expect(bestMock).toHaveBeenCalledWith(uid, id);
    expect(todaysContestMock).not.toHaveBeenCalled();
  });

  it("shows public leaderboards to everyone", async () => {
    await mockApp
      .get(`/mini-contests/${id}/leaderboard`)
      .query({ page: 0, pageSize: 50 })
      .expect(200);
  });

  it("hides private leaderboards", async () => {
    requireMock.mockResolvedValue({ ...contest, leaderboardPublic: false });
    await mockApp
      .get(`/mini-contests/${id}/leaderboard`)
      .query({ page: 0, pageSize: 50 })
      .expect(403);
  });

  describe("submit result", () => {
    const upsertMock = vi.spyOn(ContestResultDal, "upsertBestContestResult");
    const insertOneMock = vi.fn(async () => ({ insertedId: new ObjectId() }));
    const userStatsMock = vi.spyOn(UserDal, "updateTypingStats");
    const siteStatsMock = vi.spyOn(PublicDal, "updateStats");
    const mockStoredContest = (
      date: number,
      extra: Partial<MiniContestDal.DBMiniContest> = {},
    ): void => {
      vi.spyOn(Db, "collection").mockReturnValue({
        createIndex: async () => "slug_1",
        findOne: async () => ({ ...contest, date, ...extra }),
        insertOne: insertOneMock,
      } as never);
    };
    const best = { wpm: 80, rawWpm: 99, acc: 86, consistency: 23.5 };

    beforeEach(() => {
      resetContestSubmissionCooldowns();
      vi.spyOn(UserDal, "getUser").mockResolvedValue({
        uid,
        name: "bob",
      } as Awaited<ReturnType<typeof UserDal.getUser>>);
      vi.spyOn(LogsDal, "addLog").mockResolvedValue();
      userStatsMock.mockReset().mockResolvedValue();
      siteStatsMock.mockReset().mockResolvedValue(true);
      vi.spyOn(
        ContestResultDal,
        "getLastContestResultTimestamp",
      ).mockResolvedValue(undefined);
      upsertMock.mockResolvedValue({
        insertedId: new ObjectId(),
        improved: true,
        best,
      });
    });

    it("saves against the linked mini-contest without a contest today", async () => {
      mockStoredContest(today);
      const res = await mockApp
        .post(`/mini-contests/link/${slug}/result`)
        .set("Authorization", `Bearer ${uid}`)
        .send({ result })
        .expect(200);
      expect(res.body.data.best).toEqual(best);
      expect(upsertMock).toHaveBeenCalledWith(uid, id, expect.anything());
      expect(todaysContestMock).not.toHaveBeenCalled();
      // every attempt is also kept in the user's test history
      expect(insertOneMock).toHaveBeenCalledWith(
        expect.objectContaining({
          uid,
          contest: { kind: "miniContest", id, title: contest.title },
        }),
      );
      // and counts toward the user's and the site's typing totals
      expect(userStatsMock).toHaveBeenCalledWith(
        uid,
        result.restartCount,
        expect.any(Number),
      );
      expect(siteStatsMock).toHaveBeenCalledWith(
        result.restartCount,
        expect.any(Number),
      );
    });

    it("rejects a result sent after the countdown hit 0", async () => {
      // a one-minute contest that ended 30 seconds ago
      mockStoredContest(Date.now() - 90_000, {
        startMode: "auto",
        durationMinutes: 1,
      });
      const res = await mockApp
        .post(`/mini-contests/link/${slug}/result`)
        .set("Authorization", `Bearer ${uid}`)
        .send({ result })
        .expect(403);
      expect(res.body.message).toBe(
        "This mini-contest is not active right now",
      );
      expect(upsertMock).not.toHaveBeenCalled();
      expect(userStatsMock).not.toHaveBeenCalled();
    });

    it.each([-86_400_000, 86_400_000])(
      "rejects when not active right now (offset %s)",
      async (offset) => {
        mockStoredContest(today + offset);
        const res = await mockApp
          .post(`/mini-contests/link/${slug}/result`)
          .set("Authorization", `Bearer ${uid}`)
          .send({ result })
          .expect(403);
        expect(res.body.message).toBe(
          "This mini-contest is not active right now",
        );
        expect(upsertMock).not.toHaveBeenCalled();
      },
    );

    it("rejects before its start time", async () => {
      mockStoredContest(Date.now() + 60 * 60 * 1000);
      const res = await mockApp
        .post(`/mini-contests/link/${slug}/result`)
        .set("Authorization", `Bearer ${uid}`)
        .send({ result })
        .expect(403);
      expect(res.body.message).toBe(
        "This mini-contest is not active right now",
      );
      expect(upsertMock).not.toHaveBeenCalled();
    });
  });
});
