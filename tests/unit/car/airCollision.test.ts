// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: a car in the air passes over what is lower than it; houses, trees and posts stop it.
import { describe, expect, test } from "vitest";
import {
  collideCar,
  createCarCollisionGrid,
  isBlocked,
  tallThings,
  type CarCollisionGrid,
} from "../../../src/car/collision";
import type { CarInput, CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { redHatchback } from "../../../src/car/spec";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";

const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const box = (z: number, half = 0.4) => [
  [-9, z - half] as const,
  [9, z - half] as const,
  [9, z + half] as const,
  [-9, z + half] as const,
];
const flying = (z: number, above: number, climb = 0): CarState => ({
  x: 0,
  z,
  heading: 0,
  speed: 20,
  steerAngle: 0,
  flight: { y: above, climb, above, top: above, seconds: 0.1, length: 1 },
});
const ground = () => 0;

describe("the height of an obstacle", () => {
  const low = createCarCollisionGrid([box(5)], [], 12, "fence", { top: 1.2 });
  const hits = (grid: CarCollisionGrid, above: number) =>
    collideCar(grid, flying(2, above), flying(2.9, above)).contact?.kind;

  test("a car passes over a hedge only when it is higher", () => {
    expect(hits(low, 1.3)).toBeUndefined();
    expect(hits(low, 1.1)).toBe("fence");
    expect(hits(low, 0)).toBe("fence");
    const rolling: CarState = { x: 0, z: 2, heading: 0, speed: 20, steerAngle: 0 };
    expect(collideCar(low, rolling, { ...rolling, z: 2.9 }).contact?.kind).toBe("fence");
  });

  test("what has no height stops it at any height", () => {
    expect(hits(createCarCollisionGrid([box(5)]), 50)).toBe("building");
    expect(hits(createCarCollisionGrid([], [{ x: 0, z: 5, radius: 0.25 }]), 50)).toBe("tree");
    const post = createCarCollisionGrid([], [{ x: 0, z: 5, radius: 0.06 }], 12, "post");
    expect(hits(post, 50)).toBe("post");
  });

  test("an obstacle can let a car through that comes from its open side", () => {
    const gate = createCarCollisionGrid([box(5)], [], 12, "fence", {
      top: 1,
      open: (_, z) => z < 3,
    });
    expect(hits(gate, 0)).toBeUndefined();
    const back = { ...flying(9, 0), speed: -20 };
    delete back.flight;
    expect(collideCar(gate, back, { ...back, z: 7 }).contact?.kind).toBe("fence");
    expect(isBlocked(gate, { ...back, z: 5 }, redHatchback)).toBe(true);
    expect(isBlocked(gate, { ...back, z: 2.9 }, redHatchback)).toBe(false);
  });
});

describe("the things on the street", () => {
  const street = {
    ...emptyStreetLife(),
    hedges: [
      {
        p: [
          [-20, 10],
          [20, 10],
        ],
        h: 1.2,
      },
    ],
    benches: [[0, 20]],
    bins: [[0, 30]],
    parkedCars: [[0, 40, 0]],
    fences: [],
  } as unknown as ReturnType<typeof emptyStreetLife>;
  const breakables = () =>
    createBreakables({
      grid: withParkedCars(
        createCarCollisionGrid([], [{ x: 0, z: 60, radius: 0.25 }]),
        street.parkedCars,
      ),
      street,
      trees: [{ x: 0, z: 60, height: 12 }],
      groundAt: ground,
    });
  /** Flies on at a height and returns where it met something. */
  const meets = (above: number) => {
    const { grid } = breakables();
    const found = new Set<number>();
    for (let z = 0; z < 70; z += 0.2) {
      const { contact } = collideCar(grid, flying(z, above), flying(z + 0.2, above));
      if (contact) found.add(Math.round((contact.point[1] - 1) / 10) * 10);
    }
    return [...found];
  };

  test("each has its height: hedge, bench, bin and parked car; the tree has none", () => {
    expect(meets(0)).toEqual([10, 20, 30, 40, 60]);
    expect(meets(0.83)).toEqual([10, 20, 40, 60]);
    expect(meets(1)).toEqual([10, 40, 60]);
    expect(meets(1.3)).toEqual([40, 60]);
    expect(meets(1.7)).toEqual([60]);
    // The gun of the tank still knows a bin from a house or a tree.
    expect(tallThings(breakables().grid, 0, 30, 5).trees).toEqual([]);
  });

  test("landing in a hedge or on a parked car: no jump, no trap, and the drive goes on", () => {
    for (const [target, height] of [
      [10, 1.4],
      [40, 1.9],
    ] as const) {
      const field = breakables();
      const spawn = { x: 0, z: 0, heading: 0 };
      let session = { ...newCarSession(spawn), car: flying(target - 1, height, -3) };
      let lands = 0;
      for (let tick = 0; tick < 240; tick++) {
        const before = session.car;
        const step = stepCarSession(session, { ...idle, throttle: 1 }, field.grid, {
          spawn,
          road: { groundAt: ground, surfaceAt: () => "carriageway" },
          roofs: field.roofs,
          breaks: (obstacle, contact, car, earlier, vehicle) =>
            field.strike(obstacle, contact, { ...car, ...vehicle }, earlier),
        });
        session = step.session;
        field.step(1 / 60, { ...session.car, length: 4.1, width: 1.8 });
        lands += step.events.filter(({ type }) => type === "land").length;
        const { x, z } = session.car;
        // At most the way of one step, and the way out of a hedge; off a car it slides.
        const most = target === 40 ? Math.abs(before.speed) / 60 + 0.1 : 2.5;
        expect(Math.hypot(x - before.x, z - before.z)).toBeLessThan(most);
      }
      expect(lands).toBe(1);
      expect(session.car.z).toBeGreaterThan(target + 5);
    }
  });
});
