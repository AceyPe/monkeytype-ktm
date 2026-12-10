/**
 * Font cipher outside contests.
 *
 * The cipher font is built from Roboto Mono, so in practice it is only on
 * while the user's font is Roboto Mono (the default); with any other font the
 * words are written normally and only the decoys protect them. The contest
 * page turns the cipher on itself, whatever the font, and calls sync() on the
 * way out.
 */

import Config from "../config";
import * as ConfigEvent from "../observables/config-event";
import * as ActivePage from "../states/active-page";
import * as ContestClient from "../contest/contest-client";
import * as FontCipher from "../contest/font-cipher";
import * as TestLogic from "./test-logic";
import * as TestState from "./test-state";

const CIPHER_FONT = "Roboto_Mono";

function wanted(): boolean {
  return Config.fontFamily === CIPHER_FONT;
}

/**
 * Turns the cipher on or off to match the font. With `rerender`, restarts the
 * test on the typing page so the words on screen match: always when turning
 * off (cipher text can't be drawn without the font), and when turning on only
 * if nobody is typing or reading a result.
 */
export async function sync(options = { rerender: true }): Promise<void> {
  // the contest page owns the cipher while it is active
  if (ContestClient.isActive()) return;
  const want = wanted();
  const was = FontCipher.isActive();

  if (!want) {
    // also cancels an enable that is still loading
    FontCipher.disable();
    if (!was) return;
  } else {
    if (was) return;
    if (!(await FontCipher.enable())) return;
    // the font changed again while loading; that call's sync handles it
    if (!wanted()) return;
  }

  if (!options.rerender) return;
  if (!ActivePage.isTypingTestPage() || ContestClient.isActive()) return;
  if (want && (TestState.isActive || TestState.resultVisible)) return;
  TestLogic.restart({ noAnim: true });
}

ConfigEvent.subscribe((eventKey) => {
  if (eventKey === "fontFamily") void sync();
});
