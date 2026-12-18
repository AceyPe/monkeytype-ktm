import type { Contest, MiniContest } from "@monkeytype/schemas/contests";
import * as TestStats from "../test/test-stats";
import * as ManualRestart from "../test/manual-restart-tracker";
import * as TestLogic from "../test/test-logic";
import * as Funbox from "../test/funbox/funbox";
import { updateFooterAndVerticalAds } from "../controllers/ad-controller";
import * as ModesNotice from "../elements/modes-notice";
import * as Keymap from "../elements/keymap";
import * as TestConfig from "../test/test-config";
import * as ScrollToTop from "../elements/scroll-to-top";
import * as ContestMode from "./contest-mode";
import * as ContestClient from "./contest-client";
import * as ContestEnd from "./contest-end";
import * as ContestMarathonHeader from "../elements/contest-marathon-header";
import * as ContestBestScore from "../elements/contest-best-score";
import * as FontCipher from "./font-cipher";
import * as PracticeCipher from "../test/practice-cipher";

export async function enter(
  contest: Contest | MiniContest,
  countdownTitle: string,
  endMs: number,
): Promise<void> {
  ContestEnd.set(endMs);
  $(".page.pageTest").addClass("contest-mode");
  ContestMode.apply();
  ContestBestScore.show();
  void ContestBestScore.refresh();
  $("#contestModeInfo").removeClass("hidden");
  ContestClient.setActive(true);
  try {
    await ContestClient.startSession();
  } catch (e) {
    // TestLogic.restart() below retries via startNewRun() and notifies the
    // user if that also fails, so only log here to avoid a duplicate toast.
    console.error("Contest session failed to start", e);
  }
  TestConfig.hide();
  ContestMarathonHeader.show(contest, countdownTitle, endMs);
  updateFooterAndVerticalAds(false);
  TestStats.resetIncomplete();
  ManualRestart.set();
  // hide the words from page readers whatever the font; the restart below
  // renders them only after the cipher font is ready (plain words on failure)
  await FontCipher.enable();
  TestLogic.restart({
    noAnim: true,
  });
  void Keymap.refresh();
  ScrollToTop.hide();
}

export async function leave(): Promise<void> {
  // The active page is still "contest" until afterHide resolves, so the
  // restart below must not request a new contest session on the way out.
  ContestClient.setActive(false);
  ContestEnd.clear();
  await ContestClient.disconnect();
  $(".page.pageTest").removeClass("contest-mode");
  ContestMarathonHeader.hide();
  ContestBestScore.hide();
  $("#contestModeInfo").addClass("hidden");
  ContestMode.restore();
  // practice keeps the cipher only with the font it is built from;
  // the restart below re-renders the words either way
  FontCipher.disable();
  await PracticeCipher.sync({ rerender: false });
  ManualRestart.set();
  TestLogic.restart({
    noAnim: true,
  });
  void Funbox.clear();
  void ModesNotice.update();
  updateFooterAndVerticalAds(true);
  TestConfig.show();
}
