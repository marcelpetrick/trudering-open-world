// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051, REQ-058: the police car stops at the body of a longer vehicle and catches it too. The
// ranges of the rules hold for the red car; the front of the tank is 1.8 m farther out.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid, collideCar } from "../../../src/car/collision";
import { buggy, redHatchback, tank, VEHICLES, type VehicleSpec } from "../../../src/car/spec";
import { boxGap } from "../../../src/cars/collision";
import { NO_CHASE, stepChase, type ChaseState } from "../../../src/police/chase";
import { HALF_LENGTH, HALF_WIDTH, type PolicePose } from "../../../src/police/drive";
import { POLICE, steps } from "../../../src/police/rules";
import { longerBy } from "../../../src/police/space";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { distance, driver, jumps, last, run, there, view, wall } from "./street";

const boxOf = (player: { x: number; z: number; heading: number }, spec: VehicleSpec) => ({
  ...player,
  speed: 0,
  halfLength: spec.length / 2,
  halfWidth: spec.width / 2,
});
const bodyOf = (pose: PolicePose) => ({ ...pose, halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH });

describe("the police car and the size of the vehicle", () => {
  it("counts only the length beyond the red car", () => {
    expect(longerBy(redHatchback)).toBe(0);
    expect(longerBy(buggy)).toBe(0);
    expect(longerBy(tank)).toBeCloseTo((7.7 - 4.1) / 2, 12);
  });

  it.each(VEHICLES)("$id: it stops behind it without touching it, and stands", (spec) => {
    const player = { x: -1.5, z: 0, heading: 0, speed: 0 };
    const own = boxOf(player, spec);
    const longer = longerBy(spec);
    const seen = view({ player, boxes: [own], longer, canSee: (_x, z) => z > 0 });
    const poses = there(run(driver(), 25, seen));
    const gaps = poses.map((pose) => boxGap(bodyOf(pose), own));
    expect(Math.min(...gaps)).toBeGreaterThan(0.5);
    const end = poses.slice(-steps(4));
    expect(end.every(({ x, z }) => x === end[0]?.x && z === end[0].z)).toBe(true);
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange + longer);
  });

  it("finds the way to a tank in a slot that is open only behind it", () => {
    // The yard of queue.test.ts with a gate at z = -15 to -10, and walls beside the tank.
    const grid = createCarCollisionGrid([
      wall(8, 9, -10, 60),
      wall(8, 9, -60, -15),
      wall(8, 40, 60, 61),
      wall(8, 40, -61, -60),
      wall(40, 41, -61, 61),
      wall(18.9, 19.4, -1, 12),
      wall(24.6, 25.1, -1, 12),
      wall(18.9, 25.1, 12, 13),
    ]);
    const player = { x: 22, z: 6, heading: 0, speed: 0 };
    const own = boxOf(player, tank);
    const longer = longerBy(tank);
    const seen = view({ player, boxes: [own], longer, canSee: (_x, z) => z > 0 });
    const poses = there(run(driver({ grid: () => grid }), 40, seen));
    expect(jumps(poses)).toEqual([]);
    expect(Math.min(...poses.map((pose) => boxGap(bodyOf(pose), own)))).toBeGreaterThan(0);
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange + longer);
  }, 30_000);
});

describe("the catch and the size of the vehicle", () => {
  /** The phase after 1.5 s beside a police car that stands `away` metres from the middle. */
  function phaseAt(away: number, spec: VehicleSpec) {
    let state: ChaseState = { ...NO_CHASE, phase: "chasing", driving: true };
    for (let i = 0; i < steps(POLICE.catchTime); i++)
      state = stepChase(state, {
        enabled: () => true,
        driving: true,
        player: { x: 0, z: 0, speed: 0 },
        police: { x: 0, z: away },
        longer: longerBy(spec),
      });
    return state.phase;
  }

  it.each([
    [redHatchback, 7],
    [buggy, 7],
    [tank, 8.8],
  ])("$id is caught up to its own range", (spec, range) => {
    expect(phaseAt(range - 0.01, spec)).toBe("caught");
    expect(phaseAt(range + 0.01, spec)).toBe("chasing");
  });
});

describe("the police car and a fence that the player broke (REQ-059)", () => {
  it.each(VEHICLES.filter(({ soft }) => !soft))(
    "$id tears a gap that the police car drives through",
    (spec) => {
      // A yard behind a fence of 120 m along the street.
      const walls = [wall(8, 40, 60, 61), wall(8, 40, -61, -60), wall(40, 41, -61, 61)];
      const line = [
        [8.5, -60],
        [8.5, 60],
      ] as const;
      const breakables = createBreakables({
        grid: createCarCollisionGrid(walls),
        street: { ...emptyStreetLife(), fences: [{ p: line, h: 1 }] },
        trees: [],
        groundAt: () => 0,
      });
      const player = { x: 24, z: -5.3, heading: Math.PI / 2, speed: 0 };
      const seen = view({
        player,
        boxes: [boxOf(player, spec)],
        longer: longerBy(spec),
        canSee: (_x, z) => z > 0,
      });
      const police = driver({ grid: () => breakables.grid });
      // It looks at the closed fence first.
      const before = there(run(police, 20, seen));
      expect(Math.max(...before.map(({ x }) => x))).toBeLessThan(8.5);

      const from = { x: 3, z: player.z, heading: Math.PI / 2, speed: 14, steerAngle: 0 };
      const hit = collideCar(breakables.grid, from, { ...from, x: 9 }, undefined, 0, spec);
      if (!hit.contact) throw new Error("The vehicle must meet the fence");
      const { mass, width } = spec;
      const hitter = { ...hit.car, speed: 14, mass, width };
      expect(breakables.strike(hit.obstacle, hit.contact, hitter)?.kind).toBe("fence");
      // It may start again on the street, but no street leads into the yard.
      const after = there(run(police, 60, seen));
      expect(distance(last(after), player)).toBeLessThan(POLICE.catchRange + longerBy(spec));
    },
    60_000,
  );
});
