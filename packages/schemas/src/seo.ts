import { z } from "zod";

/** Every page of the site that has its own title and description. */
export const SeoPageIdSchema = z.enum([
  "test",
  "contest",
  "miniContest",
  "miniContestUpcoming",
  "leaderboards",
  "about",
  "team",
  "login",
  "settings",
  "account",
  "accountSettings",
  "profile",
  "profileSearch",
  "friends",
  "404",
]);
export type SeoPageId = z.infer<typeof SeoPageIdSchema>;

export const SeoPageMetaSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(500),
  })
  .strict();
export type SeoPageMeta = z.infer<typeof SeoPageMetaSchema>;

// every page is required, so none can go missing from a save
const seoPagesShape = {} as Record<SeoPageId, typeof SeoPageMetaSchema>;
for (const id of SeoPageIdSchema.options) {
  seoPagesShape[id] = SeoPageMetaSchema;
}

export const SeoSettingsSchema = z
  .object({
    // shared by every page
    keywords: z.string().trim().max(2000),
    pages: z.object(seoPagesShape).strict(),
  })
  .strict();
export type SeoSettings = z.infer<typeof SeoSettingsSchema>;

/** Where each page lives, for the admin dashboard. */
export const SEO_PAGES: Record<SeoPageId, { label: string; path: string }> = {
  test: { label: "Home (practice)", path: "/" },
  contest: { label: "Contest", path: "/contest" },
  miniContest: { label: "Mini-contest", path: "/mini-contest/…" },
  miniContestUpcoming: {
    label: "Mini-contest (before it starts)",
    path: "/mini-contest/…",
  },
  leaderboards: { label: "Leaderboards", path: "/leaderboards" },
  about: { label: "About", path: "/about" },
  team: { label: "Team", path: "/team" },
  login: { label: "Login", path: "/login" },
  settings: { label: "Settings", path: "/settings" },
  account: { label: "Account", path: "/account" },
  accountSettings: { label: "Account settings", path: "/account-settings" },
  profile: { label: "Profile", path: "/profile/…" },
  profileSearch: { label: "Profile search", path: "/profile" },
  friends: { label: "Friends", path: "/friends" },
  "404": { label: "Page not found", path: "/404" },
};

const HOME_DESCRIPTION =
  "Join the IEEE Keyboard Typing Marathon and compete with participants worldwide, showcase your typing skills, and win exciting prizes. Are you the fastest typist? Join now!";

const MINI_CONTEST_META: SeoPageMeta = {
  title: "IEEE Keyboard Typing Marathon | Mini-contest",
  description:
    "Compete in an IEEE Keyboard Typing Marathon mini-contest: 60 seconds, words only — no numbers or punctuation.",
};

/** Used until an admin saves the SEO tab, and by "reset to default". */
export const DEFAULT_SEO: SeoSettings = {
  keywords: [
    "typing",
    "speed",
    "test",
    "keyboard",
    "marathon",
    "competition",
    "contest",
    "IEEE",
    "IEEE typing competition",
    "Keyboard typing marathon",
    "Typing speed test event",
    "IEEE student competition",
    "Online typing challenge 2025",
    "KTM",
    "Typing test",
    "Typing contest",
    "Keyboard Typing Marathon",
    "IEEE KTM 2025",
    "Professional Typing Competition",
    "Competitive Typing Tournament",
    "IEEE events",
    "IEEE competitions",
    "WPM speed contest",
    "coding typing speed test",
    "technical typing marathon",
  ].join(", "),
  pages: {
    test: {
      title: "IEEE Keyboard Typing Marathon | Global Online Typing Competition",
      description: HOME_DESCRIPTION,
    },
    contest: {
      title: "IEEE Keyboard Typing Marathon | Contest Mode",
      description:
        "Compete in the IEEE Keyboard Typing Marathon contest mode: 60 seconds, words only — no numbers or punctuation.",
    },
    miniContest: MINI_CONTEST_META,
    miniContestUpcoming: MINI_CONTEST_META,
    leaderboards: {
      title: "Leaderboards | IEEE KTM",
      description: HOME_DESCRIPTION,
    },
    about: {
      title: "About the IEEE Keyboard Typing Marathon | Vision & Mission",
      description:
        "Discover the story behind the IEEE Keyboard Typing Marathon (KTM). Learn about our mission to promote digital literacy and technical excellence through competitive typing.",
    },
    team: {
      title: "IEEE Keyboard Typing Marathon | Team",
      description:
        "Meet the dedicated IEEE volunteers behind the KTM. Learn more about the committee driving this global typing initiative.",
    },
    login: { title: "Login | IEEE KTM", description: HOME_DESCRIPTION },
    settings: { title: "Settings | IEEE KTM", description: HOME_DESCRIPTION },
    account: { title: "Account | IEEE KTM", description: HOME_DESCRIPTION },
    accountSettings: {
      title: "Account Settings | IEEE KTM",
      description: HOME_DESCRIPTION,
    },
    profile: { title: "Profile | IEEE KTM", description: HOME_DESCRIPTION },
    profileSearch: {
      title: "Profile | IEEE KTM",
      description: HOME_DESCRIPTION,
    },
    friends: { title: "Friends | IEEE KTM", description: HOME_DESCRIPTION },
    "404": { title: "404 | IEEE KTM", description: HOME_DESCRIPTION },
  },
};

const SEO_PAGE_BY_PATH: Record<string, SeoPageId | null> = {
  "/": "test",
  "/verify": "test",
  "/contest": "contest",
  "/contests": "contest",
  "/leaderboards": "leaderboards",
  "/about": "about",
  "/team": "team",
  "/login": "login",
  "/settings": "settings",
  "/account": "account",
  "/account-settings": "accountSettings",
  "/profile": "profileSearch",
  "/friends": "friends",
  // has no text of its own, uses the home page's like the site does
  "/dashboard": null,
};

/**
 * The page a path opens, matching the frontend routes. Null for pages
 * without their own text, which use the home page's.
 */
export function getSeoPageIdForPath(pathname: string): SeoPageId | null {
  const path =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.replace(/\/+$/, "")
      : pathname;

  if (path in SEO_PAGE_BY_PATH) return SEO_PAGE_BY_PATH[path] ?? null;
  // which one of the two depends on its start time, the crawler can't wait
  if (/^\/mini-contest\/[^/]+$/.test(path)) return "miniContest";
  if (/^\/profile\/[^/]+$/.test(path)) return "profile";
  return "404";
}
