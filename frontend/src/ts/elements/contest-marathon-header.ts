import type { Contest, MiniContest } from "@monkeytype/schemas/contests";
import {
  getAccountClaimsFromStoredToken,
  getAccountDisplayName,
  getAuthenticatedUser,
} from "../firebase";
import { getSnapshot } from "../db";
import { formatMarathonCountdown } from "../utils/contest-marathon";
import * as ContestMoreInfoModal from "../modals/contest-more-info";
import * as ContestEnd from "../contest/contest-end";

const topSectionElement = $("#testTopSection");
const practiceHeaderElement = $("#testModeHeader");
const contestHeaderElement = $("#contestModeHeader");
const countdownElement = contestHeaderElement.find(".contestMarathonCountdown");

let countdownIntervalId: number | undefined;
let activeContest: Contest | MiniContest | null = null;
let activeEndMs = 0;

function clearCountdownInterval(): void {
  if (countdownIntervalId !== undefined) {
    window.clearInterval(countdownIntervalId);
    countdownIntervalId = undefined;
  }
}

function updateCountdownDisplay(): void {
  if (activeContest === null) return;

  const remainingMs = Math.max(0, activeEndMs - Date.now());
  const formatted = formatMarathonCountdown(remainingMs);
  countdownElement.text(formatted);
  if (remainingMs === 0) ContestEnd.check();
}

function startCountdown(): void {
  clearCountdownInterval();
  updateCountdownDisplay();
  countdownIntervalId = window.setInterval(updateCountdownDisplay, 1000);
}

export function getContestDisplayName(): string {
  const authenticatedUser = getAuthenticatedUser();
  const snapshot = getSnapshot();
  const claims = getAccountClaimsFromStoredToken();
  const name = getAccountDisplayName({
    firstName: claims?.firstName,
    lastName: claims?.lastName,
    authDisplayName: authenticatedUser?.displayName,
    accountName: snapshot?.name,
    uid: authenticatedUser?.uid,
  });
  return name === "" ? "Member" : name;
}

function bindMoreInfoButton(): void {
  contestHeaderElement
    .find(".contestMoreInfoButton")
    .off("click")
    .on("click", () => {
      if (activeContest === null) return;
      void ContestMoreInfoModal.show(activeContest, getContestDisplayName());
    });
}

export function show(
  contest: Contest | MiniContest,
  countdownTitle: string,
  endMs: number,
): void {
  activeContest = contest;
  activeEndMs = endMs;
  topSectionElement.removeClass("hidden");
  practiceHeaderElement.addClass("hidden");
  contestHeaderElement.removeClass("hidden");

  contestHeaderElement.find(".contestMarathonTitle").text(countdownTitle);
  contestHeaderElement.find(".contestMarathonSubtext").removeClass("hidden");
  bindMoreInfoButton();
  startCountdown();
}

export function hide(): void {
  clearCountdownInterval();
  activeContest = null;
  contestHeaderElement.addClass("hidden");
  practiceHeaderElement.removeClass("hidden");
}
