/**
 * Font cipher for the words on the page.
 *
 * Every character the base font can draw (Latin letters, digits, punctuation)
 * is given several random code points in the Unicode Private Use Area, new on
 * every enable. Words are written into the page with each character replaced
 * by one of its code points, picked at random per letter, and drawn with a
 * font whose character table maps those code points to the right shapes, so
 * the screen shows the real words.
 *
 * Anything that reads the page (copy, textContent, innerText, reading
 * <letter> elements) gets private-use code points that aren't letters at all,
 * and because one letter shows up as different code points, the text can't
 * be solved like a simple letter swap. Typing and scoring use the word list in
 * memory and never read the page, so real typists see no difference.
 *
 * If anything fails, the cipher stays off and words are written normally.
 */

const BASE_FONT_URL = "/webfonts/RobotoMono-Cipher.ttf";
/** Code points per character. */
const ALIASES = 3;
const PUA_START = 0xe000;
const PUA_END = 0xf8ff;

/** Character to its private-use code points. */
export type CipherTable = Map<string, number[]>;

let encodeTable: CipherTable | null = null;
let activeFace: FontFace | null = null;
let styleEl: HTMLStyleElement | null = null;
let baseFont: Promise<Uint8Array> | null = null;
/** Bumped by every enable/disable, so a slow enable can't undo a later call. */
let generation = 0;

export function isActive(): boolean {
  return encodeTable !== null;
}

/** Plain text to what goes into the page. Identity while the cipher is off. */
export function encode(text: string): string {
  if (encodeTable === null) return text;
  let out = "";
  for (const char of text) {
    const aliases = encodeTable.get(char);
    out +=
      aliases === undefined
        ? char
        : String.fromCharCode(
            aliases[Math.floor(Math.random() * aliases.length)] as number,
          );
  }
  return out;
}

async function loadBaseFont(): Promise<Uint8Array> {
  baseFont ??= fetch(BASE_FONT_URL)
    .then(async (response) => {
      if (!response.ok) throw new Error(`base font: ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    })
    .catch((e: unknown) => {
      baseFont = null; // retry on the next enable
      throw e;
    });
  return baseFont;
}

/** Turns the cipher on with fresh code points. Resolves true once the font is ready. */
export async function enable(): Promise<boolean> {
  disable();
  const myGeneration = generation;
  try {
    const base = await loadBaseFont();
    const table = randomCipherTable(fontCmap(base));
    const font = buildCipherFont(base, table);

    const family = `f${randomToken()}`;
    // buildCipherFont returns a fresh, exactly sized buffer
    const face = new FontFace(family, font.buffer as ArrayBuffer);
    await face.load();
    if (myGeneration !== generation) return isActive();
    document.fonts.add(face);

    styleEl = document.createElement("style");
    styleEl.textContent = `#words letter{font-family:"${family}"!important;}`;
    document.head.appendChild(styleEl);

    activeFace = face;
    encodeTable = table;
    return true;
  } catch (e) {
    console.error("Font cipher unavailable, showing plain words", e);
    if (myGeneration === generation) disable();
    return false;
  }
}

export function disable(): void {
  generation++;
  encodeTable = null;
  styleEl?.remove();
  styleEl = null;
  if (activeFace !== null) document.fonts.delete(activeFace);
  activeFace = null;
}

// ---- code points -----------------------------------------------------------

function randomInt(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] as number) % max;
}

function randomToken(): string {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  return Array.from({ length: 8 }, () => letters[randomInt(26)]).join("");
}

/** Characters worth hiding: printable Latin (U+0021 to U+024F), no controls. */
function isCipherable(code: number): boolean {
  return (code >= 0x21 && code <= 0x7e) || (code >= 0xa1 && code <= 0x24f);
}

/**
 * Gives each cipherable character the font has ALIASES private-use code
 * points: one contiguous block at a random spot, shuffled, so the cmap stays
 * small but the assignment is random.
 */
