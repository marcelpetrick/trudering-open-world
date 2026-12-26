// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: what needs room and what gives way when the menu changes the vehicle.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid, isBlocked, withPosts } from "../../../src/car/collision";
import { CLEAN_WEAR } from "../../../src/car/damage";
import { newCarSession } from "../../../src/car/session";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { keepDamage, settle } from "../../../src/car/swap";
import { createBodies, type BodySources } from "../../../src/game/bodies";
import { swapProblem } from "../../../src/game/vehicleChoice";
import type { Box } from "../../../src/cars/collision";
import type { PicnicState } from "../../../src/picnic/state";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";
import { NOTHING } from "../game/nothing";

const spawn = { x: 0, z: 0, heading: 0 };
const boxAt = (x: number, z: number): Box => ({
  ...{ x, z, heading: 0 },
  ...{ halfLength: 2, halfWidth: 0.9 },
});
const standing = (x: number, z: number) => ({ ...boxAt(x, z), speed: 0 });
/** A picnic with its blanket (0.8 m to each side) around a place. */
const picnicAt = (x: number) => (): PicnicState => ({
  ...{ phase: "sitting", tick: 0, pourOnPack: 0 },
  site: { x, z: 0, yaw: 0, ground: () => 0 },
});
/** As the menu asks (main.ts): the car grid knows the parked cars. */
const problem = (things: Partial<BodySources>, next: VehicleSpec) =>
  swapProblem({ ...spawn, speed: 0 }, next, {
    wrecked: false,
    blocked: () => false,
    others: createBodies({ ...NOTHING, ...things })({
      without: ["vehicle", "parked", "people", "walker"],
    }),
    walkerFits: () => true,
  });

describe("who needs the room", () => {
  it.each([
    ["a traffic car", { traffic: () => [standing(1, 1)] }],
    ["a car that the tank flattened", { wrecks: () => [{ ...standing(1, 1), low: true }] }],
    ["a police car", { police: () => [standing(30, 1), standing(1, 1)] }],
    ["the picnic blanket", { picnic: picnicAt(1) }],
  ])("%s under the red car refuses it", (_name, things) => {
    expect(problem(things, redHatchback)).toBe(
      "No room here for the red car. Go to a free place and choose again.",
    );
  });

  it("not a car that flies over it, and nothing farther away", () => {
    const wrecks = () => [{ ...standing(0, 0), low: false }];
    expect(problem({ wrecks }, tank)).toBeUndefined();
    const beside = { picnic: picnicAt(2.2) };
    expect(problem(beside, redHatchback)).toBeUndefined();
    expect(problem(beside, tank)).toMatch(/^No room here for the tank/);
  });
});

describe("the damage after a change", () => {
  it("passes on the share of the damage, not the dents and bent wheels", () => {
    const worn = { health: 55, contacts: new Map([["tree", 0.4]] as const), wear: CLEAN_WEAR };
    const session = keepDamage(newCarSession(spawn), worn);
    expect(session.damage).toEqual({ health: 55, contacts: new Map() });
    expect(session).toMatchObject({ car: { x: 0, z: 0, speed: 0 }, wreck: undefined });
  });
});

describe("a vehicle put on things by the menu", () => {
  /** A hedge along the left side, a parked car and a post, all under the tank. */
  const field = () =>
    createBreakables({
      grid: withPosts(withParkedCars(createCarCollisionGrid([]), [[1.2, -2, 0]]), [
        { x: -1, z: 3, radius: 0.07 },
      ]),
      street: {
        ...emptyStreetLife(),
        parkedCars: [[1.2, -2, 0]],
        hedges: [
          {
            p: [
              [1.6, 0],
              [1.6, 40],
            ],
            h: 1.2,
          },
        ],
      },
      trees: [],
      groundAt: () => 0,
    });
  const put = (spec: VehicleSpec) => {
    const world = field();
    const { session, events } = settle(newCarSession(spawn), world.grid, spec, (o, contact, car) =>
      world.strike(o, contact, { ...car, mass: spec.mass, width: spec.width }),
    );
    for (const event of events) if (event.type === "crush") world.drop(event.obstacle);
    return { world, session, events };
  };

  it("breaks and crushes at once what is under the tank, also while nobody drives it", () => {
    const { world, session, events } = put(tank);
    expect(world.breaks.map(({ kind }) => kind)).toEqual(["hedge"]);
    expect(events).toMatchObject([
      { type: "crush", kind: "parked", speed: 0 },
      { type: "crush", kind: "post", speed: 0 },
    ]);
    expect(session.damage.health).toBe(100);
    expect(isBlocked(world.grid, session.car, redHatchback)).toBe(false);
  });

  it("does nothing for the other vehicles", () => {
    for (const spec of [buggy, redHatchback]) {
      const { world, events } = put(spec);
      expect(world.breaks).toEqual([]);
      expect(events).toEqual([]);
    }
  });
});
