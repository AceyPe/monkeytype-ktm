import { describe, it, expect, beforeEach } from "vitest";
import * as DB from "../../../src/init/db";
import * as BadgesDal from "../../../src/dal/badges";
import * as UserDal from "../../../src/dal/user";
import { createUser } from "../../__testData__/users";
import { DEFAULT_BADGES } from "@monkeytype/schemas/badges";

const input = { name: "Volunteer", description: "Helped out" };

describe("BadgesDal", () => {
  beforeEach(async () => {
    await DB.collection("badges").deleteMany({});
  });

  it("returns the defaults until the first change", async () => {
    expect(await BadgesDal.getBadges()).toEqual(DEFAULT_BADGES);
  });

  it("creates badges with ids that are never reused", async () => {
    const maxDefaultId = Math.max(...DEFAULT_BADGES.map((it) => it.id));

    const first = await BadgesDal.createBadge(input);
    expect(first).toEqual({ ...input, id: maxDefaultId + 1 });

    await BadgesDal.deleteBadge(first.id);
    const second = await BadgesDal.createBadge(input);
    expect(second.id).toBe(maxDefaultId + 2);

    const ids = (await BadgesDal.getBadges()).map((it) => it.id);
    expect(ids).not.toContain(first.id);
    expect(ids).toContain(second.id);
    // the defaults were kept when the first badge was created
    expect(ids).toEqual(
      expect.arrayContaining(DEFAULT_BADGES.map((it) => it.id)),
    );
  });

  it("keeps the built-in animated style unless asked to remove it", async () => {
    const builtIn = DEFAULT_BADGES.find((it) => it.customStyle !== undefined);
    if (builtIn === undefined) throw new Error("no built-in style to test");
    const edit = { name: "Renamed", description: "New description" };

    await BadgesDal.updateBadge(builtIn.id, edit, false);
    expect(await BadgesDal.requireBadge(builtIn.id)).toEqual({
      ...edit,
      id: builtIn.id,
      customStyle: builtIn.customStyle,
    });

    await BadgesDal.updateBadge(builtIn.id, edit, true);
    expect(await BadgesDal.requireBadge(builtIn.id)).toEqual({
      ...edit,
      id: builtIn.id,
    });
  });

  it("throws 404 for unknown badges", async () => {
    await expect(BadgesDal.requireBadge(9999)).rejects.toThrow(
      "Badge not found",
    );
    await expect(BadgesDal.deleteBadge(9999)).rejects.toThrow(
      "Badge not found",
    );
    await expect(BadgesDal.updateBadge(9999, input, false)).rejects.toThrow(
      "Badge not found",
    );
  });
});

describe("UserDal badges", () => {
  it("selects the first badge and keeps the user's choice afterwards", async () => {
    const user = await createUser({ inventory: { badges: [] } });

    expect(await UserDal.grantBadge(user.uid, 1)).toBe(true);
    expect(await UserDal.grantBadge(user.uid, 2)).toBe(true);
    expect(await UserDal.grantBadge(user.uid, 2)).toBe(false);

    const { inventory } = await UserDal.getUser(user.uid, "test");
    expect(inventory?.badges).toEqual([{ id: 1, selected: true }, { id: 2 }]);
  });

  it("grants to users without or with a null inventory", async () => {
    const missing = await createUser();
    const nullInventory = await createUser();
    await DB.collection("users").updateOne(
      { uid: nullInventory.uid },
      { $set: { inventory: null } },
    );

    for (const { uid } of [missing, nullInventory]) {
      expect(await UserDal.grantBadge(uid, 3)).toBe(true);
      const { inventory } = await UserDal.getUser(uid, "test");
      expect(inventory?.badges).toEqual([{ id: 3, selected: true }]);
    }
  });

  it("revokes and lists holders", async () => {
    const holder = await createUser({
      firstName: "Ada",
      lastName: "Lovelace",
      inventory: { badges: [{ id: 501, selected: true }, { id: 502 }] },
    });
    await createUser({ inventory: { badges: [{ id: 502 }] } });

    expect(await UserDal.getBadgeHolders(501)).toEqual([
      expect.objectContaining({ uid: holder.uid, displayName: "Ada Lovelace" }),
    ]);

    expect(await UserDal.revokeBadge(holder.uid, 501)).toBe(true);
    expect(await UserDal.revokeBadge(holder.uid, 501)).toBe(false);
    expect(await UserDal.getBadgeHolders(501)).toEqual([]);

    const { inventory } = await UserDal.getUser(holder.uid, "test");
    expect(inventory?.badges).toEqual([{ id: 502 }]);
  });

  it("removes a deleted badge from everyone", async () => {
    const a = await createUser({ inventory: { badges: [{ id: 601 }] } });
    const b = await createUser({
      inventory: { badges: [{ id: 601 }, { id: 602 }] },
    });

    await UserDal.removeBadgeFromAllUsers(601);

    expect(await UserDal.getBadgeHolders(601)).toEqual([]);
    expect((await UserDal.getUser(a.uid, "test")).inventory?.badges).toEqual(
      [],
    );
    expect((await UserDal.getUser(b.uid, "test")).inventory?.badges).toEqual([
      { id: 602 },
    ]);
  });

  it("throws 404 for unknown users", async () => {
    await expect(UserDal.grantBadge("nobody", 1)).rejects.toThrow(
      "User not found",
    );
    await expect(UserDal.revokeBadge("nobody", 1)).rejects.toThrow(
      "User not found",
    );
  });
});
