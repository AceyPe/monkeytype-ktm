import { describe, it, expect } from "vitest";
import {
  DEFAULT_SEO,
  SeoSettingsSchema,
  getSeoPageIdForPath,
} from "../src/seo";

describe("seo", () => {
  it("has valid defaults", () => {
    expect(SeoSettingsSchema.safeParse(DEFAULT_SEO).success).toBe(true);
  });

  it.each([
    ["/", "test"],
    ["/contest", "contest"],
    ["/contests", "contest"],
    ["/about", "about"],
    ["/about/", "about"],
    ["/leaderboards", "leaderboards"],
    ["/account-settings", "accountSettings"],
    ["/profile", "profileSearch"],
    ["/profile/someone", "profile"],
    ["/mini-contest/ieee-day-2027", "miniContest"],
    ["/dashboard", null],
    ["/no-such-page", "404"],
    ["/mini-contest/a/b", "404"],
  ])("maps %s to %s", (path, pageId) => {
    expect(getSeoPageIdForPath(path)).toBe(pageId);
  });
});
