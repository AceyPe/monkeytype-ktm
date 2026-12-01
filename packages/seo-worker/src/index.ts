import { SeoSettingsSchema, type SeoSettings } from "@monkeytype/schemas/seo";
import { getMetaTargets } from "./meta";

/**
 * Sits in front of the site on Cloudflare. Link previews (WhatsApp, Facebook,
 * LinkedIn, X, Slack) read the HTML without running any JavaScript, so this
 * puts each page's SEO text from the admin dashboard into the HTML itself.
 * Anything that goes wrong serves the page exactly as before.
 */

type Env = {
  API_URL: string;
};

// how long the SEO text is reused before asking the API again
const SEO_CACHE_SECONDS = 60;
// a slow API must not slow the site down, the page is served without it
const SEO_TIMEOUT_MS = 1500;

export async function getSeoSettings(
  apiUrl: string,
): Promise<SeoSettings | null> {
  try {
    const init: RequestInit & RequestInitCfProperties = {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(SEO_TIMEOUT_MS),
      cf: { cacheTtl: SEO_CACHE_SECONDS, cacheEverything: true },
    };
    const response = await fetch(`${apiUrl.replace(/\/$/, "")}/seo`, init);
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: unknown };
    const parsed = SeoSettingsSchema.safeParse(body.data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function isHtmlPage(request: Request, response: Response): boolean {
  return (
    (request.method === "GET" || request.method === "HEAD") &&
    response.ok &&
    (response.headers.get("content-type") ?? "").includes("text/html")
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await fetch(request);
    if (!isHtmlPage(request, response)) return response;

    const settings = await getSeoSettings(env.API_URL);
    if (settings === null) return response;

    let rewriter = new HTMLRewriter();
    for (const target of getMetaTargets(settings, new URL(request.url))) {
      rewriter = rewriter.on(target.selector, {
        element(element) {
          // both escape the text, so nothing typed in the dashboard can
          // become HTML
          if (target.kind === "text") {
            element.setInnerContent(target.value);
          } else {
            element.setAttribute("content", target.value);
          }
        },
      });
    }
    return rewriter.transform(response);
  },
};
