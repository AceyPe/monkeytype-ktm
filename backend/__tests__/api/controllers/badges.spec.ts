import { describe, it, expect, beforeEach, vi } from "vitest";
import { setup } from "../../__testData__/controller-test";
import * as AdminUidsDal from "../../../src/dal/admin-uids";
import * as BadgesDal from "../../../src/dal/badges";
import * as UserDal from "../../../src/dal/user";
import MonkeyError from "../../../src/utils/error";
import { DEFAULT_BADGES } from "@monkeytype/schemas/badges";

const { mockApp, uid } = setup();

const badge = {
  name: "Volunteer",
  description: "Helped run the marathon",
  icon: "fa-hands-helping",
  color: "white",
  background: "linear-gradient(45deg, #1f6feb 0%, #0d1117 100%)",
};

describe("BadgesController", () => {
  const isAdminMock = vi.spyOn(AdminUidsDal, "isAdmin");
  const getBadgesMock = vi.spyOn(BadgesDal, "getBadges");
  const requireBadgeMock = vi.spyOn(BadgesDal, "requireBadge");
  const createMock = vi.spyOn(BadgesDal, "createBadge");
  const updateMock = vi.spyOn(BadgesDal, "updateBadge");
  const deleteMock = vi.spyOn(BadgesDal, "deleteBadge");
  const holdersMock = vi.spyOn(UserDal, "getBadgeHolders");
  const grantMock = vi.spyOn(UserDal, "grantBadge");
  const revokeMock = vi.spyOn(UserDal, "revokeBadge");
  const removeAllMock = vi.spyOn(UserDal, "removeBadgeFromAllUsers");

  const auth = (req: ReturnType<typeof mockApp.get>) =>
    req.set("Authorization", `Bearer ${uid}`);

  beforeEach(() => {
    vi.clearAllMocks();
    isAdminMock.mockResolvedValue(true);
    getBadgesMock.mockResolvedValue(DEFAULT_BADGES);
    requireBadgeMock.mockResolvedValue({ ...badge, id: 18 });
    createMock.mockResolvedValue({ ...badge, id: 18 });
    updateMock.mockResolvedValue();
    deleteMock.mockResolvedValue();
    holdersMock.mockResolvedValue([]);
    grantMock.mockResolvedValue(true);
    revokeMock.mockResolvedValue(true);
    removeAllMock.mockResolvedValue();
  });

  it("lists badges without authentication", async () => {
    const res = await mockApp.get("/badges").expect(200);
    expect(res.body.data).toEqual(DEFAULT_BADGES);
  });

  it("creates a badge", async () => {
    const res = await auth(mockApp.post("/badges")).send(badge).expect(200);
    expect(res.body.data).toEqual({ ...badge, id: 18 });
    expect(createMock).toHaveBeenCalledWith(badge);
  });

  it.each([
    ["an empty name", { ...badge, name: " " }],
    ["a style that breaks out of the colour", { ...badge, color: "red; x: y" }],
    ["markup in the background", { ...badge, background: '"><script>' }],
    ["a non font awesome icon", { ...badge, icon: "fa-x onclick" }],
    ["an icon that is not offered", { ...badge, icon: "fa-ad" }],
    ["a custom style", { ...badge, customStyle: "animation: none" }],
  ])("rejects %s", async (_, body) => {
    await auth(mockApp.post("/badges")).send(body).expect(422);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("updates a badge", async () => {
    await auth(mockApp.patch("/badges/18"))
      .send({ ...badge, removeCustomStyle: true })
      .expect(200);
    expect(updateMock).toHaveBeenCalledWith(18, badge, true);
  });

  it("deletes a badge and takes it from its holders", async () => {
    await auth(mockApp.delete("/badges/18")).expect(200);
    expect(deleteMock).toHaveBeenCalledWith(18);
    expect(removeAllMock).toHaveBeenCalledWith(18);
  });

  it("does not touch users when the badge does not exist", async () => {
    deleteMock.mockRejectedValue(new MonkeyError(404, "Badge not found"));
    await auth(mockApp.delete("/badges/99")).expect(404);
    expect(removeAllMock).not.toHaveBeenCalled();
  });

  it("lists the holders of a badge", async () => {
    const holders = [{ uid: "u1", displayName: "Ada Lovelace" }];
    holdersMock.mockResolvedValue(holders);
    const res = await auth(mockApp.get("/badges/18/users")).expect(200);
    expect(res.body.data).toEqual(holders);
    expect(holdersMock).toHaveBeenCalledWith(18);
  });

  it("grants a badge", async () => {
    const res = await auth(mockApp.post("/badges/18/users"))
      .send({ uid: "u1" })
      .expect(200);
    expect(res.body.message).toBe("Badge granted");
    expect(grantMock).toHaveBeenCalledWith("u1", 18);
  });

  it("reports when the user already has the badge", async () => {
    grantMock.mockResolvedValue(false);
    const res = await auth(mockApp.post("/badges/18/users"))
      .send({ uid: "u1" })
      .expect(200);
    expect(res.body.message).toBe("User already has this badge");
  });

  it("does not grant a badge that does not exist", async () => {
    requireBadgeMock.mockRejectedValue(new MonkeyError(404, "Badge not found"));
    await auth(mockApp.post("/badges/99/users"))
      .send({ uid: "u1" })
      .expect(404);
    expect(grantMock).not.toHaveBeenCalled();
  });

  it("revokes a badge", async () => {
    await auth(mockApp.delete("/badges/18/users/u1")).expect(200);
    expect(revokeMock).toHaveBeenCalledWith("u1", 18);
  });

  it("rejects a non numeric badge id", async () => {
    await auth(mockApp.delete("/badges/abc")).expect(422);
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it.each([
    ["post", "/badges"],
    ["patch", "/badges/18"],
    ["delete", "/badges/18"],
    ["get", "/badges/18/users"],
    ["post", "/badges/18/users"],
    ["delete", "/badges/18/users/u1"],
  ] as const)("rejects non admins on %s %s", async (method, path) => {
    isAdminMock.mockResolvedValue(false);
    const req = auth(mockApp[method](path));
    if (method === "post" || method === "patch") {
      req.send(path.endsWith("users") ? { uid: "u1" } : badge);
    }
    await req.expect(403);
    expect(createMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(deleteMock).not.toHaveBeenCalled();
    expect(grantMock).not.toHaveBeenCalled();
    expect(revokeMock).not.toHaveBeenCalled();
  });
});
