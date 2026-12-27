// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: the texts of the language of now, and who hears of another one.
import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "../../../src/text/en";
import { inLanguage, numbers, onLanguage, say, setLanguage } from "../../../src/text/language";
import { MARKED, unmarked } from "./marked";

afterEach(() => setLanguage());

describe("the language of now (REQ-084)", () => {
  it("is English until another one comes in, and again after it", () => {
    expect(say()).toBe(en);
    expect(numbers().num(1.5, 1)).toBe("1.5");
    setLanguage(MARKED);
    expect(say().close).toBe("⟦Close⟧");
    expect(say().dial.trip({ km: 1.5 })).toBe("⟦trip 1.5⟧");
    expect(numbers().num(1.5, 1)).toBe("1,5");
    setLanguage();
    expect(say()).toBe(en);
  });

  it("tells everybody who listens, until they stop", () => {
    const [listener, write] = [vi.fn(), vi.fn()];
    const stop = onLanguage(listener);
    const stopWriting = inLanguage(write);
    // A text that stays is written at once, a listener waits for the change.
    expect([listener, write].map(({ mock }) => mock.calls.length)).toEqual([0, 1]);
    setLanguage(MARKED);
    expect([listener, write].map(({ mock }) => mock.calls.length)).toEqual([1, 2]);
    stop();
    stopWriting();
    setLanguage();
    expect([listener, write].map(({ mock }) => mock.calls.length)).toEqual([1, 2]);
  });
});

describe("the English texts", () => {
  /** Every text without a value in it, with its key. */
  function texts(part: object, path = ""): [string, string][] {
    return Object.entries(part).flatMap(([key, value]: [string, unknown]) => {
      if (typeof value === "string") return [[path + key, value] as [string, string]];
      return typeof value === "object" && value ? texts(value, `${path}${key}.`) : [];
    });
  }

  it("are complete, trimmed and in normal form", () => {
    const all = texts(en);
    expect(all.length).toBeGreaterThan(150);
    for (const [key, text] of all) {
      // The entry without a key cap is the only empty one.
      if (!/^line\.(look|jump)\.key$/.test(key)) expect(text, key).not.toBe("");
      expect(text, key).toBe(text.trim().normalize("NFC"));
    }
  });
});

it("finds a word that stands in no text of the language", () => {
  expect(unmarked("⟦New ⟦Bread⟧ here⟧ · 3 km → Shop", ["Shop"])).toEqual(["km"]);
  expect(unmarked("⟦New⟧ errand")).toEqual(["errand"]);
});
