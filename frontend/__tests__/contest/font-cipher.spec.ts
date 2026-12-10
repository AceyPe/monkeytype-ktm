import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildCipherFont,
  buildCmap,
  fontCmap,
  parseCmap,
  randomCipherTable,
} from "../../src/ts/contest/font-cipher";

const base = new Uint8Array(
  readFileSync(
    resolve(__dirname, "../../static/webfonts/RobotoMono-Cipher.ttf"),
  ),
);

const cmapOf = fontCmap;

const code = (c: string): number => c.codePointAt(0) as number;

describe("font cipher", () => {
  it("gives every printable character distinct private-use code points", () => {
    const table = randomCipherTable(cmapOf(base));
    for (const c of "azAZ09.,'-!?") expect(table.has(c)).toBe(true);
    expect(table.has(" ")).toBe(false);

    const all = [...table.values()].flat();
    expect(new Set(all).size).toBe(all.length);
    for (const codes of table.values()) {
      expect(codes.length).toBe(3);
      for (const c of codes) {
        expect(c).toBeGreaterThanOrEqual(0xe000);
        expect(c).toBeLessThanOrEqual(0xf8ff);
      }
    }
  });

  it("assigns code points differently each time", () => {
    const a = randomCipherTable(cmapOf(base)).get("e");
    const b = randomCipherTable(cmapOf(base)).get("e");
    expect(a).not.toEqual(b);
  });

  it("cmap round-trips", () => {
    const original = cmapOf(base);
    expect(parseCmap(buildCmap(original))).toEqual(original);
  });

  it("draws each character's shape at all of its code points", () => {
    const original = cmapOf(base);
    const table = randomCipherTable(original);
    const cipherFont = cmapOf(buildCipherFont(base, table));

    for (const [char, codes] of table) {
      for (const c of codes) {
        expect(cipherFont.get(c)).toBe(original.get(code(char)));
      }
    }
    // existing mappings are untouched
    for (const [c, glyph] of original) expect(cipherFont.get(c)).toBe(glyph);
  });

  it("writes valid table checksums and head adjustment", () => {
    const font = buildCipherFont(base, randomCipherTable(cmapOf(base)));
    let sum = 0;
    for (let i = 0; i < font.length; i += 4) {
      sum = (sum + new DataView(font.buffer).getUint32(i)) >>> 0;
    }
    expect(sum).toBe(0xb1b0afba);
  });
});
