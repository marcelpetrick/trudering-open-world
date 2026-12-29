// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: the way through the air: how long, how high, and that its end may still move.
import { describe, expect, it } from "vitest";
import {
  FLIGHT,
  FLIGHT_STEPS,
  isOver,
  placeOf,
  startThrow,
  stepThrow,
  turnTo,
  type Throw,
} from "../../../src/border/arc";

const FROM = { x: 0, y: 500, z: 0, heading: 0 };
const TO = { x: 0, y: 510, z: -100, heading: Math.PI / 2 };

/** All places of a throw, with a change on the way. */
function fly(change?: { at: number; to: typeof TO }) {
  let now: Throw = startThrow(FROM, TO);
  const places = [placeOf(now)];
  while (!isOver(now)) {
    if (now.steps === change?.at) now = { ...now, to: change.to };
    now = stepThrow(now);
    places.push(placeOf(now));
  }
  return { now, places };
}

describe("the arc", () => {
  it("takes 4.2 s, goes 30 m up and ends exactly at its aim", () => {
    const { places } = fly();
    expect(FLIGHT_STEPS).toBe(252);
    expect(places).toHaveLength(FLIGHT_STEPS + 1);
    expect(places[0]).toMatchObject(FROM);
    const last = places.at(-1);
    for (const key of ["x", "y", "z", "heading"] as const)
      expect(last?.[key]).toBeCloseTo(TO[key], 6);
    const middle = places[FLIGHT_STEPS / 2];
    expect(middle?.z).toBeCloseTo(-50, 6);
    expect(middle?.y).toBeCloseTo(505 + FLIGHT.height, 6);
    expect(middle?.base).toBeCloseTo(505, 6);
    expect(Math.max(...places.map(({ y, base }) => y - base))).toBeCloseTo(FLIGHT.height, 6);
  });

  it("rises before it moves on, and has slowed down before the ground: 8 m up after 4 m of way", () => {
    const { places } = fly();
    for (const { z, y, base } of places) if (z < -4 && z > -96) expect(y - base).toBeGreaterThan(8);
  });

  it("knows its speed over the ground", () => {
    const { places } = fly();
    places.slice(1).forEach(({ z, pace }, i) => {
      const before = places[i] ?? places[0];
      expect(Math.abs(z - (before?.z ?? 0)) * 60).toBeCloseTo((pace + (before?.pace ?? 0)) / 2, 1);
    });
  });

  it("moves its end to another place without a jump, and is there before the touch", () => {
    const to = { x: 30, y: 512, z: -90, heading: -Math.PI / 2 };
    const { now, places } = fly({ at: FLIGHT_STEPS - 46, to });
    expect(now.aim).toEqual(to);
    const last = places.at(-1);
    for (const key of ["x", "y", "z"] as const) expect(last?.[key]).toBeCloseTo(to[key], 6);
    places.slice(1).forEach(({ x }, i) => {
      expect(Math.abs(x - (places[i]?.x ?? 0))).toBeLessThan(2.5);
    });
    expect(Math.abs((places.at(-11)?.x ?? 0) - to.x)).toBeLessThan(1);
  });

  it("turns the short way round", () => {
    expect(turnTo(3, -3)).toBeCloseTo(2 * Math.PI - 6, 9);
    expect(turnTo(0.5, 0.2)).toBeCloseTo(-0.3, 9);
  });
});
