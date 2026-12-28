import { describe, it, expect, beforeEach, vi } from "vitest";
import { ObjectId } from "mongodb";
import MonkeyError from "../../../src/utils/error";

vi.mock("../../../src/anticheat/review", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  reviewAttempt: vi.fn(),
  takeOffLeaderboards: vi.fn(),
  putBackOnLeaderboards: vi.fn(),
  rejectPendingForHiddenResult: vi.fn(),
}));
vi.mock("../../../src/utils/hidden-results", () => ({
  hideResult: vi.fn(),
  unhideResult: vi.fn(),
}));
vi.mock("../../../src/dal/logs", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  addLog: vi.fn(),
  addImportantLog: vi.fn(),
}));

const Review = await import("../../../src/anticheat/review");
const HiddenResults = await import("../../../src/utils/hidden-results");
const ResultDAL = await import("../../../src/dal/result");
const { reviewAnticheatAttempts } =
  await import("../../../src/api/controllers/admin");
const { setResultsHiddenAsAdmin } =
  await import("../../../src/api/controllers/result");

const admin = "admin1";
const uid = "user1";

function request<B, P>(body: B, params: P): any {
  return {
    body,
    params,
    query: undefined,
    ctx: {
      decodedToken: { uid: admin },
      configuration: { dailyLeaderboards: { enabled: true } },
    },
  };
}

describe("bulk admin endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("reviewAnticheatAttempts", () => {
    it("reviews each attempt once, in order, and reports each", async () => {
      const [a, b, c] = [1, 2, 3].map(() => new ObjectId().toHexString());
      vi.mocked(Review.reviewAttempt)
        .mockResolvedValueOnce("Attempt rejected")
        .mockRejectedValueOnce(new MonkeyError(404, "not held"))
        .mockResolvedValueOnce("Attempt rejected");

      const response = await reviewAnticheatAttempts(
        request({ evidenceIds: [a, b, a, c], action: "reject" }, undefined),
      );

      expect(
        vi.mocked(Review.reviewAttempt).mock.calls.map((it) => it[0]),
      ).toEqual([a, b, c]);
      expect(response.data.results).toEqual([
        { evidenceId: a, message: "Attempt rejected" },
        { evidenceId: b, error: "not held" },
        { evidenceId: c, message: "Attempt rejected" },
      ]);
      expect(response.message).toBe("2 of 3 attempts rejected");
    });

    it("lets an unexpected error through", async () => {
      vi.mocked(Review.reviewAttempt).mockRejectedValueOnce(new Error("db"));
      await expect(
        reviewAnticheatAttempts(
          request(
            { evidenceIds: [new ObjectId().toHexString()], action: "accept" },
            undefined,
          ),
        ),
      ).rejects.toThrow("db");
    });
  });

  describe("setResultsHiddenAsAdmin", () => {
    const getResult = vi.spyOn(ResultDAL, "getResult");

    it("hides each result, takes it off its leaderboards and reports each", async () => {
      const ok = new ObjectId();
      const missing = new ObjectId();
      const mark = { by: "admin" as const, at: 1 };
      const stored = { _id: ok, uid, wpm: 100, timestamp: 1 } as any;
      getResult.mockImplementation(async (_uid, id) => {
        if (id === missing.toHexString()) {
          throw new MonkeyError(404, "Result not found");
        }
        return { ...stored, hidden: mark };
      });
      vi.mocked(HiddenResults.hideResult).mockResolvedValue(stored);

      const response = await setResultsHiddenAsAdmin(
        request(
          {
            resultIds: [ok.toHexString(), missing.toHexString()],
            hidden: true,
          },
          { uid },
        ),
      );

      expect(HiddenResults.hideResult).toHaveBeenCalledTimes(1);
      expect(Review.takeOffLeaderboards).toHaveBeenCalledWith(
        uid,
        stored,
        expect.anything(),
      );
      expect(Review.rejectPendingForHiddenResult).toHaveBeenCalledTimes(1);
      expect(response.data.results).toEqual([
        { resultId: ok.toHexString(), hidden: mark },
        { resultId: missing.toHexString(), error: "Result not found" },
      ]);
      expect(response.message).toBe("1 of 2 results hidden");
    });

    it("shows results again and puts them back on their leaderboards", async () => {
      const id = new ObjectId();
      const stored = { _id: id, uid, wpm: 100, timestamp: 1 } as any;
      getResult.mockResolvedValue(stored);
      vi.mocked(HiddenResults.unhideResult).mockResolvedValue(stored);

      const response = await setResultsHiddenAsAdmin(
        request({ resultIds: [id.toHexString()], hidden: false }, { uid }),
      );

      expect(Review.putBackOnLeaderboards).toHaveBeenCalledWith(uid, stored);
      expect(response.data.results).toEqual([
        { resultId: id.toHexString(), hidden: null },
      ]);
    });
  });
});
