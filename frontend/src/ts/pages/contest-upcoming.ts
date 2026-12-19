import type { Contest } from "@monkeytype/schemas/contests";
import Page from "./page";
import * as NavigationEvent from "../observables/navigation-event";
import * as Skeleton from "../utils/skeleton";
import { formatMarathonStartCountdown } from "../utils/contest-marathon";

// Shown at /contest while no contest is running: a countdown to the next one.
const pageElement = $(".page.pageContestUpcoming");

let countdownIntervalId: number | undefined;

function clearTimer(): void {
  window.clearInterval(countdownIntervalId);
  countdownIntervalId = undefined;
}

function updateCountdown(startMs: number): void {
  const remainingMs = startMs - Date.now();
  pageElement
    .find(".contestMarathonCountdown")
    .text(formatMarathonStartCountdown(remainingMs));
  if (remainingMs <= 0) {
    // the same url opens the typing page once the contest has started
    clearTimer();
    void NavigationEvent.dispatch({ url: "/contest", force: true });
  }
}

export const page = new Page<Contest | null>({
  id: "contestUpcoming",
  display: "Contest",
  element: pageElement,
  path: "/contest",
  beforeHide: async (): Promise<void> => {
    clearTimer();
  },
  afterHide: async (): Promise<void> => {
    Skeleton.remove("pageContestUpcoming");
  },
  beforeShow: async (options): Promise<void> => {
    Skeleton.append("pageContestUpcoming", "main");
    clearTimer();

    const contest = options.data ?? null;
    const titleElement = pageElement.find(".contestMarathonTitle");
    const countdownElement = pageElement.find(".contestMarathonCountdown");
    const subtextElement = pageElement.find(".contestMarathonSubtext");

    if (contest === null) {
      pageElement.addClass("waiting");
      titleElement.text("");
      countdownElement.text("No contest is scheduled yet");
      subtextElement.addClass("hidden");
      return;
    }

    pageElement.removeClass("waiting");
    subtextElement.removeClass("hidden");
    titleElement.text(`${contest.title} starts in`);
    updateCountdown(contest.date);
    countdownIntervalId = window.setInterval(() => {
      updateCountdown(contest.date);
    }, 1000);
  },
});

Skeleton.save("pageContestUpcoming");
