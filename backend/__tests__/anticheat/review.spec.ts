import { describe, it, expect, beforeEach, vi } from "vitest";
import { ObjectId } from "mongodb";
import { getCurrentDayTimestamp } from "@monkeytype/util/date-and-time";
import {
  rejectPendingForHiddenResult,
  reviewAttempt,
} from "../../src/anticheat/review";
import * as Store from "../../src/anticheat/store";
import * as Bans from "../../src/anticheat/leaderboard-bans";
import * as ContestResultDAL from "../../src/dal/contest-result";
import * as ResultDAL from "../../src/dal/result";
import * as UserDAL from "../../src/dal/user";
import * as DailyLeaderboards from "../../src/utils/daily-leaderboards";
import * as HiddenResults from "../../src/utils/hidden-results";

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
  const stored = { ...result, _id: new ObjectId(), contest: { id: "c1" } };
  const findAttempt = vi
    .spyOn(ResultDAL, "findContestAttempt")
    .mockResolvedValue(stored);
  const getStored = vi.spyOn(ResultDAL, "getResult").mockResolvedValue(stored);
  const hide = vi.spyOn(HiddenResults, "hideResult").mockResolvedValue(null);
  const unhide = vi
    .spyOn(HiddenResults, "unhideResult")
    .mockResolvedValue(null);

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
      findAttempt,
      getStored,
      hide,
      unhide,
    ]) {
      m.mockClear();
    }
    checkIfPb.mockResolvedValue(true);
    findAttempt.mockResolvedValue(stored);
    getStored.mockResolvedValue(stored);
  });

  describe("hiding the attempt from the user", () => {
    it("reject hides the stored contest attempt", async () => {
      getEvidence.mockResolvedValue(evidence({ leaderboard: contest }));
      await reviewAttempt(evidenceId, "reject", admin, dailyConfig);
      expect(findAttempt).toHaveBeenCalledWith(uid, "c1", result.timestamp);
      expect(hide).toHaveBeenCalledWith(uid, stored._id, "anticheat");
    });

    it("ban hides the stored practice result", async () => {
      getEvidence.mockResolvedValue(
        evidence({ leaderboard: practice, resultId: "r1" }),
      );
      await reviewAttempt(evidenceId, "ban", admin, dailyConfig);
      expect(getStored).toHaveBeenCalledWith(uid, "r1", true);
      expect(hide).toHaveBeenCalledWith(uid, stored._id, "anticheat");
    });

    it("accept shows an attempt the review hid", async () => {
      findAttempt.mockResolvedValue({
        ...stored,
        hidden: { by: "anticheat", at: 1 },
      });
      getEvidence.mockResolvedValue(
        evidence({ leaderboard: contest, status: "rejected" }),
      );
      await reviewAttempt(evidenceId, "accept", admin, dailyConfig);
      expect(unhide).toHaveBeenCalledWith(uid, stored._id);
      expect(hide).not.toHaveBeenCalled();
    });

    it("accept keeps an attempt an admin hid by hand hidden", async () => {
      findAttempt.mockResolvedValue({
        ...stored,
        hidden: { by: "admin", at: 1 },
      });
      getEvidence.mockResolvedValue(evidence({ leaderboard: contest }));
      await reviewAttempt(evidenceId, "accept", admin, dailyConfig);
      expect(unhide).not.toHaveBeenCalled();
    });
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
      expect(status()).toBe("rejected");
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

  it("reject keeps the attempt off without banning the user", async () => {
    getEvidence.mockResolvedValue(evidence({ leaderboard: contest }));
    await reviewAttempt(evidenceId, "reject", admin, dailyConfig);
    expect(addBan).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(status()).toBe("rejected");
  });

  it("reject lifts a contest ban made from the attempt", async () => {
    getEvidence.mockResolvedValue(
      evidence({ leaderboard: contest, status: "banned" }),
    );
    await reviewAttempt(evidenceId, "reject", admin, dailyConfig);
    expect(removeBan).toHaveBeenCalledWith(uid, "contest:c1");
    expect(status()).toBe("rejected");
  });

  it("accepting a banned contest attempt lifts the ban", async () => {
    getEvidence.mockResolvedValue(
      evidence({ leaderboard: contest, status: "banned" }),
    );
    await reviewAttempt(evidenceId, "accept", admin, dailyConfig);
    expect(upsert).toHaveBeenCalled();
    expect(removeBan).toHaveBeenCalledWith(uid, "contest:c1");
    expect(status()).toBe("accepted");
  });

  it("an accepted attempt can't be banned afterwards", async () => {
    getEvidence.mockResolvedValue(
      evidence({ leaderboard: contest, status: "accepted" }),
    );
    await expect(
      reviewAttempt(evidenceId, "ban", admin, dailyConfig),
    ).rejects.toThrow("already accepted");
    await expect(
      reviewAttempt(evidenceId, "accept", admin, dailyConfig),
    ).resolves.toBe("Already accepted");
    expect(upsert).not.toHaveBeenCalled();
  });

  describe("rejecting an accepted attempt", () => {
    const unforgive = vi
      .spyOn(Store, "unforgiveSuspicious")
      .mockResolvedValue();
    const getBest = vi.spyOn(ContestResultDAL, "getBestContestResult");
    const setBest = vi
      .spyOn(ContestResultDAL, "setBestContestResult")
      .mockResolvedValue();
    const unaccepted = vi
      .spyOn(Store, "getUnacceptedContestTimestamps")
      .mockResolvedValue([]);
    const history = vi.spyOn(ResultDAL, "getContestHistory");
    const unmarkPb = vi
      .spyOn(ResultDAL, "unmarkResultAsPb")
      .mockResolvedValue();
    const pbResults = vi.spyOn(ResultDAL, "getPbResults");
    const setPbs = vi.spyOn(UserDAL, "setPersonalBests").mockResolvedValue();

    beforeEach(() => {
      for (const m of [
        unforgive,
        getBest,
        setBest,
        history,
        pbResults,
        setPbs,
      ]) {
        m.mockClear();
      }
    });

    it("contest: the best falls back to the next best attempt that wasn't held back", async () => {
      getEvidence.mockResolvedValue(
        evidence({ leaderboard: contest, status: "accepted" }),
      );
      getBest.mockResolvedValue({ ...result, contestId: "c1" });
      unaccepted.mockResolvedValue([3000]);
      const slow = { ...result, _id: new ObjectId(), wpm: 80, timestamp: 2000 };
      const heldBack = {
        ...result,
        _id: new ObjectId(),
        wpm: 150,
        timestamp: 3000,
      };
      history.mockResolvedValue([result, slow, heldBack]);

      await reviewAttempt(evidenceId, "reject", admin, dailyConfig);
      expect(setBest).toHaveBeenCalledWith(uid, "c1", slow);
      expect(status()).toBe("rejected");
      expect(unforgive).toHaveBeenCalledWith(uid);
    });

    it("contest: leaves the best alone when a later attempt beat it", async () => {
      getEvidence.mockResolvedValue(
        evidence({ leaderboard: contest, status: "accepted" }),
      );
      getBest.mockResolvedValue({
        ...result,
        timestamp: 5000,
        contestId: "c1",
      });
      await reviewAttempt(evidenceId, "reject", admin, dailyConfig);
      expect(setBest).not.toHaveBeenCalled();
      expect(status()).toBe("rejected");
    });

    it("practice: the personal best falls back and the daily entry is removed", async () => {
      const pb = (wpm: number) => ({
        wpm,
        acc: 97,
        raw: 125,
        consistency: 80,
        language: "english",
        difficulty: "normal",
        punctuation: false,
        numbers: false,
        lazyMode: false,
        timestamp: 1,
      });
      getUser.mockResolvedValueOnce({
        uid,
        personalBests: { time: { "60": [pb(120)] } },
        lbPersonalBests: { time: { "60": { english: pb(120) } } },
      } as any);
      const earlier = {
        ...result,
        _id: new ObjectId(),
        wpm: 90,
        rawWpm: 95,
        timestamp: 500,
        isPb: true,
      };
      pbResults.mockResolvedValue([earlier]);
      const dailyRemove = vi.fn().mockResolvedValue(true);
      getDaily.mockReturnValueOnce({ removeResult: dailyRemove } as any);
      getEvidence.mockResolvedValue(
        evidence({
          leaderboard: practice,
          status: "accepted",
          resultId: "r1",
          pbEligible: true,
          dailyEligible: true,
          dayTimestamp: getCurrentDayTimestamp(),
        }),
      );

      await reviewAttempt(evidenceId, "reject", admin, dailyConfig);

      expect(unmarkPb).toHaveBeenCalledWith(uid, "r1");
      const [, pbs, lbPbs] = setPbs.mock.calls[0] as any;
      expect(pbs.time["60"]).toHaveLength(1);
      expect(pbs.time["60"][0].wpm).toBe(90);
      expect(lbPbs.time["60"].english.wpm).toBe(90);
      expect(dailyRemove).toHaveBeenCalledWith(uid, 1000, dailyConfig);
      expect(status()).toBe("rejected");
    });
  });

  describe("an admin hiding a test", () => {
    const findPending = vi.spyOn(Store, "findPendingForResult");

    it("rejects the attempt still waiting for review", async () => {
      findPending.mockResolvedValueOnce([new ObjectId(evidenceId)]);
      getEvidence.mockResolvedValue(
        evidence({ leaderboard: practice, resultId: "r1" }),
      );

      const rejected = await rejectPendingForHiddenResult(
        uid,
        stored,
        admin,
        dailyConfig,
      );

      expect(rejected).toBe(1);
      expect(findPending).toHaveBeenCalledWith(uid, stored);
      expect(setStatus).toHaveBeenCalledWith(
        new ObjectId(evidenceId),
        "rejected",
        admin,
      );
    });

    it("does nothing when no attempt is waiting", async () => {
      findPending.mockResolvedValueOnce([]);
      const rejected = await rejectPendingForHiddenResult(
        uid,
        stored,
        admin,
        dailyConfig,
      );
      expect(rejected).toBe(0);
      expect(setStatus).not.toHaveBeenCalled();
    });
  });
});
