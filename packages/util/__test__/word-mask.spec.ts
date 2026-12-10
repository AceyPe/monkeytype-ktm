import { describe, expect, it } from "vitest";
import { maskWords, unmaskWords } from "../src/word-mask";

const words = ["the", "quick", "brown", "fox", "café", "über", "日本"];

describe("word mask", () => {
  it("round-trips", () => {
    const data = maskWords(words, "seed-1", 3);
    expect(unmaskWords(data, "seed-1", 3)).toEqual(words);
  });

  it("hides the words", () => {
    const data = maskWords(words, "seed-1", 0);
    for (const w of ["the", "quick", "brown", "fox"]) {
      expect(data).not.toContain(w);
      expect(atob(data)).not.toContain(w);
    }
  });

  it("differs per seed and per chunk", () => {
    const a = maskWords(words, "seed-1", 0);
    expect(maskWords(words, "seed-2", 0)).not.toBe(a);
    expect(maskWords(words, "seed-1", 1)).not.toBe(a);
  });

  it("rejects the wrong seed", () => {
    const data = maskWords(words, "seed-1", 0);
    expect(() => unmaskWords(data, "seed-2", 0)).toThrow();
  });
});
