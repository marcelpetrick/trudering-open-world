// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: numbers and plurals in each language, by the rules of the browser.
import { describe, expect, it } from "vitest";
import { words } from "../../../src/text/words";

describe("plural (REQ-084)", () => {
  it("has one and other in English and German", () => {
    const en = words("en");
    const points = { one: "# point", other: "# points" };
    expect([0, 1, 2, 21].map((count) => en.plural(count, points))).toEqual([
      "0 points",
      "1 point",
      "2 points",
      "21 points",
    ]);
    expect(words("de").plural(1, { one: "# Punkt", other: "# Punkte" })).toBe("1 Punkt");
  });

  it("has one, few and other in Croatian, and a comma in a part of one", () => {
    const { plural } = words("hr");
    const forms = { one: "# bod", few: "# boda", other: "# bodova" };
    expect([1, 2, 5, 11, 21, 22, 1.5].map((count) => plural(count, forms))).toEqual([
      ...["1 bod", "2 boda", "5 bodova", "11 bodova", "21 bod", "22 boda", "1,5 bodova"],
    ]);
  });

  it("has a single form in Chinese, and puts the number at each place", () => {
    expect(words("zh").plural(3, { other: "# 分，#" })).toBe("3 分，3");
  });
});

describe("num (REQ-084)", () => {
  it("has as many digits as asked, or one for a part", () => {
    const { num } = words("en");
    expect([num(1.5, 0), num(1.44), num(2, 1), num(0)]).toEqual(["2", "1.4", "2.0", "0"]);
  });

  it("has the comma of the language, and no sign between the thousands", () => {
    expect((["en", "de", "hr", "zh"] as const).map((one) => words(one).num(1234.5, 1))).toEqual([
      ...["1234.5", "1234,5", "1234,5", "1234.5"],
    ]);
  });
});

it("lists as the language does (REQ-084)", () => {
  expect(words("en").list(["4", "25", "50"])).toBe("4, 25 and 50");
  expect(words("hr").list(["4", "25"])).toBe("4 i 25");
});
