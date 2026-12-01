import { getSeoPageIdForPath, type SeoSettings } from "@monkeytype/schemas/seo";

/** One tag in the page's head and the text it should get. */
export type MetaTarget =
  | { selector: string; kind: "text"; value: string }
  | { selector: string; kind: "content"; value: string };

/** The tags head.html ships with, filled for the page being opened. */
export function getMetaTargets(settings: SeoSettings, url: URL): MetaTarget[] {
  const pageId = getSeoPageIdForPath(url.pathname);
  // pages without their own text use the home page's, like the site does
  const meta = settings.pages[pageId ?? "test"];
  const content = (selector: string, value: string): MetaTarget => ({
    selector,
    kind: "content",
    value,
  });

  return [
    { selector: "title", kind: "text", value: meta.title },
    content('meta[name="name"]', meta.title),
    content('meta[name="description"]', meta.description),
    content('meta[name="keywords"]', settings.keywords),
    content('meta[property="og:title"]', meta.title),
    content('meta[property="og:description"]', meta.description),
    // query strings left out, they can carry anything
    content('meta[property="og:url"]', url.origin + url.pathname),
    content('meta[name="twitter:title"]', meta.title),
    content('meta[name="twitter:description"]', meta.description),
  ];
}
