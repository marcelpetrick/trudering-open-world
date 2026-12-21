// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039: sparks, dust and sounds of a thrown car.
import { describe, expect, it } from "vitest";
import { honkGain } from "../../../src/audio/bridge";
import { crashLevel } from "../../../src/audio/crash";
import { sparkRate } from "../../../src/car/scrape";
import { SCRAPE_STEP, createWreckFxPlanner } from "../../../src/fx/wreckFx";

const event = (
  kind: Parameters<ReturnType<typeof createWreckFxPlanner>["plan"]>[0]["kind"],
  speed: number,
) => ({
  kind,
  speed,
  vx: 10,
  vz: -5,
});

describe("wreck effects", () => {
  it("throws sparks along the motion and plays a metal crash on a hit", () => {
    const planner = createWreckFxPlanner();
    expect(planner.plan(event("thrown", 20), 10, "carriageway")).toEqual({
      sparks: 50,
      push: [4, -2],
      dust: 0,
      sound: { kind: "metal", gain: crashLevel(20, 10) },
    });
    // At most 60 sparks; a hit far away is silent.
    expect(planner.plan(event("hit", 40), 10000, "other")).toEqual({
      sparks: 60,
      push: [4, -2],
      dust: 0,
    });
  });
  it("adds dust at a wall, and dust with sparks on asphalt only at a landing", () => {
    const planner = createWreckFxPlanner();
    expect(planner.plan(event("wall", 5), 0, "carriageway")).toMatchObject({
      sparks: 20,
      dust: 10,
      sound: { kind: "metal", gain: crashLevel(5, 0) },
    });
    expect(planner.plan(event("wall", 20), 0, "carriageway").dust).toBe(16);
    expect(planner.plan(event("ground", 5), 0, "carriageway")).toEqual({
      sparks: 15,
      push: [4, -2],
      dust: 13,
      sound: { kind: "ground", gain: crashLevel(5, 0) },
    });
    expect(planner.plan(event("ground", 20), 0, "grass" as never)).toMatchObject({
      sparks: 0,
      dust: 24,
    });
    expect(planner.plan(event("ground", 20), 0, "carriageway").sparks).toBe(40);
  });
  it("throws scrape sparks at the bumper rate, carried over from step to step", () => {
    const planner = createWreckFxPlanner();
    expect(SCRAPE_STEP).toBe(1 / 60);
    const perStep = sparkRate(15, "carriageway") * SCRAPE_STEP;
    let total = 0;
    for (let i = 0; i < 60; i++) {
      const plan = planner.plan(event("scrape", 15), 0, "carriageway");
      expect(plan.sound).toBeUndefined();
      expect(plan.dust).toBe(0);
      expect(plan.push).toEqual([5, -2.5]);
      total += plan.sparks;
    }
    expect(total).toBe(Math.floor(perStep * 60 + 1e-9));
    expect(planner.plan(event("scrape", 15), 0, "footway" as never).sparks).toBe(0);
  });
  it("tinkles for broken glass by the distance alone, and does nothing for a panel", () => {
    const planner = createWreckFxPlanner();
    expect(planner.plan(event("glass", 0), 20, "carriageway")).toEqual({
      sparks: 0,
      push: [0, 0],
      dust: 0,
      sound: { kind: "glass", gain: 0.7 * honkGain(20) },
    });
    expect(planner.plan(event("glass", 0), 10000, "carriageway").sound).toBeUndefined();
    expect(planner.plan(event("panel", 30), 0, "carriageway")).toEqual({
      sparks: 0,
      push: [0, 0],
      dust: 0,
    });
  });
});
