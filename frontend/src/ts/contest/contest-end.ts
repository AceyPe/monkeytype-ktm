/**
 * When the running contest or mini-contest ends. Once its countdown hits 0 the
 * contest is locked: no more results are sent and the ended handler (set by
 * the event handlers, which can navigate) takes the user off the contest page.
 */

let endMs: number | null = null;
let endedFired = false;
let endedHandler: (() => void) | null = null;

export function set(contestEndMs: number): void {
  endMs = contestEndMs;
  endedFired = false;
}

export function clear(): void {
  endMs = null;
  endedFired = false;
}

/** True while on a contest page whose countdown has reached 0. */
export function hasEnded(now = Date.now()): boolean {
  return endMs !== null && now >= endMs;
}

export function setEndedHandler(handler: () => void): void {
  endedHandler = handler;
}

/** Called on every countdown tick: runs the ended handler once at 0. */
export function check(): void {
  if (endedFired || !hasEnded()) return;
  endedFired = true;
  endedHandler?.();
}
