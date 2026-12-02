import { describe, it, expect, beforeEach, vi } from "vitest";
import { setup } from "../../__testData__/controller-test";
import * as ContestDal from "../../../src/dal/contest";
import * as ContestRegistrationDal from "../../../src/dal/contest-registration";
import * as UserDal from "../../../src/dal/user";
import * as AdminUidsDal from "../../../src/dal/admin-uids";
import MonkeyError from "../../../src/utils/error";
import { ObjectId } from "mongodb";

const { mockApp, uid } = setup();

const contestId = new ObjectId().toHexString();

function mockContest(date: number): void {
  vi.spyOn(ContestDal, "requireContest").mockResolvedValue({
    _id: new ObjectId(contestId),
    title: "KTM",
    date,
    prizes: [{ fromPosition: 1, reward: "$300" }],
    createdAt: 0,
    leaderboardPublic: false,
  });
}

describe("Contest registration", () => {
  const registerMock = vi.spyOn(ContestRegistrationDal, "register");
  const isRegisteredMock = vi.spyOn(ContestRegistrationDal, "isRegistered");
  const getPartialUserMock = vi.spyOn(UserDal, "getPartialUser");

  beforeEach(() => {
    vi.clearAllMocks();
    registerMock.mockResolvedValue();
    mockContest(Date.now() + 60_000);
  });

  describe("register", () => {
    it("registers an active IEEE member", async () => {
      getPartialUserMock.mockResolvedValue({ status: "AC" });

      await mockApp
        .post(`/contests/${contestId}/registration`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);

      expect(registerMock).toHaveBeenCalledWith(contestId, uid);
    });

    it.each([["IN"], [undefined]])(
      "rejects members with status %s",
      async (status) => {
        getPartialUserMock.mockResolvedValue({ status });

        const { body } = await mockApp
          .post(`/contests/${contestId}/registration`)
          .set("Authorization", `Bearer ${uid}`)
          .expect(403);

        expect(body.message).toContain("active IEEE membership");
        expect(registerMock).not.toHaveBeenCalled();
      },
    );

    it("rejects a contest that already started", async () => {
      mockContest(Date.now() - 1000);
      getPartialUserMock.mockResolvedValue({ status: "AC" });

      await mockApp
        .post(`/contests/${contestId}/registration`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(409);
      expect(registerMock).not.toHaveBeenCalled();
    });

    it("rejects an unknown contest", async () => {
      vi.spyOn(ContestDal, "requireContest").mockRejectedValue(
        new MonkeyError(404, "Contest not found"),
      );

      await mockApp
        .post(`/contests/${contestId}/registration`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(404);
      expect(registerMock).not.toHaveBeenCalled();
    });

    it("rejects unauthenticated requests", async () => {
      await mockApp.post(`/contests/${contestId}/registration`).expect(401);
      expect(registerMock).not.toHaveBeenCalled();
    });
  });

  describe("get registration", () => {
    it("returns whether the user is registered", async () => {
      isRegisteredMock.mockResolvedValue(true);

      const { body } = await mockApp
        .get(`/contests/${contestId}/registration`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);

      expect(body.data).toEqual({ registered: true });
      expect(isRegisteredMock).toHaveBeenCalledWith(contestId, uid);
    });
  });

  describe("get registered users", () => {
    const isAdminMock = vi.spyOn(AdminUidsDal, "isAdmin");

    it("joins stored ids with the users' data", async () => {
      isAdminMock.mockResolvedValue(true);
      vi.spyOn(ContestRegistrationDal, "getRegistrations").mockResolvedValue([
        { uid: "member-1", registeredAt: 1000 },
        { uid: "removed", registeredAt: 2000 },
      ]);
      const getUsersMock = vi
        .spyOn(UserDal, "getUsersForAdminByUids")
        .mockResolvedValue(
          new Map([
            [
              "member-1",
              {
                displayName: "Ada Lovelace",
                email: "ada@ieee.org",
                geocode: "R80001",
                grade: "Member",
                status: "AC",
              },
            ],
          ]),
        );

      const { body } = await mockApp
        .get(`/contests/${contestId}/registrations`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);

      expect(getUsersMock).toHaveBeenCalledWith(["member-1", "removed"]);
      expect(body.data).toEqual([
        {
          uid: "member-1",
          displayName: "Ada Lovelace",
          email: "ada@ieee.org",
          geocode: "R80001",
          grade: "Member",
          status: "AC",
          registeredAt: 1000,
          userFound: true,
        },
        {
          uid: "removed",
          displayName: "",
          registeredAt: 2000,
          userFound: false,
        },
      ]);
    });

    it("rejects non admins", async () => {
      isAdminMock.mockResolvedValue(false);
      await mockApp
        .get(`/contests/${contestId}/registrations`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(403);
    });
  });
});
