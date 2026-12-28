// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: what the driver of the bus is told, and that each hint comes once.
import { describe, expect, it, vi } from "vitest";
import { STEP } from "../../../src/game/walker";
import { createHints, HINT, wayTo, type Hint, type HintView } from "../../../src/riders/hints";

const BUS = { x: 0, z: 0, heading: 0, speed: 0 };
const STILL: HintView = {
  ...{ bus: BUS, driven: true, stage: "driving", here: undefined, wanted: false, riders: 0 },
  ...{ events: [], next: () => undefined },
};
const rolling = (speed: number, changes: Partial<HintView> = {}): HintView => ({
  ...STILL,
  ...{ bus: { ...BUS, speed }, here: 3, wanted: true },
  ...changes,
});
/** All hints of so many seconds of the same view. */
function told(hints: ReturnType<typeof createHints>, view: HintView, seconds: number) {
  const all: Hint[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const hint = hints.step(view);
    if (hint) all.push(hint);
  }
  return all;
}

describe("the hint to stop completely (REQ-090)", () => {
  it("comes once at each stop, when the bus rolls beside people who want on or off", () => {
    const hints = createHints();
    expect(told(hints, rolling(2), HINT.rolls - 0.1)).toEqual([]);
    expect(told(hints, rolling(-2), 10)).toEqual([{ kind: "stop" }]);
    // The next stop, and then the first one again.
    expect(told(hints, rolling(2, { here: 4 }), 5)).toEqual([{ kind: "stop" }]);
    expect(told(hints, rolling(2, { here: undefined, wanted: false }), 5)).toEqual([]);
    expect(told(hints, rolling(2), 5)).toEqual([{ kind: "stop" }]);
  });

  it.each<[string, HintView]>([
    ["faster", rolling(HINT.slow)],
    ["at rest", rolling(0)],
    ["with nobody to serve", rolling(2, { wanted: false })],
    ["after the visit", rolling(2, { stage: "served", wanted: false })],
    ["without a driver", rolling(2, { driven: false })],
    ["with another vehicle", rolling(2, { bus: undefined })],
  ])("does not come %s", (_, view) => {
    expect(told(createHints(), view, 5)).toEqual([]);
  });
});

describe("the hints of a visit (REQ-090)", () => {
  it("say that the doors are open, and how many ride along when they are shut", () => {
    const hints = createHints();
    const open: HintView = { ...STILL, stage: "opening", events: [{ type: "open" }] };
    expect(hints.step(open)).toEqual({ kind: "doors" });
    expect(told(hints, { ...STILL, stage: "boarding", riders: 4 }, 3)).toEqual([]);
    expect(hints.step({ ...STILL, stage: "closing", riders: 5 })).toBeUndefined();
    expect(told(hints, { ...STILL, stage: "served", riders: 5 }, 3)).toEqual([
      { kind: "riders", riders: 5 },
    ]);
  });

  it("say once more to stop when the bus rolled on before all were served", () => {
    const hints = createHints();
    // On the way to the stop they have heard it already.
    expect(told(hints, rolling(2), 5)).toEqual([{ kind: "stop" }]);
    expect(hints.step(rolling(0.5, { stage: "closing", riders: 1 }))).toBeUndefined();
    expect(told(hints, rolling(0.5, { stage: "served", riders: 1 }), 5)).toEqual([
      { kind: "stop" },
    ]);
  });

  it("say nothing when the bus stands again already: the doors open at once", () => {
    const hints = createHints();
    hints.step(rolling(0.5, { stage: "closing", riders: 1 }));
    expect(told(hints, rolling(0, { stage: "served", riders: 1 }), 5)).toEqual([]);
  });

  it("say nothing of an empty bus", () => {
    const hints = createHints();
    hints.step({ ...STILL, stage: "closing" });
    expect(told(hints, { ...STILL, stage: "served" }, 3)).toEqual([]);
  });
});

describe("the hint to the next stop (REQ-090)", () => {
  const next = () => ({ x: 0, z: 244 });
  const ahead: Hint = { kind: "next", metres: 240, way: "ahead" };

  it("comes when the driver gets in, and after each visit", () => {
    const hints = createHints();
    expect(told(hints, { ...STILL, next }, 5)).toEqual([ahead]);
    expect(told(hints, { ...STILL, next, stage: "served" }, 5)).toEqual([]);
    expect(told(hints, { ...STILL, next }, 5)).toEqual([ahead]);
    expect(told(hints, { ...STILL, next, driven: false }, 5)).toEqual([]);
    expect(told(hints, { ...STILL, next }, 5)).toEqual([ahead]);
  });

  it("looks twice a second until there is one", () => {
    const hints = createHints();
    const nothing = vi.fn(() => undefined);
    expect(told(hints, { ...STILL, next: nothing }, 5)).toEqual([]);
    expect(nothing.mock.calls.length).toBeGreaterThanOrEqual(9);
    expect(nothing.mock.calls.length).toBeLessThanOrEqual(11);
    expect(told(hints, { ...STILL, next }, 5)).toEqual([ahead]);
  });

  it("names the side as the driver sees it", () => {
    // 0 looks to +z, and then +x is on the left.
    const ways = [
      [0, 9],
      [9, 1],
      [-9, 1],
      [1, -9],
    ].map(([x = 0, z = 0]) => wayTo(BUS, { x, z }));
    expect(ways).toEqual(["ahead", "left", "right", "behind"]);
    expect(wayTo({ ...BUS, heading: Math.PI / 2 }, { x: 9, z: 0 })).toBe("ahead");
  });
});
