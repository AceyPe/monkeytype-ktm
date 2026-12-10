import Ape from "../ape";
import * as Notifications from "./notifications";
import { isAuthenticated } from "../firebase";

/**
 * Tells users that some of their attempts are held off the leaderboards for
 * anticheat review: after submitting one, and at the top of the leaderboards.
 */
export const UNDER_REVIEW_MESSAGE =
  "Some of your attempts have been recorded as suspicious and are under review, so don't worry if you don't find them in the leaderboards.";

const CACHE_MS = 60_000;
let cache: { underReview: boolean; at: number } | null = null;

/** After a submission came back as held for review. */
export function notifyUnderReview(): void {
  cache = { underReview: true, at: Date.now() };
  Notifications.add(UNDER_REVIEW_MESSAGE, 0, {
    duration: 10,
    customTitle: "Under review",
  });
}

async function isUnderReview(): Promise<boolean> {
  if (!isAuthenticated()) return false;
  if (cache !== null && Date.now() - cache.at < CACHE_MS) {
    return cache.underReview;
  }
  const response = await Ape.users.getReviewStatus();
  // say nothing if the check fails: the notice is a courtesy
  if (response.status !== 200) return false;
  cache = { underReview: response.body.data.underReview, at: Date.now() };
  return cache.underReview;
}

/** Shows or hides the notice element (its text is set here). */
export async function updateNotice(el: JQuery): Promise<void> {
  const show = await isUnderReview();
  el.text(UNDER_REVIEW_MESSAGE).toggleClass("hidden", !show);
}
