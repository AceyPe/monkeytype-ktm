import Ape from "../ape";
import * as AuthEvent from "../observables/auth-event";
import { escapeHTML } from "../utils/misc";
import {
  DEFAULT_BADGES,
  type BadgeAnimation,
  type BadgeDefinition,
} from "@monkeytype/schemas/badges";

/** keyframes are in styles/animations.scss */
const ANIMATION_STYLES: Record<BadgeAnimation, string> = {
  shimmer:
    "animation: gold-shimmer 6s ease-in-out infinite; background-size: 200% 200%;",
  rainbow: "animation: rgb-bg 10s linear infinite;",
  hue: "animation: badge-hue 8s linear infinite;",
  pulse: "animation: badge-pulse 2.5s ease-in-out infinite;",
};

let badges = new Map<number, BadgeDefinition>(
  DEFAULT_BADGES.map((badge) => [badge.id, badge]),
);
let loaded = false;

export function setBadges(list: BadgeDefinition[]): void {
  badges = new Map(list.map((badge) => [badge.id, badge]));
}

/** Loads the badges admins manage, until then the defaults are used. */
export async function load(): Promise<void> {
  const response = await Ape.badges.get();
  if (response.status !== 200) return;
  loaded = true;
  setBadges(response.body.data);
}

export function getAll(): BadgeDefinition[] {
  return [...badges.values()];
}

export function getHTMLById(
  id: number,
  noText = false,
  noBalloon = false,
  showUnknown = false,
): string {
  return getHTML(badges.get(id), noText, noBalloon, showUnknown);
}

export function getHTML(
  badge: Omit<BadgeDefinition, "id"> | undefined,
  noText = false,
  noBalloon = false,
  showUnknown = false,
): string {
  if (!badge && !showUnknown) {
    return "";
  }

  // names, descriptions and colours are set by admins, escape all of them
  let style = "";
  if (badge?.background !== undefined) {
    style += `background: ${badge.background};`;
  }
  if (badge?.color !== undefined) {
    style += `color: ${badge.color};`;
  }
  if (badge?.animation !== undefined) {
    style += ANIMATION_STYLES[badge.animation] ?? "";
  }
  if (badge?.customStyle !== undefined) {
    style += badge.customStyle;
  }

  const badgeName = badge?.name ?? "Badge Name Missing";
  const badgeDescription = badge?.description ?? "Badge Description Missing";

  const balloonText = (noText ? badgeName + ": " : "") + badgeDescription;

  let balloon = "";
  if (!noBalloon) {
    balloon = `aria-label="${escapeHTML(balloonText)}" data-balloon-pos="right"`;
  }

  let icon = "";
  if (badge?.icon !== undefined && /^fa-[a-z0-9-]+$/.test(badge.icon)) {
    icon = `<i class="fas ${noText ? "fa-fw" : ""} ${badge.icon}"></i>`;
  } else {
    icon = `<i class="fas fa-question"></i>`;
  }

  const text = `<div class="text">${escapeHTML(badgeName)}</div>`;

  return `<div class="badge" ${balloon} style="${escapeHTML(style)}">${icon}${
    noText ? "" : text
  }</div>`;
}

AuthEvent.subscribe((event) => {
  if (event.type === "authStateChanged" && !loaded) {
    void load();
  }
});
