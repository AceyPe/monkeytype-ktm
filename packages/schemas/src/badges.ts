import { z } from "zod";

/**
 * Plain CSS values (colours, gradients). Characters that could end the style
 * declaration or the HTML attribute (; : " < etc.) are rejected.
 */
const CssValueSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[#a-zA-Z0-9(),.%\s+-]+$/, "Only plain CSS colours or gradients");

export const BadgeIdSchema = z.number().int().nonnegative();

/**
 * Icons admins can pick from (Font Awesome 5 solid). Production builds only
 * ship the icons written out literally in the source, which is why they are
 * listed here in full; this file is scanned by the fontawesome subset plugin.
 */
export const BADGE_ICONS = [
  "fa-trophy",
  "fa-medal",
  "fa-award",
  "fa-crown",
  "fa-star",
  "fa-certificate",
  "fa-gem",
  "fa-ribbon",
  "fa-rocket",
  "fa-bolt",
  "fa-fire",
  "fa-meteor",
  "fa-bomb",
  "fa-keyboard",
  "fa-laptop",
  "fa-desktop",
  "fa-code",
  "fa-terminal",
  "fa-microchip",
  "fa-robot",
  "fa-bug",
  "fa-user-secret",
  "fa-shield-alt",
  "fa-lock",
  "fa-key",
  "fa-hammer",
  "fa-tools",
  "fa-wrench",
  "fa-cogs",
  "fa-user-graduate",
  "fa-graduation-cap",
  "fa-chalkboard-teacher",
  "fa-book",
  "fa-book-open",
  "fa-pen",
  "fa-feather-alt",
  "fa-lightbulb",
  "fa-brain",
  "fa-users",
  "fa-user-friends",
  "fa-user-astronaut",
  "fa-user-ninja",
  "fa-hands-helping",
  "fa-handshake",
  "fa-hand-holding-heart",
  "fa-heart",
  "fa-thumbs-up",
  "fa-hand-peace",
  "fa-hand-sparkles",
  "fa-smile",
  "fa-grin-stars",
  "fa-laugh-beam",
  "fa-baby",
  "fa-flag",
  "fa-flag-checkered",
  "fa-globe",
  "fa-globe-americas",
  "fa-globe-africa",
  "fa-globe-asia",
  "fa-map-marker-alt",
  "fa-compass",
  "fa-anchor",
  "fa-calendar-check",
  "fa-clock",
  "fa-stopwatch",
  "fa-hourglass-half",
  "fa-tachometer-alt",
  "fa-bullseye",
  "fa-check-circle",
  "fa-infinity",
  "fa-magic",
  "fa-atom",
  "fa-flask",
  "fa-satellite",
  "fa-broadcast-tower",
  "fa-video",
  "fa-camera",
  "fa-microphone",
  "fa-headphones",
  "fa-music",
  "fa-bullhorn",
  "fa-comments",
  "fa-palette",
  "fa-gamepad",
  "fa-chess-knight",
  "fa-dice",
  "fa-dragon",
  "fa-cat",
  "fa-dog",
  "fa-paw",
  "fa-dove",
  "fa-crow",
  "fa-sun",
  "fa-moon",
  "fa-snowflake",
  "fa-leaf",
  "fa-seedling",
  "fa-tree",
  "fa-mountain",
  "fa-coffee",
  "fa-pizza-slice",
  "fa-birthday-cake",
  "fa-gift",
] as const;
export const BadgeIconSchema = z.enum(BADGE_ICONS);
export type BadgeIcon = z.infer<typeof BadgeIconSchema>;

export type BadgeSwatch = { name: string; value: string };

/** Colours of the site's default theme, offered first. */
const SITE_COLORS: BadgeSwatch[] = [
  { name: "site green", value: "#72963e" },
  { name: "site background", value: "#00141a" },
  { name: "site panel", value: "#00222b" },
  { name: "site grey", value: "#a0a0a0" },
  { name: "site text", value: "#eeeeee" },
  { name: "site red", value: "#e01b24" },
  { name: "site dark red", value: "#a51d2d" },
];

export const BADGE_TEXT_COLORS: BadgeSwatch[] = [
  { name: "white", value: "#ffffff" },
  ...SITE_COLORS,
  { name: "gold", value: "#e2b714" },
  { name: "black", value: "#000000" },
];

export const BADGE_BACKGROUNDS: BadgeSwatch[] = [
  ...SITE_COLORS,
  { name: "IEEE blue", value: "#00629b" },
  { name: "gold", value: "#b8860b" },
  { name: "silver", value: "#8a8d91" },
  { name: "bronze", value: "#a0672e" },
  { name: "purple", value: "#7e57c2" },
  { name: "orange", value: "#e67e22" },
  {
    name: "green fade",
    value: "linear-gradient(45deg, #72963e 0%, #00222b 100%)",
  },
  {
    name: "IEEE fade",
    value: "linear-gradient(45deg, #00629b 0%, #00141a 100%)",
  },
  {
    name: "gold shine",
    value: "linear-gradient(45deg, #b8860b 0%, #ffd700 50%, #b8860b 100%)",
  },
  {
    name: "fire",
    value: "linear-gradient(45deg, #a51d2d 0%, #e01b24 50%, #e67e22 100%)",
  },
];

/**
 * Simple background animations admins can pick. The keyframes live in the
 * frontend (styles/animations.scss), see badge-controller for the styles.
 */
export const BADGE_ANIMATIONS = [
  {
    value: "shimmer",
    name: "shimmer",
    description: "slides a gradient back and forth",
  },
  {
    value: "rainbow",
    name: "rainbow",
    description: "cycles through rainbow colours, replaces the background",
  },
  {
    value: "hue",
    name: "colour shift",
    description: "slowly shifts the hue of the background",
  },
  {
    value: "pulse",
    name: "pulse",
    description: "gently glows brighter and back",
  },
] as const;
export const BadgeAnimationSchema = z.enum([
  "shimmer",
  "rainbow",
  "hue",
  "pulse",
]);
export type BadgeAnimation = z.infer<typeof BadgeAnimationSchema>;

export const BadgeDefinitionSchema = z.object({
  id: BadgeIdSchema,
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(200),
  /** a Font Awesome icon class, e.g. fa-trophy */
  icon: z
    .string()
    .trim()
    .max(50)
    .regex(/^fa-[a-z0-9-]+$/, "Use a Font Awesome icon class like fa-trophy")
    .optional(),
  /** text colour */
  color: CssValueSchema.optional(),
  background: CssValueSchema.optional(),
  animation: BadgeAnimationSchema.optional(),
  /** animated styles of the built-in badges, cannot be set through the api */
  customStyle: z.string().max(500).optional(),
});
export type BadgeDefinition = z.infer<typeof BadgeDefinitionSchema>;

export const BadgeInputSchema = BadgeDefinitionSchema.omit({
  id: true,
  customStyle: true,
}).extend({
  // new or edited badges can only use icons that are shipped
  icon: BadgeIconSchema.optional(),
});
export type BadgeInput = z.infer<typeof BadgeInputSchema>;

/** Used until an admin changes the badges for the first time. */
export const DEFAULT_BADGES: BadgeDefinition[] = [
  {
    id: 1,
    name: "Developer",
    description: "I made this",
    icon: "fa-laptop",
    color: "white",
    customStyle:
      "animation: rgb-bg 10s linear infinite; background: linear-gradient(45deg in hsl longer hue, hsl(330, 90%, 30%) 0%, hsl(250, 90%, 30%) 100%);",
  },
  {
    id: 2,
    name: "Collaborator",
    description: "I helped make this",
    icon: "fa-code",
    color: "white",
    customStyle:
      "animation: rgb-bg 10s linear infinite; background: linear-gradient(45deg in hsl longer hue, hsl(330, 90%, 30%) 0%, hsl(250, 90%, 30%) 100%);",
  },
  {
    id: 3,
    name: "Server Mod",
    description: "Discord server moderator",
    icon: "fa-hammer",
    color: "white",
    customStyle:
      "animation: rgb-bg 10s linear infinite; background: linear-gradient(45deg in hsl longer hue, hsl(330, 90%, 30%) 0%, hsl(250, 90%, 30%) 100%);",
  },
  {
    id: 4,
    name: "OG Account",
    description: "First 1000 users on the site",
    icon: "fa-baby",
    color: "var(--bg-color)",
    background: "var(--main-color)",
  },
  {
    id: 5,
    name: "OG Discordian",
    description: "First 1000 Discord server members",
    icon: "fa-baby",
    color: "var(--bg-color)",
    background: "var(--main-color)",
  },
  {
    id: 6,
    name: "Supporter",
    description: "Donated money",
    icon: "fa-heart",
    color: "var(--text-color)",
    background: "var(--sub-color)",
  },
  {
    id: 7,
    name: "Sugar Daddy",
    description: "Donated a lot of money",
    icon: "fa-gem",
    color: "var(--bg-color)",
    background: "var(--main-color)",
  },
  {
    id: 8,
    name: "Monkey Supporter",
    description: "Donated more money",
    icon: "fa-heart",
    color: "var(--bg-color)",
    background: "var(--main-color)",
  },
  {
    id: 9,
    name: "White Hat",
    description: "Reported critical vulnerabilities on the site",
    icon: "fa-user-secret",
    color: "var(--bg-color)",
    background: "var(--main-color)",
  },
  {
    id: 10,
    name: "Bug Hunter",
    description: "Reported or helped track down bugs on the site",
    icon: "fa-bug",
    color: "var(--text-color)",
    background: "var(--sub-color)",
  },
  {
    id: 11,
    name: "Content Creator",
    description: "Verified content creator",
    icon: "fa-video",
    color: "var(--text-color)",
    background: "var(--sub-color)",
  },
  {
    id: 12,
    name: "Contributor",
    description: "Contributed to the site",
    icon: "fa-hands-helping",
    color: "var(--text-color)",
    background: "var(--sub-color)",
  },
  {
    id: 13,
    name: "Mythical",
    description: "Yes, I'm actually this fast",
    icon: "fa-rocket",
    color: "white",
    customStyle:
      "animation: rgb-bg 10s linear infinite; background: linear-gradient(45deg in hsl longer hue, hsl(330, 90%, 30%) 0%, hsl(250, 90%, 30%) 100%);",
  },
  {
    id: 14,
    name: "All Year Long",
    description: "Reached a streak of 365 days",
    icon: "fa-fire",
    color: "var(--bg-color)",
    background: "var(--main-color)",
  },
  {
    id: 15,
    name: "Insane",
    description: "I typed for 69 hours straight",
    icon: "fa-bomb",
    color: "white",
    background: "#093d79",
    customStyle:
      "animation: gold-shimmer 10s cubic-bezier(0.5, 0, 0.5, 1) infinite; background: linear-gradient(90deg, rgb(8 31 84) 0%, rgb(18 134 158) 100%); background-size: 200% 200%;",
  },
  {
    id: 16,
    name: "Perfection",
    description: "Longest test with zero mistakes - 4 hours and 1 minute",
    icon: "fa-bullseye",
    color: "white",
    customStyle:
      "animation: gold-shimmer 10s cubic-bezier(0.5, -0.15, 0.5, 1.15) infinite; background: linear-gradient(45deg, #b8860b 0%, #daa520 25%, #ffd700 50%, #daa520 75%, #b8860b 100%); background-size: 200% 200%;",
  },
  {
    id: 17,
    name: "Phineas",
    description: "Ferb, I know what we're gonna do today...",
    icon: "fa-sun",
    color: "white",
    customStyle:
      "animation: rgb-bg 10s linear infinite; background: linear-gradient(45deg in hsl longer hue, hsl(330, 90%, 30%) 0%, hsl(250, 90%, 30%) 100%);",
  },
];
