import { describe, it, expect, beforeEach, vi } from "vitest";
import { ObjectId } from "mongodb";
import { getCurrentDayTimestamp } from "@monkeytype/util/date-and-time";
import { reviewAttempt } from "../../src/anticheat/review";
import * as Store from "../../src/anticheat/store";
import * as Bans from "../../src/anticheat/leaderboard-bans";
import * as ContestResultDAL from "../../src/dal/contest-result";
import * as ResultDAL from "../../src/dal/result";
import * as UserDAL from "../../src/dal/user";
import * as DailyLeaderboards from "../../src/utils/daily-leaderboards";

const uid = "user1";
const admin = "admin1";
const evidenceId = new ObjectId().toHexString();
const dailyConfig = { enabled: true } as any;

const result = {
  _id: new ObjectId(),
  uid,
  wpm: 120,
  rawWpm: 125,
  acc: 97,
  consistency: 80,
  mode: "time",
  mode2: "60",
  timestamp: 1000,
  // language, difficulty, ... omitted: defaults stripped like buildDbResult
} as any;

function evidence(
  review: Partial<Store.HeldAttempt> & Pick<Store.HeldAttempt, "leaderboard">,
) {
  return {
    _id: new ObjectId(evidenceId),
    uid,
    review: { status: "pending", result, ...review },
  } as any;
}

const contest = { kind: "contest" as const, contestId: "c1" };
const practice = {
  kind: "practice" as const,
  language: "english",
  mode: "time",
  mode2: "60",
};

describe("reviewAttempt", () => {
  const getEvidence = vi.spyOn(Store, "getEvidenceById");
  const setStatus = vi.spyOn(Store, "setReviewStatus").mockResolvedValue();
  const forgive = vi.spyOn(Store, "forgiveSuspicious").mockResolvedValue();
  const upsert = vi
    .spyOn(ContestResultDAL, "upsertBestContestResult")
    .mockResolvedValue({} as any);
  const addBan = vi.spyOn(Bans, "addBan").mockResolvedValue();
  const removeBan = vi.spyOn(Bans, "removeBan").mockResolvedValue();
  const getUser = vi
    .spyOn(UserDAL, "getPartialUser")
    .mockResolvedValue({ uid, name: "user" } as any);
  const checkIfPb = vi.spyOn(UserDAL, "checkIfPb");
  const markPb = vi.spyOn(ResultDAL, "markResultAsPb").mockResolvedValue();
  const dailyAdd = vi.fn().mockResolvedValue(1);
  const getDaily = vi
    .spyOn(DailyLeaderboards, "getDailyLeaderboard")
    .mockReturnValue({ addResult: dailyAdd } as any);

  beforeEach(() => {
    for (const m of [
      getEvidence,
      setStatus,
      forgive,
      upsert,
      addBan,
      removeBan,
      getUser,
      checkIfPb,
      markPb,
      dailyAdd,
      getDaily,
    ]) {
      m.mockClear();
    }
    checkIfPb.mockResolvedValue(true);
  });

  const status = () => setStatus.mock.calls[0]?.[1];

  it("refuses attempts that were not held", async () => {
    getEvidence.mockResolvedValue({ _id: new ObjectId(), uid } as any);
    await expect(
      reviewAttempt(evidenceId, "accept", admin, dailyConfig),
    ).rejects.toThrow("not held");
  });

  describe("contest", () => {
    it("accept puts the attempt on the leaderboard and forgives it", async () => {
      getEvidence.mockResolvedValue(evidence({ leaderboard: contest }));
      await reviewAttempt(evidenceId, "accept", admin, dailyConfig);
      expect(upsert).toHaveBeenCalledWith(uid, "c1", result);
      expect(status()).toBe("accepted");
      expect(forgive).toHaveBeenCalledWith(uid);
    });

    it("ban removes the user from that contest's leaderboard", async () => {
      getEvidence.mockResolvedValue(evidence({ leaderboard: contest }));
      await reviewAttempt(evidenceId, "ban", admin, dailyConfig);
      expect(addBan).toHaveBeenCalledWith(uid, "contest:c1", admin, evidenceId);
      expect(status()).toBe("banned");
      expect(upsert).not.toHaveBeenCalled();
    });

    it("unban lifts the ban and keeps the attempt off", async () => {
      getEvidence.mockResolvedValue(
        evidence({ leaderboard: contest, status: "banned" }),
      );
      await reviewAttempt(evidenceId, "unban", admin, dailyConfig);
      expect(removeBan).toHaveBeenCalledWith(uid, "contest:c1");
      expect(status()).toBe("kept");
    });
  });

  describe("practice", () => {
    it("ban only rejects this attempt", async () => {
      getEvidence.mockResolvedValue(evidence({ leaderboard: practice }));
      await reviewAttempt(evidenceId, "ban", admin, dailyConfig);
      expect(addBan).not.toHaveBeenCalled();
      expect(status()).toBe("banned");
    });

    it("accept counts the personal best (with defaults restored) and joins today's daily leaderboard", async () => {
      getEvidence.mockResolvedValue(
        evidence({
          leaderboard: practice,
          resultId: "r1",
          dayTimestamp: getCurrentDayTimestamp(),
          pbEligible: true,
          dailyEligible: true,
        }),
      );
      await reviewAttempt(evidenceId, "accept", admin, dailyConfig);

      const pbResult = checkIfPb.mock.calls[0]?.[2] as any;
      expect(pbResult).toMatchObject({
        wpm: 120,
        language: "english",
        difficulty: "normal",
        lazyMode: false,
        numbers: false,
        punctuation: false,
        funbox: [],
      });
      expect(markPb).toHaveBeenCalledWith(uid, "r1");
      expect(getDaily).toHaveBeenCalledWith(
        "english",
        "time",
        "60",
        dailyConfig,
      );
      expect(dailyAdd).toHaveBeenCalledWith(
        expect.objectContaining({ uid, wpm: 120, acc: 97 }),
        dailyConfig,
      );
      expect(status()).toBe("accepted");
    });

    it("accept leaves a past day's daily leaderboard alone", async () => {
      getEvidence.mockResolvedValue(
        evidence({
          leaderboard: practice,
          dayTimestamp: getCurrentDayTimestamp() - 86_400_000,
          pbEligible: true,
          dailyEligible: true,
        }),
      );
      await reviewAttempt(evidenceId, "accept", admin, dailyConfig);
      expect(checkIfPb).toHaveBeenCalled();
      expect(dailyAdd).not.toHaveBeenCalled();
    });

    it("accept does not make a personal best of an ineligible attempt", async () => {
      getEvidence.mockResolvedValue(
        evidence({ leaderboard: practice, pbEligible: false }),
      );
      await reviewAttempt(evidenceId, "accept", admin, dailyConfig);
      expect(checkIfPb).not.toHaveBeenCalled();
      expect(status()).toBe("accepted");
    });
  });

  it("an accepted attempt can't be kept or banned afterwards", async () => {
    getEvidence.mockResolvedValue(
      evidence({ leaderboard: contest, status: "accepted" }),
    );
    await expect(
      reviewAttempt(evidenceId, "keep", admin, dailyConfig),
    ).rejects.toThrow("already accepted");
    await expect(
      reviewAttempt(evidenceId, "accept", admin, dailyConfig),
    ).resolves.toBe("Already accepted");
    expect(upsert).not.toHaveBeenCalled();
  });
});
