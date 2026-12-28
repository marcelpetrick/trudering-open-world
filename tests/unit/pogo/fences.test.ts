// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-047, CR-09: the pogo stick goes over a fence that is lower than its tip, and stops at it below that.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { redHatchback } from "../../../src/car/spec";
import { createBodies } from "../../../src/game/bodies";
import { createCollider } from "../../../src/game/collision";
import { RADIUS } from "../../../src/game/walker";
import { createWalkerWorld } from "../../../src/game/walkerPlace";
import { mountPogo, stepPogo, type PogoState } from "../../../src/pogo/physics";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { NOTHING } from "../game/nothing";

const GROUND = 5;
/** One fence along x at z = 0, so high (m). */
function yard(h: number, rail = false) {
  const p = [
    [-20, 0],
    [20, 0],
  ] as const;
  const street = { ...emptyStreetLife(), fences: [{ p, h, look: "mesh", rail } as const] };
  const grid = createCarCollisionGrid([]);
  const field = createBreakables({ grid, street, trees: [], groundAt: () => GROUND });
  const vehicle = () => ({ car: { x: 90, z: 0, heading: 0, speed: 0 }, spec: redHatchback });
  return createWalkerWorld({
    ...{ collider: createCollider([], []), contains: () => true, heightAt: () => GROUND, vehicle },
    fencesNear: field.fencesNear,
    bodiesNow: createBodies({ ...NOTHING, vehicle, parked: field.standingCars }),
  });
}
const ahead = { forward: 1, strafe: 0, run: true, jump: false };
const stand = { forward: 0, strafe: 0, run: false, jump: false };

/** Each step of a way towards the fence; `jump` holds the key for the big jump. */
function ride(world: ReturnType<typeof yard>, jump: boolean, from = -5, seconds = 6) {
  let pogo = mountPogo({ x: 0, z: from, heading: 0, vx: 0, vz: 0 }, world);
  return Array.from({ length: seconds * 60 }, () => {
    pogo = stepPogo(pogo, { ...ahead, jump }, 0, world);
    return pogo;
  });
}
const last = (steps: readonly PogoState[]) => steps.at(-1) as PogoState;

describe("a fence and the pogo stick (REQ-047, CR-09)", () => {
  it("stops the small hop at a fence of 1 m, and the big jump goes over it", () => {
    expect(last(ride(yard(1), false)).z).toBeCloseTo(-RADIUS, 9);
    expect(last(ride(yard(1), true)).z).toBeGreaterThan(5);
  });

  it("holds both at a fence that is higher than the big jump", () => {
    expect(last(ride(yard(2.6), true)).z).toBeCloseTo(-RADIUS, 9);
    expect(last(ride(yard(2.6), false)).z).toBeCloseTo(-RADIUS, 9);
  });

  it("always holds at the railing of a bridge", () => {
    expect(last(ride(yard(1, true), true)).z).toBeCloseTo(-RADIUS, 9);
  });

  it.each([-5, -4.8, -4.6, -4.4, -4.2, -4, -3.8, -3.6])(
    "is never astride of it while the tip is below its top, from %f m",
    (from) => {
      const steps = ride(yard(1), true, from);
      let before = from;
      for (const { y, z, vz } of steps) {
        const height = y - GROUND;
        if (height < 1) expect(Math.abs(z)).toBeGreaterThanOrEqual(RADIUS - 1e-6);
        // No throw: at most the way out from the middle of the fence, and no speed of it.
        expect(Math.abs(z - before)).toBeLessThan(RADIUS + 0.1);
        expect(Math.abs(vz)).toBeLessThanOrEqual(5.6 + 1e-9);
        before = z;
      }
    },
  );

  it("comes down beside a fence on which it would land, and stays there", () => {
    const world = yard(1);
    const over = { ...mountPogo({ x: 0, z: -0.1, heading: 0, vx: 0, vz: 0 }, world) };
    let pogo: PogoState = { ...over, y: GROUND + 1.5, vy: 0, airborne: true };
    const places = Array.from({ length: 120 }, () => {
      pogo = stepPogo(pogo, stand, 0, world);
      return pogo.z;
    });
    expect(places[0]).toBe(-0.1);
    expect(places.at(-1)).toBeCloseTo(-RADIUS, 9);
    expect(new Set(places.map((z) => z.toFixed(6)))).toEqual(new Set(["-0.100000", "-0.300000"]));
  });

  it("measures the height at the lower end of each step", () => {
    const world = yard(1);
    const rise = (y: number, vy: number) => {
      const at = { ...mountPogo({ x: 0, z: -RADIUS, heading: 0, vx: 0, vz: 5 }, world), vy };
      return stepPogo({ ...at, y: GROUND + y, airborne: true }, ahead, 0, world).z;
    };
    expect(rise(0.99, 4)).toBeCloseTo(-RADIUS, 9);
    expect(rise(1.01, 4)).toBeGreaterThan(-RADIUS + 0.05);
    expect(rise(1.01, -4)).toBeCloseTo(-RADIUS, 9);
  });
});