export function randomCipherTable(cmap: Map<number, number>): CipherTable {
  const chars = [...cmap.keys()].filter(isCipherable);
  const total = chars.length * ALIASES;
  const span = PUA_END - PUA_START + 1;
  if (total > span) throw new Error("too many characters for the PUA");

  const start = PUA_START + randomInt(span - total + 1);
  const codes = Array.from({ length: total }, (_, i) => start + i);
  for (let i = codes.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [codes[i], codes[j]] = [codes[j] as number, codes[i] as number];
  }
  if (codes.some((c) => cmap.has(c))) {
    throw new Error("font already uses private-use code points");
  }

  const table: CipherTable = new Map();
  chars.forEach((code, i) => {
    table.set(
      String.fromCodePoint(code),
      codes.slice(i * ALIASES, (i + 1) * ALIASES),
    );
  });
  return table;
}

// ---- font rewriting ------------------------------------------------------

/**
 * Returns a copy of the TrueType font that also draws each character's shape
 * at every one of its private-use code points. Existing mappings are kept.
 */
export function buildCipherFont(
  ttf: Uint8Array,
  table: CipherTable,
): Uint8Array {
  const tables = readTables(ttf);
  const cmap = tables.get("cmap");
  if (cmap === undefined) throw new Error("font has no cmap");

  const original = parseCmap(cmap);
  const mapped = new Map(original);
  for (const [char, codes] of table) {
    const glyph = original.get(char.codePointAt(0) as number);
    if (glyph === undefined) throw new Error(`font has no glyph for ${char}`);
    for (const code of codes) mapped.set(code, glyph);
  }

  tables.set("cmap", buildCmap(mapped));
  return writeFont(ttf, tables);
}

/** The font's code point to glyph id map. */
export function fontCmap(ttf: Uint8Array): Map<number, number> {
  const cmap = readTables(ttf).get("cmap");
  if (cmap === undefined) throw new Error("font has no cmap");
  return parseCmap(cmap);
}

function u16(b: Uint8Array, o: number): number {
  return ((b[o] as number) << 8) | (b[o + 1] as number);
}

function u32(b: Uint8Array, o: number): number {
  return (
    (((b[o] as number) << 24) |
      ((b[o + 1] as number) << 16) |
      ((b[o + 2] as number) << 8) |
      (b[o + 3] as number)) >>>
    0
  );
}

function readTables(ttf: Uint8Array): Map<string, Uint8Array> {
  const numTables = u16(ttf, 4);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(...ttf.subarray(rec, rec + 4));
    const offset = u32(ttf, rec + 8);
    const length = u32(ttf, rec + 12);
    tables.set(tag, ttf.subarray(offset, offset + length));
  }
  return tables;
}

/** Code point to glyph id, from the Unicode BMP (format 4) subtable. */
export function parseCmap(cmap: Uint8Array): Map<number, number> {
  const numSub = u16(cmap, 2);
  let sub = -1;
  for (let i = 0; i < numSub; i++) {
    const rec = 4 + i * 8;
    const platform = u16(cmap, rec);
    const encoding = u16(cmap, rec + 2);
    const offset = u32(cmap, rec + 4);
    if (u16(cmap, offset) !== 4) continue;
    if ((platform === 3 && encoding === 1) || platform === 0) sub = offset;
    if (platform === 3 && encoding === 1) break;
  }
  if (sub === -1) throw new Error("no format 4 cmap subtable");

  const segCount = u16(cmap, sub + 6) / 2;
  const endBase = sub + 14;
  const startBase = endBase + segCount * 2 + 2;
  const deltaBase = startBase + segCount * 2;
  const rangeBase = deltaBase + segCount * 2;

  const map = new Map<number, number>();
  for (let i = 0; i < segCount; i++) {
    const end = u16(cmap, endBase + i * 2);
    const start = u16(cmap, startBase + i * 2);
    const delta = u16(cmap, deltaBase + i * 2);
    const rangeOffset = u16(cmap, rangeBase + i * 2);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph: number;
      if (rangeOffset === 0) {
        glyph = (c + delta) & 0xffff;
      } else {
        glyph = u16(cmap, rangeBase + i * 2 + rangeOffset + (c - start) * 2);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) map.set(c, glyph);
    }
  }
  return map;
}

