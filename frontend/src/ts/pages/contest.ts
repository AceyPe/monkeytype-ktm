import Page from "./page";
import { blurInputElement } from "../input/input-element";
import * as ContestPage from "../contest/contest-page";
import { getTodaysContest } from "../utils/contest-today";
import { getContestEndMs } from "../utils/contest-marathon";
import * as NavigationEvent from "../observables/navigation-event";

export const page = new Page({
  id: "contest",
  display: "Contest",
  element: $(".page.pageTest"),
  path: "/contest",
  beforeHide: async (): Promise<void> => {
    blurInputElement();
  },
  afterHide: ContestPage.leave,
  beforeShow: async (): Promise<void> => {
    const todaysContest = await getTodaysContest();
    if (todaysContest === null) {
      // the /contest route shows the countdown to the next contest instead
      await NavigationEvent.dispatch({ url: "/contest", force: true });
      return;
    }

    await ContestPage.enter(
      todaysContest,
      "Marathon ends in",
      getContestEndMs(todaysContest.date),
    );
  },
});
