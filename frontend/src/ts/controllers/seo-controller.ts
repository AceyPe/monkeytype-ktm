import Ape from "../ape";
import * as Misc from "../utils/misc";
import * as Strings from "../utils/strings";
import * as ActivePage from "../states/active-page";
import {
  DEFAULT_SEO,
  SeoPageIdSchema,
  type SeoPageMeta,
  type SeoSettings,
} from "@monkeytype/schemas/seo";

/** Saved by admins in the dashboard SEO tab, the defaults until loaded. */
let seoSettings: SeoSettings = DEFAULT_SEO;
let activePage: { id: string; display?: string } = { id: "loading" };

function getSeoMetadata(pageId: string): SeoPageMeta | undefined {
  const parsed = SeoPageIdSchema.safeParse(pageId);
  return parsed.success ? seoSettings.pages[parsed.data] : undefined;
}

function setMetaContent(selector: string, content: string): void {
  const metaTag = document.querySelector(selector);
  if (metaTag instanceof HTMLMetaElement) {
    metaTag.content = content;
  }
}

function updateTitle(page: { id: string; display?: string }): void {
  const seoMetadata = getSeoMetadata(page.id);
  if (seoMetadata !== undefined) {
    Misc.updateTitle(seoMetadata.title);
  } else {
    const titleString =
      page.display ?? Strings.capitalizeFirstLetterOfEachWord(page.id);
    Misc.updateTitle(`${titleString} | IEEE KTM`);
  }
}

function updateSeoMetadata(page: { id: string }): void {
  // pages without their own text, like the dashboard, use the home page's
  const seoMetadata = getSeoMetadata(page.id) ?? seoSettings.pages.test;

  setMetaContent('meta[name="name"]', seoMetadata.title);
  setMetaContent('meta[name="description"]', seoMetadata.description);
  setMetaContent('meta[name="keywords"]', seoSettings.keywords);
  setMetaContent('meta[property="og:title"]', seoMetadata.title);
  setMetaContent('meta[property="og:description"]', seoMetadata.description);
  setMetaContent('meta[name="twitter:title"]', seoMetadata.title);
  setMetaContent('meta[name="twitter:description"]', seoMetadata.description);
}

/** The tab title and meta tags of the page being opened. */
export function applyPage(page: { id: string; display?: string }): void {
  activePage = page;
  updateTitle(page);
  updateSeoMetadata(page);
}

/** Uses new SEO text right away, for the page that is already open too. */
export function setSettings(settings: SeoSettings): void {
  seoSettings = settings;
  const page =
    activePage.id === ActivePage.get() ? activePage : { id: ActivePage.get() };
  applyPage(page);
}

export async function load(): Promise<void> {
  const response = await Ape.seo.get();
  if (response.status === 200) setSettings(response.body.data);
}
