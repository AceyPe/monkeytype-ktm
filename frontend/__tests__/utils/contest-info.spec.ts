import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTEST_INFO,
  getContestInfoText,
  renderContestInfo,
} from "../../src/ts/utils/contest-info";

const context = {
  name: "Ada",
  start: "1 Jan 2027, 15:00 UTC",
  end: "1 Jan 2027, 23:59:59 UTC",
  prizes: [{ fromPosition: 1, reward: "Keyboard" }],
};

describe("contest-info", () => {
  it("renders headings, bullets and paragraphs into sections", () => {
    const html = renderContestInfo(
      "Hello {name}!\n\n# Rules\n- one\n- two\nafter",
      context,
    );
    expect(html).toBe(
      "<section><p>Hello Ada!</p></section>" +
        "<section><h3>Rules</h3><ul><li>one</li><li>two</li></ul><p>after</p></section>",
    );
  });

  it("escapes typed html", () => {
    const html = renderContestInfo('<img src=x onerror="alert(1)">', context);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("only turns web links into buttons", () => {
    expect(renderContestInfo("[Join](https://ieee.org)", context)).toContain(
      '<a class="button" href="https://ieee.org" target="_blank"',
    );
    expect(
      renderContestInfo("[Bad](javascript:alert(1))", context),
    ).not.toContain("<a");
  });

  it("fills placeholders, the countdown and the prizes", () => {
    const html = renderContestInfo(
      "**{start}** to {end}, in {countdown}\n{prizes}",
      context,
    );
    expect(html).toContain("<strong>1 Jan 2027, 15:00 UTC</strong>");
    expect(html).toContain('<span class="contestMoreInfoCountdown"></span>');
    expect(html).toContain("Keyboard");
  });

  it("falls back to the default when nothing was saved", () => {
    expect(getContestInfoText({}, "upcoming")).toBe(
      DEFAULT_CONTEST_INFO.upcoming,
    );
    expect(getContestInfoText({ activeInfo: "  " }, "active")).toBe(
      DEFAULT_CONTEST_INFO.active,
    );
    expect(getContestInfoText({ activeInfo: "custom" }, "mini")).toBe("custom");
  });
});
