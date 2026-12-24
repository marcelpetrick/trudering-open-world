// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071: S tapped twice calls the car; a single or a held S walks backwards as before.
import { describe, expect, it } from "vitest";
import { createDoubleTap, DOUBLE_TAP_MS, typing } from "../../../src/game/doubleTap";

const tap = () => createDoubleTap("KeyS");

describe("a double tap", () => {
  it("is a second press within 0.35 s", () => {
    const keys = tap();
    expect(DOUBLE_TAP_MS).toBe(350);
    expect(keys.down("KeyS", false, 1000)).toBe("first");
    expect(keys.down("KeyS", false, 1350)).toBe("second");
  });

  it("is not two presses farther apart", () => {
    const keys = tap();
    keys.down("KeyS", false, 1000);
    expect(keys.down("KeyS", false, 1351)).toBe("first");
    expect(keys.down("KeyS", false, 1400)).toBe("second");
  });

  it("is not a held key, which repeats", () => {
    const keys = tap();
    keys.down("KeyS", false, 1000);
    expect(keys.down("KeyS", true, 1100)).toBe("other");
    expect(keys.down("KeyS", true, 1200)).toBe("other");
  });

  it("swallows the repeats of a held second press, until the next fresh press", () => {
    const keys = tap();
    keys.down("KeyS", false, 0);
    keys.down("KeyS", false, 100);
    expect(keys.down("KeyS", true, 600)).toBe("held");
    expect(keys.down("KeyS", false, 900)).toBe("first");
    expect(keys.down("KeyS", true, 1500)).toBe("other");
  });

  it("starts anew after a double tap: a third press is a first one", () => {
    const keys = tap();
    keys.down("KeyS", false, 0);
    keys.down("KeyS", false, 100);
    expect(keys.down("KeyS", false, 200)).toBe("first");
  });

  it("is broken by another key, but not by the repeats of one already held", () => {
    const keys = tap();
    keys.down("KeyS", false, 0);
    expect(keys.down("KeyW", false, 50)).toBe("other");
    expect(keys.down("KeyS", false, 100)).toBe("first");
    expect(keys.down("KeyW", true, 150)).toBe("other");
    expect(keys.down("KeyS", false, 200)).toBe("second");
  });

  it("is forgotten on reset, as when the page loses the keyboard or a dialog opens", () => {
    const keys = tap();
    keys.down("KeyS", false, 0);
    keys.reset();
    expect(keys.down("KeyS", false, 100)).toBe("first");
    keys.down("KeyS", false, 200);
    keys.reset();
    expect(keys.down("KeyS", true, 300)).toBe("other");
  });
});

describe("a text field", () => {
  it.each([
    [{ tagName: "INPUT", type: "text" }, true],
    [{ tagName: "INPUT", type: "search" }, true],
    [{ tagName: "INPUT", type: "checkbox" }, false],
    [{ tagName: "INPUT", type: "range" }, false],
    [{ tagName: "TEXTAREA" }, true],
    [{ tagName: "SELECT" }, true],
    [{ tagName: "DIV", isContentEditable: true }, true],
    [{ tagName: "BUTTON" }, false],
    [null, false],
  ])("%o takes the keys: %s", (target, expected) => {
    expect(typing(target)).toBe(expected);
  });
});
