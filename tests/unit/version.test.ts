// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { formatVersion, hudText } from "../../src/version";

describe("formatVersion", () => {
  it("prefixes a semantic version with v", () => {
    expect(formatVersion("0.1.30")).toBe("v0.1.30");
  });
  it("trims surrounding whitespace and the newline from VERSION", () => {
    expect(formatVersion(" 0.2.0\n")).toBe("v0.2.0");
  });
  it("shows a placeholder for anything that is not MAJOR.MINOR.PATCH", () => {
    expect(formatVersion("")).toBe("v?");
    expect(formatVersion("0.1")).toBe("v?");
    expect(formatVersion("v0.1.2")).toBe("v?");
    expect(formatVersion("0.1.٣")).toBe("v?");
  });
});

describe("hudText", () => {
  it("shows name and version while loading", () => {
    expect(hudText("0.2.0", false)).toBe("Trudering open world v0.2.0");
  });
  it("adds ready after the first frame", () => {
    expect(hudText("0.2.0", true)).toBe("Trudering open world v0.2.0 · ready");
  });
});
