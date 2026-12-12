import { describe, expect, it } from "vitest";
import { toCsv } from "../../src/ts/utils/csv";

describe("toCsv", () => {
  it("joins rows with CRLF and leaves empty values blank", () => {
    expect(
      toCsv(
        ["a", "b"],
        [
          ["x", undefined],
          [1, null],
        ],
      ),
    ).toBe("a,b\r\nx,\r\n1,");
  });

  it("quotes commas, quotes and new lines", () => {
    expect(toCsv(["v"], [['say "hi", ok'], ["two\nlines"]])).toBe(
      'v\r\n"say ""hi"", ok"\r\n"two\nlines"',
    );
  });

  it("neutralizes spreadsheet formulas in text but not in numbers", () => {
    expect(toCsv(["v"], [["=SUM(A1)"], ["@cmd"], [-5]])).toBe(
      "v\r\n'=SUM(A1)\r\n'@cmd\r\n-5",
    );
  });
});
