import Ape from "../ape";
import * as DB from "../db";
import * as Notifications from "../elements/notifications";
import { lastElementFromArray } from "../utils/arrays";
import { getDefaultSnapshot, Snapshot } from "../constants/default-snapshot";

/**
 * Lets an admin open the /account page for another user, read only.
 * While a user is viewed, the account page reads that user's data from here
 * instead of the signed-in user's own snapshot.
 */

let viewed: Snapshot | undefined = undefined;

export function isViewingOtherUser(): boolean {
  return viewed !== undefined;
}

export function getViewedUid(): string | undefined {
  return viewed?.uid;
}

/** The viewed user's MongoDB id: what account and profile URLs carry, unlike the uid (an IEEE member id). */
export function getViewedMongoId(): string | undefined {
  return viewed?.mongoId;
}

export function clear(): void {
  viewed = undefined;
}

/** The snapshot the account page should render: the viewed user's, or your own. */
export function getAccountSnapshot(): Snapshot | undefined {
  return viewed ?? DB.getSnapshot();
}

/**
 * Loads another user's account data, by MongoDB id or (older links) by uid.
 * Returns false (and notifies) on failure.
 */
export async function load(
  id: string,
  by: "mongoId" | "uid",
): Promise<boolean> {
  const response = await Ape.users.getAsAdmin({
    params: { uid: id },
    query: { id: by === "mongoId" },
  });
  if (response.status !== 200) {
    Notifications.add(
      "Failed to load user account: " + response.body.message,
      -1,
    );
    return false;
  }

  const user = response.body.data;
  const snap = getDefaultSnapshot();
  DB.applyUserData(snap, user as unknown as DB.SnapshotUserPayload);

  // your own account page reads these from your login token, so the shared
  // snapshot builder skips them; for another user they come from their data
  snap.firstName = user.firstName;
  snap.lastName = user.lastName;
  snap.geocode = user.geocode;
  snap.grade = user.grade;
  snap.results = undefined;
  viewed = snap;
  return true;
}

/**
 * Downloads the next batch of the viewed user's results.
 * Returns true if new results were added.
 */
export async function downloadResults(offset?: number): Promise<boolean> {
  if (viewed === undefined) return false;
  if (
    viewed.results !== undefined &&
    (offset === undefined || viewed.results.length > offset)
  ) {
    return false;
  }

  const target = viewed;
  const response = await Ape.results.getForUserAsAdmin({
    params: { uid: target.uid },
    query: { offset },
  });

  if (response.status !== 200) {
    Notifications.add("Error getting results: " + response.body.message, -1);
    return false;
  }

  // the admin may have navigated away while waiting
  if (viewed !== target) return false;

  const results = DB.normalizeResults(response.body.data);

  if (target.results !== undefined && target.results.length > 0) {
    const oldestTimestamp = lastElementFromArray(target.results)
      ?.timestamp as number;
    target.results.push(
      ...results.filter((it) => it.timestamp < oldestTimestamp),
    );
  } else {
    target.results = results;
  }
  return true;
}
