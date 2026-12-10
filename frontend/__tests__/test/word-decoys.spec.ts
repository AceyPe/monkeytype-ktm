import { describe, expect, it } from "vitest";
import {
  decoyGapsHtml,
  pickFakeWord,
  spreadOverGaps,
} from "../../src/ts/test/word-decoys";

describe("word decoys", () => {
  it("spreads the fake word over the gaps in order", () => {
    for (let n = 0; n < 50; n++) {
      const gaps = spreadOverGaps("people", 4);
      expect(gaps.length).toBe(4);
      expect(gaps.join("")).toBe("people");
    }
  });

  it("picks a different word from the pool", () => {
    for (let n = 0; n < 50; n++) {
      const fake = pickFakeWord("the", ["the", "Quick,", "brown"]);
      expect(["quick", "brown"]).toContain(fake);
    }
  });

  it("falls back when the pool has nothing else", () => {
    expect(pickFakeWord("the", []).length).toBeGreaterThan(0);
    expect(pickFakeWord("the", ["the"]).length).toBeGreaterThan(0);
  });

  it("builds hidden spans that spell the fake word", () => {
    const gaps = decoyGapsHtml("fox", 3, ["jumps"]);
    expect(gaps.length).toBe(4);
    const div = document.createElement("div");
    div.innerHTML = gaps.join("");
    expect(div.textContent).toBe("jumps");
    for (const span of div.querySelectorAll("span")) {
      expect(span.getAttribute("aria-hidden")).toBe("true");
    }
  });
});
