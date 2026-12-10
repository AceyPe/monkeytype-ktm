import Ape from "../ape";
import { getAuthenticatedUser, isAuthenticated } from "../firebase";
import * as AuthEvent from "../observables/auth-event";

/** Admin status of the signed-in user, fetched once per sign-in. */

let cache: { uid: string; isAdmin: Promise<boolean> } | undefined;

export async function isAdmin(): Promise<boolean> {
  const uid = getAuthenticatedUser()?.uid;
  if (uid === undefined || !isAuthenticated()) return false;

  if (cache?.uid !== uid) {
    const entry: { uid: string; isAdmin: Promise<boolean> } = {
      uid,
      isAdmin: Ape.users.getAdminStatus().then(
        (response) => {
          // a failed request is not an answer; let the next call retry
          if (response.status !== 200) {
            if (cache === entry) cache = undefined;
            return false;
          }
          return response.body.data.isAdmin;
        },
        () => {
          if (cache === entry) cache = undefined;
          return false;
        },
      ),
    };
    cache = entry;
  }
  return cache.isAdmin;
}

AuthEvent.subscribe((event) => {
  if (event.type === "authStateChanged") cache = undefined;
});
