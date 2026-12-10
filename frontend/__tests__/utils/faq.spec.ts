import { describe, it, expect } from "vitest";
import { renderFaqAnswer } from "../../src/ts/utils/faq";

describe("renderFaqAnswer", () => {
  it("renders each non-empty line as a paragraph", () => {
    expect(renderFaqAnswer("first\n\n  second  ")).toBe(
      "<p>first</p><p>second</p>",
    );
  });

  it("escapes html", () => {
    expect(renderFaqAnswer('<img src=x onerror="alert(1)">')).toBe(
      "<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>",
    );
  });

  it("turns markdown links into anchors", () => {
    expect(renderFaqAnswer("join [IEEE](https://ieee.org/join?a=1&b=2)")).toBe(
      '<p>join <a href="https://ieee.org/join?a=1&amp;b=2" target="_blank" rel="noreferrer noopener">IEEE</a></p>',
    );
  });

  it("does not open mailto links in a new tab", () => {
    expect(renderFaqAnswer("[mail](mailto:ktm@ieee.org)")).toBe(
      '<p><a href="mailto:ktm@ieee.org">mail</a></p>',
    );
  });

  it("ignores unsafe link protocols", () => {
    expect(renderFaqAnswer("[x](javascript:alert(1))")).toBe(
      "<p>[x](javascript:alert(1))</p>",
    );
  });
});
