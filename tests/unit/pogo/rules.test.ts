// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { pressPogo, touchView } from "../../../src/pogo/rules";

describe("pressPogo (J)", () => {
  it("gets on while walking and off again", () => {
    expect(pressPogo(false, "walk", true)).toBe(true);
    expect(pressPogo(true, "walk", true)).toBe(false);
  });
  it("does not get on during a picnic, but gets off", () => {
    expect(pressPogo(false, "walk", false)).toBe(false);
    expect(pressPogo(true, "walk", false)).toBe(false);
  });
  it("changes nothing in the car or the fly view", () => {
    for (const view of ["car", "fly"] as const) {
      expect(pressPogo(false, view, true)).toBe(false);
      expect(pressPogo(true, view, true)).toBe(true);
    }
  });
});

describe("touchView", () => {
  it("shows the pogo buttons only while on the stick on foot", () => {
    expect(touchView("walk", true)).toBe("pogo");
    expect(touchView("walk", false)).toBe("walk");
    expect(touchView("car", true)).toBe("car");
    expect(touchView("fly", true)).toBe("fly");
    expect(touchView("fly", false)).toBe("fly");
  });
});
