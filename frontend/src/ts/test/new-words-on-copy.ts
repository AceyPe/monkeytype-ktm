/**
 * New words whenever something is copied on the typing page.
 *
 * Copying the words (select + Ctrl+C, or a script that copies them) replaces
 * the test with a new one, so what was copied is no longer what is on
 * screen. This also applies mid-test: an honest typist has no reason to copy.
 * Copying inside a text field (the command line, a search box) is left alone.
 *
 * Practice and contest alike: in a contest, the restart starts a new server
 * run with new words.
 */

import * as ActivePage from "../states/active-page";
import * as TestLogic from "./test-logic";
import * as TestState from "./test-state";

function copyingFromTextField(): boolean {
  const el = document.activeElement;
  return (
    (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
    el.id !== "wordsInput"
  );
}

function onCopy(): void {
  if (!ActivePage.isTypingTestPage()) return;
  if (TestState.resultVisible || TestState.testRestarting) return;
  if (copyingFromTextField()) return;
  TestLogic.restart({ noAnim: true });
}

export function init(): void {
  document.addEventListener("copy", onCopy);
}
