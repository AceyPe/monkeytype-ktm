import {
  getMiniContestStartMs,
  type MiniContest,
} from "@monkeytype/schemas/contests";
import Ape from "../ape";
import Page from "./page";
import * as NavigationEvent from "../observables/navigation-event";
import * as Skeleton from "../utils/skeleton";
import { formatMarathonStartCountdown } from "../utils/contest-marathon";

const pageElement = $(".page.pageMiniContestUpcoming");

// how often a mini-contest waiting for the host checks if it was started
const WAITING_POLL_MS = 5000;

let countdownIntervalId: number | undefined;
let pollTimeoutId: number | undefined;

function clearTimers(): void {
  window.clearInterval(countdownIntervalId);
  countdownIntervalId = undefined;
  window.clearTimeout(pollTimeoutId);
  pollTimeoutId = undefined;
}

// the same link opens the typing page once the contest has started
function openContest(contest: MiniContest): void {
  clearTimers();
  void NavigationEvent.dispatch({
    url: `/mini-contest/${contest.slug}`,
    force: true,
  });
}

function updateCountdown(contest: MiniContest, startMs: number): void {
  const remainingMs = startMs - Date.now();
  pageElement
    .find(".contestMarathonCountdown")
    .text(formatMarathonStartCountdown(remainingMs));
  if (remainingMs <= 0) openContest(contest);
}

function pollForStart(contest: MiniContest): void {
  pollTimeoutId = window.setTimeout(async () => {
    const response = await Ape.miniContests.getBySlug({
      params: { slug: contest.slug },
    });
    if (pollTimeoutId === undefined) return;
    if (
      response.status === 200 &&
      getMiniContestStartMs(response.body.data) !== null
    ) {
      openContest(contest);
      return;
    }
    pollForStart(contest);
  }, WAITING_POLL_MS);
}

export const page = new Page<MiniContest>({
  id: "miniContestUpcoming",
  display: "Mini-contest",
  element: pageElement,
  path: "/mini-contest",
  beforeHide: async (): Promise<void> => {
    clearTimers();
  },
  afterHide: async (): Promise<void> => {
    Skeleton.remove("pageMiniContestUpcoming");
  },
  beforeShow: async (options): Promise<void> => {
    const contest = options.data;
    if (contest === undefined) {
      throw new Error("Mini-contest data is missing");
    }
    Skeleton.append("pageMiniContestUpcoming", "main");
    clearTimers();

    const startMs = getMiniContestStartMs(contest);
    const countdownElement = pageElement.find(".contestMarathonCountdown");
    const titleElement = pageElement.find(".contestMarathonTitle");

    if (startMs === null) {
      // manual start, nothing to count down to until the host starts it
      titleElement.text(contest.title);
      countdownElement.text("Waiting for the host to start");
      pageElement.addClass("waiting");
      pollForStart(contest);
      return;
    }

    pageElement.removeClass("waiting");
    titleElement.text(`${contest.title} starts in`);
    updateCountdown(contest, startMs);
    countdownIntervalId = window.setInterval(() => {
      updateCountdown(contest, startMs);
    }, 1000);
  },
});

Skeleton.save("pageMiniContestUpcoming");
