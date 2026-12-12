/**
 * Hidden decoy letters mixed into every rendered word.
 *
 * The decoys of one word spell a different real word (taken from elsewhere
 * in the test), spread between the real letters. They are never visible and
 * take no space, but anything that reads the page (textContent, innerText,
 * select + copy) picks them up. With the font cipher on, the real letters are
 * unreadable code points, so a script that cleans the text up ends up with a
 * believable but completely different test.
 *
 * The class name is random per page load so it can't be filtered out with a
 * fixed selector. Real letters stay <letter> elements; everything that
 * positions the caret or colours letters queries "letter", so the decoys
 * don't affect typing.
 */

const decoyClass = `w${Math.random().toString(36).slice(2, 8)}`;
let styleInjected = false;

function ensureStyle(): void {
  if (styleInjected) return;
  styleInjected = true;
  const style = document.createElement("style");
  // clipped instead of display:none, so innerText still includes it
  style.textContent = `.${decoyClass}{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip-path:inset(50%)!important;opacity:0!important;pointer-events:none!important;}`;
  document.head.appendChild(style);
}

const fallbackWords = ["the", "and", "with", "from", "about", "people"];

/** A word from the pool other than `real`, lowercase letters only. */
export function pickFakeWord(real: string, pool: readonly string[]): string {
  for (let attempt = 0; attempt < 8 && pool.length > 0; attempt++) {
    const candidate = (pool[Math.floor(Math.random() * pool.length)] ?? "")
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    if (candidate.length > 0 && candidate !== real.toLowerCase()) {
      return candidate;
    }
  }
  return fallbackWords[
    Math.floor(Math.random() * fallbackWords.length)
  ] as string;
}

/**
 * Splits `fake` over the `gapCount` gaps of a word (before the first letter,
 * between letters, after the last), keeping its letters in order.
 */
export function spreadOverGaps(fake: string, gapCount: number): string[] {
  const gaps = Array.from({ length: gapCount }, () => "");
  const positions = Array.from(fake, () =>
    Math.floor(Math.random() * gapCount),
  ).sort((a, b) => a - b);
  positions.forEach((gap, i) => {
    gaps[gap] += fake[i] as string;
  });
  return gaps;
}

/**
 * Decoy HTML for each gap of a word with `letterCount` letters: entry i goes
 * before letter i, the last entry after the last letter.
 */
export function decoyGapsHtml(
  real: string,
  letterCount: number,
  pool: readonly string[],
): string[] {
  ensureStyle();
  return spreadOverGaps(pickFakeWord(real, pool), letterCount + 1).map(
    (text) =>
      text === ""
        ? ""
        : `<span class="${decoyClass}" aria-hidden="true">${text}</span>`,
  );
}
