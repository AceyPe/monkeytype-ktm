import { format } from "date-fns";
import { UTCDateMini } from "@date-fns/utc";
import type { ContestPrize } from "@monkeytype/schemas/contests";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight UTC of the day a contest starts on. */
export function getContestDayStart(contestDate: number): number {
  return Math.floor(contestDate / DAY_MS) * DAY_MS;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** A contest runs from its start time until the end of that UTC day. */
export function getContestEndMs(contestDate: number): number {
  return getContestDayStart(contestDate) + DAY_MS - 1000;
}

export function getContestRemainingMs(
  contestDate: number,
  now = Date.now(),
): number {
  return Math.max(0, getContestEndMs(contestDate) - now);
}

export function formatMarathonCountdown(remainingMs: number): string {
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

/** Like the marathon countdown, with days in front when there are any. */
export function formatMarathonStartCountdown(remainingMs: number): string {
  const dayMs = 24 * 60 * 60 * 1000;
  const clamped = Math.max(0, remainingMs);
  const days = Math.floor(clamped / dayMs);
  const time = formatMarathonCountdown(clamped % dayMs);
  return days > 0 ? `${days}d ${time}` : time;
}

/** Countdown until a contest day starts, as `ddd:hh:mm:ss`. */
export function formatContestStartCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(days).padStart(3, "0")}:${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

export function formatMarathonCountdownVerbose(remainingMs: number): string {
  if (remainingMs <= 0) {
    return "0 hours, 0 minutes, and 0 seconds";
  }

  const totalSeconds = Math.floor(remainingMs / 1000);
  // days only show up when counting down to a contest that hasn't started
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [
    ...(days > 0 ? [`${days} ${days === 1 ? "day" : "days"}`] : []),
    `${hours} ${hours === 1 ? "hour" : "hours"}`,
    `${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
    `${seconds} ${seconds === 1 ? "second" : "seconds"}`,
  ];

  const lastPart = parts.pop();
  return `${parts.join(", ")}, and ${lastPart}`;
}

export function formatContestStartUtc(contestDate: number): string {
  return `${format(new UTCDateMini(contestDate), "EEEE, d MMM yyyy, HH:mm")} UTC`;
}

export function formatContestEndUtc(contestDate: number): string {
  const end = new UTCDateMini(getContestEndMs(contestDate));
  return `${format(end, "EEEE, d MMM yyyy")}, 23:59:59 UTC`;
}

/** Returns escaped HTML, a position can be free text set by an admin. */
export function formatPrizeRange(
  fromPosition: ContestPrize["fromPosition"],
  toPosition?: ContestPrize["toPosition"],
): string {
  if (toPosition === undefined || toPosition === fromPosition) {
    return escapeHtml(String(fromPosition));
  }
  return `${escapeHtml(String(fromPosition))}–${escapeHtml(String(toPosition))}`;
}

export function formatPrizeListHtml(prizes: ContestPrize[]): string {
  if (prizes.length === 0) {
    return '<p class="contestPrizeEmpty">Prizes will be announced soon.</p>';
  }

  const items = prizes
    .map(
      (prize) =>
        `<li><span class="contestPrizePosition">${formatPrizeRange(prize.fromPosition, prize.toPosition)}</span> ${escapeHtml(prize.reward)}</li>`,
    )
    .join("");

  return `<ul class="contestPrizeList">${items}</ul>`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