/** A cmap with one format 4 subtable, listed for Unicode (0,3) and Windows (3,1). */
export function buildCmap(map: Map<number, number>): Uint8Array {
  const codes = [...map.keys()].filter((c) => c < 0xffff).sort((a, b) => a - b);

  const segments: { start: number; end: number }[] = [];
  for (const c of codes) {
    const last = segments[segments.length - 1];
    if (last !== undefined && last.end === c - 1) last.end = c;
    else segments.push({ start: c, end: c });
  }
  const segCount = segments.length + 1; // + the closing 0xFFFF segment
  const glyphCount = codes.length;
  const subLength = 16 + segCount * 8 + glyphCount * 2;
  if (subLength > 0xffff) throw new Error("cmap subtable too large");

  const out = new Uint8Array(4 + 2 * 8 + subLength);
  const view = new DataView(out.buffer);
  const subOffset = 20;

  view.setUint16(0, 0); // version
  view.setUint16(2, 2); // two encoding records
  view.setUint16(4, 0); // Unicode
  view.setUint16(6, 3); // BMP
  view.setUint32(8, subOffset);
  view.setUint16(12, 3); // Windows
  view.setUint16(14, 1); // Unicode BMP
  view.setUint32(16, subOffset);

  const s = subOffset;
  const pow = 2 ** Math.floor(Math.log2(segCount));
  view.setUint16(s, 4); // format
  view.setUint16(s + 2, subLength);
  view.setUint16(s + 4, 0); // language
  view.setUint16(s + 6, segCount * 2);
  view.setUint16(s + 8, pow * 2);
  view.setUint16(s + 10, Math.log2(pow));
  view.setUint16(s + 12, segCount * 2 - pow * 2);

  const endBase = s + 14;
  const startBase = endBase + segCount * 2 + 2;
  const deltaBase = startBase + segCount * 2;
  const rangeBase = deltaBase + segCount * 2;
  const glyphBase = rangeBase + segCount * 2;

  let glyphIndex = 0;
  segments.forEach((seg, i) => {
    view.setUint16(endBase + i * 2, seg.end);
    view.setUint16(startBase + i * 2, seg.start);
    view.setUint16(deltaBase + i * 2, 0);
    // byte distance from this idRangeOffset entry to the segment's glyph ids
    view.setUint16(rangeBase + i * 2, (segCount - i) * 2 + glyphIndex * 2);
    for (let c = seg.start; c <= seg.end; c++) {
      view.setUint16(glyphBase + glyphIndex * 2, map.get(c) as number);
      glyphIndex++;
    }
  });
  const last = segCount - 1;
  view.setUint16(endBase + last * 2, 0xffff);
  view.setUint16(startBase + last * 2, 0xffff);
  view.setUint16(deltaBase + last * 2, 1);
  view.setUint16(rangeBase + last * 2, 0);

  return out;
}

function checksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const word =
      (((data[i] ?? 0) << 24) |
        ((data[i + 1] ?? 0) << 16) |
        ((data[i + 2] ?? 0) << 8) |
        (data[i + 3] ?? 0)) >>>
      0;
    sum = (sum + word) >>> 0;
  }
  return sum;
}

/** Reassembles the font with the given tables, in the original table order. */
function writeFont(
  original: Uint8Array,
  tables: Map<string, Uint8Array>,
): Uint8Array {
  const tags = [...tables.keys()].sort();
  const numTables = tags.length;
  const headerSize = 12 + numTables * 16;
  const padded = (n: number): number => (n + 3) & ~3;

  let size = headerSize;
  for (const tag of tags)
    size += padded((tables.get(tag) as Uint8Array).length);

  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  const pow = 2 ** Math.floor(Math.log2(numTables));
  view.setUint32(0, u32(original, 0)); // sfnt version
  view.setUint16(4, numTables);
  view.setUint16(6, pow * 16);
  view.setUint16(8, Math.log2(pow));
  view.setUint16(10, numTables * 16 - pow * 16);

  let offset = headerSize;
  let headOffset = -1;
  tags.forEach((tag, i) => {
    const data = new Uint8Array(tables.get(tag) as Uint8Array);
    if (tag === "head") {
      new DataView(data.buffer).setUint32(8, 0); // checkSumAdjustment
      headOffset = offset;
    }
    out.set(data, offset);
    const rec = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[rec + k] = tag.charCodeAt(k);
    view.setUint32(rec + 4, checksum(data));
    view.setUint32(rec + 8, offset);
    view.setUint32(rec + 12, data.length);
    offset += padded(data.length);
  });

  if (headOffset !== -1) {
    view.setUint32(headOffset + 8, (0xb1b0afba - checksum(out)) >>> 0);
  }
  return out;
}
