// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a felled tree falls beside the car. The drawn trunk is never in the body of the car for
// more than a few steps, however the player goes on after the hit.
import { Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid, type CollisionRing } from "../../../src/car/collision";
import type { CarInput, CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { createBreakables, type Fallen } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { fallMatrix } from "../../../src/street/postPose";

const STEP = 1 / 60;
const coast: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const gas = { ...coast, throttle: 1 };
const spawn = { x: 0, z: 0, heading: 0 };
/** Below this height (m) a trunk is in the body of the car and not over its roof. */
const ROOF = 1.4;

/** True when the middle of the drawn trunk runs through the body of the vehicle. */
function inside(fallen: Fallen, car: CarState, { length, width }: VehicleSpec): boolean {
  const pose = fallMatrix(fallen, fallen.state, () => 0, new Matrix4());
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  for (let up = 0; up < 0.7 * fallen.height; up += 0.1) {
    const { x, y, z } = new Vector3(fallen.x, up, fallen.z).applyMatrix4(pose);
    if (y > ROOF) continue;
    const [dx, dz] = [x - car.x, z - car.z];
    if (Math.abs(dx * sin + dz * cos) < length / 2 && Math.abs(dx * cos - dz * sin) < width / 2)
      return true;
  }
  return false;
}

interface Run {
  readonly kmh: number;
  /** The tree stands so far to the side of the middle of the car (m). */
  readonly x?: number;
  readonly height?: number;
  readonly after?: (seconds: number) => CarInput;
  readonly houses?: readonly CollisionRing[];
  readonly spec?: VehicleSpec;
  readonly start?: Partial<CarState>;
}

/** Drives at a tree 6 m ahead and on for 6 s. `after` gives the input from the hit on. */
function run({ kmh, x = 0, height = 16, after = () => coast, houses = [], ...rest }: Run) {
  const { spec = redHatchback, start } = rest;
  const tree = { x, z: 6, height };
  const field = createBreakables({
    grid: createCarCollisionGrid(houses, [{ ...tree, radius: 0.25 }]),
    street: emptyStreetLife(),
    trees: [tree],
    groundAt: () => 0,
  });
  let session = newCarSession(spawn);
  session = { ...session, car: { ...session.car, speed: kmh / 3.6, ...start } };
  let [longest, row, felledAt] = [0, 0, Infinity];
  for (let tick = 0; tick < 360; tick++) {
    const felled = field.breaks[0]?.fallen;
    if (felled && felledAt === Infinity) felledAt = tick;
    session = stepCarSession(session, felled ? after((tick - felledAt) * STEP) : gas, field.grid, {
      spawn,
      spec,
      damage: false,
      breaks: (obstacle, contact, car, earlier, { mass, width }) =>
        field.strike(obstacle, contact, { ...car, mass, width }, earlier),
    }).session;
    field.step(STEP, { ...session.car, length: spec.length, width: spec.width });
    const fallen = field.breaks[0]?.fallen;
    row = fallen && inside(fallen, session.car, spec) ? row + 1 : 0;
    longest = Math.max(longest, row);
  }
  const fallen = field.breaks[0]?.fallen;
  if (!fallen) throw new Error("The tree must fall");
  return { longest, fallen, car: session.car };
}

describe("REQ-059 a felled tree and the car", () => {
  const ways: Record<string, (seconds: number) => CarInput> = {
    coasts: () => coast,
    accelerates: () => gas,
    brakes: () => ({ ...coast, brake: true }),
    "pulls the handbrake": () => ({ ...coast, handbrake: true }),
    "steers to the tree": () => ({ ...gas, steer: 1 }),
    "steers away": () => ({ ...gas, steer: -1 }),
    "stops and backs off": (seconds) =>
      seconds < 1.5 ? { ...coast, brake: true } : { ...coast, throttle: -1, steer: 1 },
    "stops and drives on": (seconds) =>
      seconds < 2.5 ? { ...coast, handbrake: true } : { ...gas, steer: 0.5 },
  };
  it.each(Object.keys(ways))("the trunk is not in a car that %s", (name) => {
    const after = ways[name] as (seconds: number) => CarInput;
    for (const kmh of [52, 90, 150])
      for (const x of [0, 0.45, -0.85])
        for (const height of [6, 16, 28]) {
          const { longest } = run({ kmh, x, height, after });
          expect(longest, `${kmh} km/h, ${x} m aside, ${height} m high`).toBeLessThanOrEqual(3);
        }
  });

  it("lies clear of a car that a house stops right behind the tree", () => {
    const house: CollisionRing = [
      [-9, 7.5],
      [9, 7.5],
      [9, 15],
      [-9, 15],
    ];
    for (const x of [0, 0.6]) {
      const { longest, car } = run({ kmh: 90, x, houses: [house] });
      expect(car.z).toBeLessThan(7.5 - redHatchback.length / 2 + 0.01);
      expect(longest).toBeLessThanOrEqual(3);
    }
  });

  it("lies clear of a sliding car and of the wide tank", () => {
    const tyres = { slipAngle: 0.9 } as NonNullable<CarState["tyres"]>;
    const sliding = { heading: 0.9, tyres };
    expect(run({ kmh: 80, start: sliding }).longest).toBeLessThanOrEqual(3);
    expect(run({ kmh: 40, spec: tank }).longest).toBeLessThanOrEqual(3);
    expect(run({ kmh: 40, x: 1.6, spec: tank, after: () => gas }).longest).toBeLessThanOrEqual(3);
  });

  it("falls 50 to 70 degrees off the way, to the side on which it stands", () => {
    const degrees = (x: number) => {
      const [tx, tz] = run({ kmh: 60, x }).fallen.state.toward;
      return (Math.atan2(tx, tz) * 180) / Math.PI;
    };
    // A tree right in the middle falls to the left of the car.
    expect(degrees(0)).toBeCloseTo(50, 6);
    expect(degrees(0.45)).toBeCloseTo(60, 6);
    expect(degrees(-0.45)).toBeCloseTo(-60, 6);
    expect(degrees(0.89)).toBeGreaterThan(69);
    expect(degrees(0.89)).toBeLessThanOrEqual(70);
  });

  it("leaves its stump by no more than the car needs", () => {
    const { x, z, shift = [NaN, NaN] } = run({ kmh: 60 }).fallen;
    expect([x, z]).toEqual([0, 6]);
    // Half the car, half the trunk and 10 cm to the side; the bumper takes it along for a moment.
    const aside = redHatchback.width / 2 + 0.4 + 0.1;
    expect(shift[0]).toBeGreaterThan(aside - 1e-6);
    expect(shift[0]).toBeLessThan(aside + 0.4);
    expect(shift[1]).toBeGreaterThanOrEqual(0);
    expect(shift[1]).toBeLessThan(2.5);
  });

  it("stays where it lies while the car keeps away, and gives way when the car comes back", () => {
    const { fallen, field } = lying();
    expect(field.step(STEP, { ...spawn, z: -20, length: 4, width: 1.8 }).moved).toEqual([]);
    const before = fallen.shift;
    const [tx, tz] = fallen.state.toward;
    const on = { x: fallen.x + tx * 5, z: fallen.z + tz * 5, heading: 0, length: 4, width: 1.8 };
    expect(field.step(STEP, on).moved).toEqual([fallen]);
    expect(fallen.shift).not.toEqual(before);
    expect(inside(fallen, { ...on, speed: 0, steerAngle: 0 }, redHatchback)).toBe(false);
    expect(field.step(STEP, on).moved).toEqual([]);
  });
});

/** A tree of 16 m at (0, 6) that fell without a car near it afterwards. */
function lying(onStreet?: (x: number, z: number) => boolean) {
  const tree = { x: 0, z: 6, height: 16 };
  const field = createBreakables({
    grid: createCarCollisionGrid([], [{ ...tree, radius: 0.25 }]),
    street: emptyStreetLife(),
    trees: [tree],
    groundAt: () => 0,
    ...(onStreet && { onStreet }),
  });
  const [item] = [...field.grid.cells.values()].flat();
  const contact = { kind: "tree", point: [0, 5.75], normal: [0, -1], impactSpeed: 20 } as const;
  const { mass, width } = redHatchback;
  const car = { x: 0, z: 3.7, heading: 0, speed: 20, mass, width };
  const fallen = field.strike(item as object, contact, car)?.fallen;
  if (!fallen) throw new Error("The tree must fall");
  for (let i = 0; i < 300; i++) field.step(STEP);
  return { field, fallen };
}

describe("REQ-059 a trunk across a street", () => {
  it("gives the traffic short boxes along the trunk, only where it lies on a street", () => {
    expect(lying().field.trunks()).toEqual([]);
    expect(lying(() => false).field.trunks()).toEqual([]);
    const { field, fallen } = lying((x) => x > 5);
    const boxes = field.trunks();
    // Six pieces of 1.73 m; the middles of the outer three are beyond x = 5.
    expect(boxes).toHaveLength(3);
    const [tx, tz] = fallen.state.toward;
    for (const { x, z, halfLength, halfWidth, heading } of boxes) {
      expect(halfLength).toBeLessThanOrEqual(1);
      expect(halfWidth).toBeCloseTo(0.4, 6);
      expect(heading).toBeCloseTo(Math.atan2(tx, tz), 9);
      const foot = [fallen.x + (fallen.shift?.[0] ?? 0), fallen.z + (fallen.shift?.[1] ?? 0)];
      const [dx, dz] = [x - (foot[0] as number), z - (foot[1] as number)];
      expect(dx * tz - dz * tx).toBeCloseTo(0, 9);
      // The crown is no obstacle: only the lower two thirds of the tree.
      expect(Math.hypot(dx, dz) + halfLength).toBeLessThanOrEqual(0.65 * 16 + 1e-9);
    }
    // The same list until it moves, so a frame costs nothing.
    expect(field.trunks()).toBe(boxes);
    field.step(STEP, { x: 6, z: 11, heading: 0, length: 4, width: 1.8 });
    expect(field.trunks()).not.toBe(boxes);
  });

  it("is cleared away after 30 s, but only when nobody looks at any part of it", () => {
    const { field, fallen } = lying(() => true);
    const wait = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) field.step(STEP);
    };
    const hidden = () => false;
    wait(24.5);
    expect(field.clearTrunks(hidden)).toEqual([]);
    wait(1);
    expect(field.clearTrunks(() => true)).toEqual([]);
    // Only the top is in view.
    const [tx, tz] = fallen.state.toward;
    const top = (x: number, z: number) => (x - fallen.x) * tx + (z - fallen.z) * tz > 14;
    expect(field.clearTrunks(top)).toEqual([]);
    expect(field.trunks()).not.toEqual([]);
    expect(field.clearTrunks(hidden)).toEqual([fallen]);
    expect(field.trunks()).toEqual([]);
    expect(field.clearTrunks(hidden)).toEqual([]);
    // It is gone: the car does not move it any more.
    expect(field.step(STEP, { x: 5, z: 10, heading: 0, length: 4, width: 1.8 }).moved).toEqual([]);
  });

  it("counts the 30 s from the moment it lies on the street, not from the hit", () => {
    // The street begins beyond the crown; the trunk lies beside it for 40 s.
    const { field } = lying((x) => x > 14);
    const wait = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) field.step(STEP);
    };
    wait(40);
    expect(field.trunks()).toEqual([]);
    // A car pushes it sideways onto the street.
    let x = 0;
    const push = (steps: number) => {
      for (let i = 0; i < steps; i++, x += 0.05)
        field.step(STEP, { x, z: 9, heading: Math.PI / 2, length: 4, width: 1.8 });
    };
    while (field.trunks().length === 0 && x < 20) push(1);
    expect(field.trunks()).not.toEqual([]);
    expect(field.clearTrunks(() => false)).toEqual([]);
    push(10);
    wait(29.7);
    expect(field.clearTrunks(() => false)).toEqual([]);
    wait(0.4);
    expect(field.clearTrunks(() => false)).toHaveLength(1);
  });

  it("stays for good beside the street", () => {
    const { field } = lying(() => false);
    for (let i = 0; i < 40 * 60; i++) field.step(STEP);
    expect(field.clearTrunks(() => false)).toEqual([]);
  });
});
