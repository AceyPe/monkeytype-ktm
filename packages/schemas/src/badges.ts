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
  /** animated styles of the built-in badges, cannot be set through the api */
  customStyle: z.string().max(500).optional(),
});
export type BadgeDefinition = z.infer<typeof BadgeDefinitionSchema>;

export const BadgeInputSchema = BadgeDefinitionSchema.omit({
  id: true,
  customStyle: true,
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
