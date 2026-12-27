// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071 (CR-12): a short tap of a key and a held one, told apart by the times of the key events.
import { describe, expect, it } from "vitest";
import { createShortTap, TAP_MS, typing } from "../../../src/game/shortTap";

describe("a key that goes down", () => {
  it("is a tap when it goes up within 200 ms, by the time of the events", () => {
    const tap = createShortTap();
    expect(TAP_MS).toBe(200);
    tap.down(1000);
    expect(tap.up(1199)).toBe(true);
    tap.down(2000);
    expect(tap.up(2200)).toBe(false);
  });

  it("is held from 200 ms on, and says so once", () => {
    const tap = createShortTap();
    expect(tap.tick(5000)).toBe(false);
    tap.down(1000);
    expect([tap.tick(1199), tap.tick(1200), tap.tick(1300)]).toEqual([false, true, false]);
    expect(tap.up(1300)).toBe(false);
    // The next press begins anew.
    tap.down(1400);
    expect([tap.tick(1500), tap.tick(1600)]).toEqual([false, true]);
  });

  it("is still a tap when a slow picture came between: the events have the right times", () => {
    const tap = createShortTap();
    tap.down(1000);
    expect(tap.tick(1500)).toBe(true);
    expect(tap.up(1100)).toBe(true);
  });

  it("is nothing any more once it is ended, and goes up only once", () => {
    const tap = createShortTap();
    tap.down(1000);
    tap.end();
    expect([tap.tick(1300), tap.up(1100)]).toEqual([false, false]);
    tap.down(2000);
    expect([tap.up(2100), tap.up(2150)]).toEqual([true, false]);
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
