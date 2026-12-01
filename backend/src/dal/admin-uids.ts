import { Collection, WithId } from "mongodb";
import * as db from "../init/db";
import {
  ADMIN_ROLE,
  MINI_CONTEST_CREATOR_ROLE,
} from "@monkeytype/schemas/users";
import { getPartialUser } from "./user";

export const getCollection = (): Collection<WithId<{ uid: string }>> =>
  db.collection("admin-uids");

export async function getAllLegacyAdminUids(): Promise<string[]> {
  const admins = await getCollection()
    .find({}, { projection: { uid: 1 } })
    .toArray();

  return admins.map((admin) => admin.uid);
}

export async function removeLegacyAdmin(uid: string): Promise<void> {
  await getCollection().deleteOne({ uid });
}

export type DashboardRole = "admin" | "miniContestCreator" | null;

/** Which part of the admin dashboard a user can use, if any. */
export async function getDashboardRole(uid: string): Promise<DashboardRole> {
  const legacyAdmin = await getCollection().findOne({ uid });
  if (legacyAdmin !== null) {
    return "admin";
  }

  const user = await getPartialUser(uid, "check admin role", ["role"]);
  if (user.role === ADMIN_ROLE) return "admin";
  if (user.role === MINI_CONTEST_CREATOR_ROLE) return "miniContestCreator";
  return null;
}

export async function isAdmin(uid: string): Promise<boolean> {
  return (await getDashboardRole(uid)) === "admin";
}

/** Admins and mini-contest creators. */
export async function canManageMiniContests(uid: string): Promise<boolean> {
  return (await getDashboardRole(uid)) !== null;
}
