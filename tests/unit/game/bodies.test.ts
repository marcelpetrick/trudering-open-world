// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066, REQ-067, REQ-068, REQ-080: one list of everything solid, for everybody who asks.
import { describe, expect, it, vi } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import {
  blanketOf,
  createBodies,
  figureFits,
  outOfBodies,
  stepOut,
  type BodyKind,
  type BodySources,
} from "../../../src/game/bodies";
import { circleOutOfBox } from "../../../src/cars/collision";
import { IDLE_PICNIC, type PicnicState } from "../../../src/picnic/state";
import { NOTHING } from "./nothing";

const box = (x: number, z = 0) => ({ x, z, heading: 0, halfLength: 2, halfWidth: 1 });
const site = { x: 70, z: 7, yaw: 0.5, ground: () => 0 };
const picnic: PicnicState = { phase: "sitting", tick: 3, site, pourOnPack: 0 };

/** One body of each kind, 10 m apart. */
const sources: BodySources = {
  traffic: () => [{ ...box(10), speed: 8 }],
  wrecks: () => [
    { ...box(20), speed: 0, vx: 3, vz: -2, low: true },
    { ...box(25), speed: 0, vx: 0, vz: 0, low: false },
    { ...box(27), speed: 0, vx: 0, vz: 0, low: true, flat: true },
  ],
  vehicle: () => ({ car: { x: 30, z: 1, heading: 0.2, speed: -4 }, spec: redHatchback }),
  parked: () => [box(40)],
  police: () => [{ ...box(50), speed: 20 }],
  people: () => [{ x: 60, z: 6 }],
  walker: () => ({ x: 65, z: 5 }),
  picnic: () => picnic,
  others: () => [{ ...box(80), speed: 6 }],
};

/** What the list has of each kind. */
const EXPECTED: Record<BodyKind, object> = {
  traffic: { ...box(10), speed: 8 },
  wrecks: { ...box(20), speed: 0, vx: 3, vz: -2, low: true },
  vehicle: {
    ...{ x: 30, z: 1, heading: 0.2, speed: -4 },
    ...{ halfLength: redHatchback.length / 2, halfWidth: redHatchback.width / 2 },
  },
  parked: { ...box(40), speed: 0 },
  police: { ...box(50), speed: 20 },
  people: { x: 60, z: 6, heading: 0, speed: 0, halfLength: 0.3, halfWidth: 0.3, round: true },
  walker: { x: 65, z: 5, heading: 0, speed: 0, halfLength: 0.3, halfWidth: 0.3 },
  picnic: { x: 70, z: 7, heading: 0.5, speed: 0, halfLength: 0.8, halfWidth: 0.8 },
  others: { ...box(80), speed: 6 },
};
const KINDS = Object.keys(EXPECTED) as BodyKind[];

describe("everything solid now", () => {
  it("has every kind once, and no car that flies over the others or is flat (REQ-082)", () => {
    expect(createBodies(sources)()).toEqual(Object.values(EXPECTED));
  });

  it.each(KINDS)("leaves out only the kind %s, and does not ask for it", (kind) => {
    const asked = vi.fn(sources[kind] as () => never);
    const bodies = createBodies({ ...sources, [kind]: asked })({ without: [kind] });
    expect(bodies).toEqual(KINDS.filter((one) => one !== kind).map((one) => EXPECTED[one]));
    expect(asked).not.toHaveBeenCalled();
  });

  it("asks again each time", () => {
    const now = { x: 1 };
    const bodiesNow = createBodies({ ...NOTHING, traffic: () => [{ ...box(now.x), speed: 0 }] });
    expect(bodiesNow()[0]).toMatchObject({ x: 1 });
    now.x = 2;
    expect(bodiesNow()[0]).toMatchObject({ x: 2 });
  });

  it("has a blanket only while a picnic lies there", () => {
    expect(blanketOf(IDLE_PICNIC)).toBeUndefined();
    expect(createBodies(NOTHING)({ without: ["vehicle", "walker"] })).toEqual([]);
    expect(blanketOf({ ...picnic, phase: "packing" })).toMatchObject({ x: 70, halfWidth: 0.8 });
  });
});

describe("where the figure of the player fits", () => {
  it.each(KINDS.filter((kind) => kind !== "walker"))("not in the kind %s", (kind) => {
    const { x, z } = EXPECTED[kind] as { x: number; z: number };
    expect(figureFits(createBodies(sources))(x, z)).toBe(false);
  });

  it("where they stand now, and 0.3 m beside a car", () => {
    const fits = figureFits(createBodies(sources));
    expect(fits(65, 5)).toBe(true);
    expect([fits(41.29, 0), fits(41.31, 0)]).toEqual([false, true]);
  });
});

describe("a round thing beside bodies", () => {
  const two = [box(0), box(2.5)];
  it("is moved out of each in turn, and stays where it touches none", () => {
    expect(outOfBodies({ x: -0.9, z: 0 }, 0.3, two)).toEqual({ x: -1.3, z: 0 });
    // Out of the first one it is in the second one.
    expect(outOfBodies({ x: 0.9, z: 0 }, 0.3, two).x).toBeCloseTo(1.2, 9);
    const free = { x: 9, z: 0 };
    expect(outOfBodies(free, 0.3, two)).toBe(free);
  });
});

describe("out of a house (REQ-065)", () => {
  const door = { x: 0, z: 0 };
  const footing = (canStand: (x: number, z: number) => boolean, isClear = () => true) => ({
    ...{ isClear, canReach: () => canStand },
  });
  const anywhere = footing(() => true);

  it("the player stands at the door when it is free", () => {
    expect(stepOut(door, createBodies(NOTHING), anywhere)).toBe(door);
  });

  it("never in a car that is parked in front of the door", () => {
    const car = box(0.5, 1);
    const spot = stepOut(door, createBodies({ ...NOTHING, parked: () => [car] }), anywhere);
    expect(circleOutOfBox(spot.x, spot.z, 0.3, car)).toBeUndefined();
    expect(Math.hypot(spot.x, spot.z)).toBeLessThanOrEqual(2);
  });

  it("beside a person, on a place where one can stand", () => {
    const people = () => [{ x: 0.2, z: 0 }];
    const east = (x: number) => x < -0.5;
    const spot = stepOut(door, createBodies({ ...NOTHING, people }), footing(east));
    expect(spot.x).toBeLessThan(-0.5);
    expect(Math.hypot(spot.x, spot.z)).toBeCloseTo(1, 9);
  });

  it("at the door when there is no free place near it", () => {
    const people = () => [door];
    expect(
      stepOut(
        door,
        createBodies({ ...NOTHING, people }),
        footing(() => false),
      ),
    ).toBe(door);
  });

  it("not in a fence that is too near to the door, and on the side of the door (CR-09)", () => {
    const from = vi.fn(() => (x: number) => x < -0.5);
    const spot = stepOut(door, createBodies(NOTHING), { isClear: () => false, canReach: from });
    expect(spot.x).toBeLessThan(-0.5);
    expect(from).toHaveBeenCalledWith(door);
  });
});
