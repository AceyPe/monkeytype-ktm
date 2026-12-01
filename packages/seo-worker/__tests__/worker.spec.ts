import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SEO, type SeoSettings } from "@monkeytype/schemas/seo";
import { getMetaTargets } from "../src/meta";
import worker from "../src/index";

const env = { API_URL: "https://api.example.org" };

function settingsWith(about: SeoSettings["pages"]["about"]): SeoSettings {
  const settings = structuredClone(DEFAULT_SEO);
  settings.pages.about = about;
  return settings;
}

describe("getMetaTargets", () => {
  const values = (settings: SeoSettings, url: string): Map<string, string> =>
    new Map(
      getMetaTargets(settings, new URL(url)).map((it) => [
        it.selector,
        it.value,
      ]),
    );

  it("fills every tag for the page", () => {
    const tags = values(
      settingsWith({ title: "About KTM", description: "Who we are" }),
      "https://ieeektm.org/about?ref=x",
    );
    expect(tags.get("title")).toBe("About KTM");
    expect(tags.get('meta[name="description"]')).toBe("Who we are");
    expect(tags.get('meta[property="og:title"]')).toBe("About KTM");
    expect(tags.get('meta[property="og:description"]')).toBe("Who we are");
    expect(tags.get('meta[name="twitter:title"]')).toBe("About KTM");
    expect(tags.get('meta[name="keywords"]')).toBe(DEFAULT_SEO.keywords);
    expect(tags.get('meta[property="og:url"]')).toBe(
      "https://ieeektm.org/about",
    );
  });

  it("uses the home page text for pages without their own", () => {
    const tags = values(DEFAULT_SEO, "https://ieeektm.org/dashboard");
    expect(tags.get("title")).toBe(DEFAULT_SEO.pages.test.title);
  });

  it("maps mini-contest links", () => {
    const tags = values(DEFAULT_SEO, "https://ieeektm.org/mini-contest/abc");
    expect(tags.get("title")).toBe(DEFAULT_SEO.pages.miniContest.title);
  });
});

/** Stands in for Cloudflare's HTMLRewriter on a few fake tags. */
type FakeTag = { attributes: Map<string, string>; content?: string };
let tags: Map<string, FakeTag>;
let rewriterOptions: (undefined | { html?: boolean })[];

class FakeHTMLRewriter {
  private handlers: [string, (element: unknown) => void][] = [];

  on(selector: string, handler: { element(element: unknown): void }): this {
    this.handlers.push([selector, handler.element]);
    return this;
  }

  transform(response: Response): Response {
    for (const [selector, handle] of this.handlers) {
      const tag = tags.get(selector);
      if (tag === undefined) continue;
      handle({
        setAttribute(name: string, value: string) {
          tag.attributes.set(name, value);
          return this;
        },
        setInnerContent(content: string, options?: { html?: boolean }) {
          rewriterOptions.push(options);
          tag.content = content;
          return this;
        },
      });
    }
    return new Response("rewritten", response);
  }
}

describe("worker", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const html = (): Response =>
    new Response("<html></html>", {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  const seo = (data: unknown): Response =>
    new Response(JSON.stringify({ message: "SEO retrieved", data }), {
      headers: { "content-type": "application/json" },
    });

  beforeEach(() => {
    tags = new Map([
      ["title", { attributes: new Map() }],
      ['meta[name="description"]', { attributes: new Map() }],
    ]);
    rewriterOptions = [];
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("HTMLRewriter", FakeHTMLRewriter);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const routeFetch = (page: Response, api: Response | Error): void => {
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith(env.API_URL)) {
        if (api instanceof Error) throw api;
        return api;
      }
      return page;
    });
  };

  it("puts the page's text into the html", async () => {
    const typed = '<script>alert("x")</script>';
    routeFetch(html(), seo(settingsWith({ title: typed, description: "d" })));

    const res = await worker.fetch(
      new Request("https://ieeektm.org/about"),
      env,
    );

    expect(await res.text()).toBe("rewritten");
    expect(tags.get("title")?.content).toBe(typed);
    // the text is never inserted as html, the runtime escapes it
    expect(rewriterOptions).toEqual([undefined]);
    expect(
      tags.get('meta[name="description"]')?.attributes.get("content"),
    ).toBe("d");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.org/seo",
      expect.objectContaining({ cf: { cacheTtl: 60, cacheEverything: true } }),
    );
  });

  it("leaves anything but html alone", async () => {
    const script = new Response("js", {
      headers: { "content-type": "text/javascript" },
    });
    routeFetch(script, seo(DEFAULT_SEO));

    const res = await worker.fetch(
      new Request("https://ieeektm.org/js/app.js"),
      env,
    );

    expect(res).toBe(script);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the api is down", new Error("offline")],
    ["the api fails", new Response("nope", { status: 500 })],
    ["the api sends something else", new Response("{}")],
  ])("serves the page as it is when %s", async (_name, api) => {
    const page = html();
    routeFetch(page, api);

    const res = await worker.fetch(new Request("https://ieeektm.org/"), env);

    expect(res).toBe(page);
  });
});
