import * as AuthEvent from "../observables/auth-event";
import * as AdminStatus from "../states/admin-status";
import { LEADERBOARDS_HIDDEN } from "../constants/leaderboards-visibility";

/**
 * While the leaderboards are hidden, the navbar shows a disabled button that
 * explains why; admins get the normal link instead.
 */
let updateId = 0;

async function update(): Promise<void> {
  const id = ++updateId;
  const canView = !LEADERBOARDS_HIDDEN || (await AdminStatus.isAdmin());
  // a newer sign-in change has started its own check
  if (id !== updateId) return;

  $("header nav .view-leaderboards").toggleClass("hidden", !canView);
  $("header nav .leaderboardsHidden").toggleClass("hidden", canView);
}

AuthEvent.subscribe((event) => {
  if (event.type === "authStateChanged") void update();
});

$(() => {
  void update();
});
