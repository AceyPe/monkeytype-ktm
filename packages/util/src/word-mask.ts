/**
 * Masks word lists sent to the browser so they can't be read off the network
 * tab or by a script that fetches the words endpoint and reads the JSON.
 *
 * This is NOT encryption. The seed travels with the session and the code to
 * undo the mask ships in the bundle, so someone who reverse-engineers the
 * client can still recover the words. It only stops the easy route.
 */

// Available in browsers and in Node 16+; this package's lib has neither.
declare const btoa: (data: string) => string;
declare const atob: (data: string) => string;
declare const TextEncoder: new () => { encode(input: string): Uint8Array };
declare const TextDecoder: new () => { decode(input: Uint8Array): string };

/** FNV-1a over the seed, mixed with the chunk index. */
function seedNumber(seed: string, salt: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= Math.imul(salt + 1, 0x9e3779b1);
  return h >>> 0;
}

/** mulberry32: one keystream byte per call. */
function keystream(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) & 0xff;
  };
}

function xor(bytes: Uint8Array, seed: string, salt: number): Uint8Array {
  const next = keystream(seedNumber(seed, salt));
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = (bytes[i] as number) ^ next();
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(data: string): Uint8Array {
  const s = atob(data);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Words to an opaque string. `salt` is the chunk index. */
export function maskWords(words: string[], seed: string, salt: number): string {
  const bytes = new TextEncoder().encode(JSON.stringify(words));
  return toBase64(xor(bytes, seed, salt));
}

/** Reverses maskWords. Throws if the data was not masked with this seed. */
export function unmaskWords(
  data: string,
  seed: string,
  salt: number,
): string[] {
  const bytes = xor(fromBase64(data), seed, salt);
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(parsed) || !parsed.every((w) => typeof w === "string")) {
    throw new Error("Masked words are not a word list");
  }
  return parsed;
}
