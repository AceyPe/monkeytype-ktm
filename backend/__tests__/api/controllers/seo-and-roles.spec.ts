import { describe, it, expect, beforeEach, vi } from "vitest";
import { DEFAULT_SEO } from "@monkeytype/schemas/seo";
import { setup } from "../../__testData__/controller-test";
import * as Db from "../../../src/init/db";
import * as AdminUidsDal from "../../../src/dal/admin-uids";
import * as UserDal from "../../../src/dal/user";
import * as LogsDal from "../../../src/dal/logs";
import * as SeoDal from "../../../src/dal/seo";

const { mockApp, uid } = setup();

describe("SEO", () => {
  const isAdminMock = vi.spyOn(AdminUidsDal, "isAdmin");
  const updateMock = vi.spyOn(SeoDal, "updateSeo");

  beforeEach(() => {
    vi.clearAllMocks();
    isAdminMock.mockResolvedValue(true);
    updateMock.mockResolvedValue();
  });

  it("is public and falls back to the defaults", async () => {
    vi.spyOn(Db, "collection").mockReturnValue({
      findOne: async () => null,
    } as never);
    const res = await mockApp.get("/seo").expect(200);
    expect(res.body.data).toEqual(DEFAULT_SEO);
  });

  it("lets admins save every page", async () => {
    const settings = structuredClone(DEFAULT_SEO);
    settings.pages.about.title = "About us";
    await mockApp
      .put("/seo")
      .set("Authorization", `Bearer ${uid}`)
      .send(settings)
      .expect(200);
    expect(updateMock).toHaveBeenCalledWith(settings);
  });

  it("needs every page", async () => {
    const { about: _about, ...pages } = DEFAULT_SEO.pages;
    await mockApp
      .put("/seo")
      .set("Authorization", `Bearer ${uid}`)
      .send({ ...DEFAULT_SEO, pages })
      .expect(422);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects non admins", async () => {
    isAdminMock.mockResolvedValue(false);
    await mockApp
      .put("/seo")
      .set("Authorization", `Bearer ${uid}`)
      .send(DEFAULT_SEO)
      .expect(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("mini-contest creator role", () => {
  const isAdminMock = vi.spyOn(AdminUidsDal, "isAdmin");
  const roleMock = vi.spyOn(AdminUidsDal, "getDashboardRole");
  const setMock = vi.spyOn(UserDal, "setMiniContestCreatorRoleByUid");
  const removeMock = vi.spyOn(UserDal, "removeMiniContestCreatorRoleByUid");
  const target = "someone-else";

  beforeEach(() => {
    vi.clearAllMocks();
    // the request is made by an admin, the target user is checked separately
    isAdminMock.mockImplementation(async (checked) => checked === uid);
    roleMock.mockResolvedValue("miniContestCreator");
    setMock.mockResolvedValue("updated");
    removeMock.mockResolvedValue(true);
    vi.spyOn(LogsDal, "addImportantLog").mockResolvedValue();
  });

  it("reports the role in the admin status", async () => {
    const res = await mockApp
      .get("/users/adminStatus")
      .set("Authorization", `Bearer ${uid}`)
      .expect(200);
    expect(res.body.data).toEqual({
      isAdmin: false,
      isMiniContestCreator: true,
    });
  });

  it("is given by admins", async () => {
    await mockApp
      .post("/users/mini-contest-creator/set")
      .set("Authorization", `Bearer ${uid}`)
      .send({ uid: target })
      .expect(200);
    expect(setMock).toHaveBeenCalledWith(target);
  });

  it("is not given to admins", async () => {
    isAdminMock.mockResolvedValue(true);
    const res = await mockApp
      .post("/users/mini-contest-creator/set")
      .set("Authorization", `Bearer ${uid}`)
      .send({ uid: target })
      .expect(409);
    expect(res.body.message).toContain("remove their admin role first");
    expect(setMock).not.toHaveBeenCalled();
  });

  it("is taken away by admins", async () => {
    await mockApp
      .post("/users/mini-contest-creator/remove")
      .set("Authorization", `Bearer ${uid}`)
      .send({ uid: target })
      .expect(200);
    expect(removeMock).toHaveBeenCalledWith(target);
  });

  it.each(["set", "remove"])("cannot be %s by non admins", async (action) => {
    isAdminMock.mockResolvedValue(false);
    await mockApp
      .post(`/users/mini-contest-creator/${action}`)
      .set("Authorization", `Bearer ${uid}`)
      .send({ uid: target })
      .expect(403);
    expect(setMock).not.toHaveBeenCalled();
    expect(removeMock).not.toHaveBeenCalled();
  });
});
