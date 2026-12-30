// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a felled tree falls beside the car. The drawn trunk is never in the body of the car for
// more than a few steps, however the player goes on after the hit.
import { Matrix4, Vector3 } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid, type CollisionRing } from "../../../src/car/collision";
import type { CarInput, CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { createBreakables, type Fallen } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { fallMatrix } from "../../../src/street/postPose";
import { LYING } from "../../../src/street/posts";
import * as trunk from "../../../src/street/trunk";

// The real functions, with their calls counted.
vi.mock("../../../src/street/trunk", { spy: true });
beforeEach(() => vi.clearAllMocks());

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

  it("gives way to each of two vehicles, in both orders of the list (REQ-104)", () => {
    const away = { ...spawn, z: -20, length: 4, width: 1.8 };
    const shiftAfter = (turned: boolean) => {
      const { fallen, field } = lying();
      const [tx, tz] = fallen.state.toward;
      const on = { x: fallen.x + tx * 5, z: fallen.z + tz * 5, heading: 0, length: 4, width: 1.8 };
      const both = turned ? [on, away] : [away, on];
      expect(field.step(STEP, away, { ...away, x: 9 }).moved).toEqual([]);
      expect(field.step(STEP, ...both).moved).toEqual([fallen]);
      expect(inside(fallen, { ...on, speed: 0, steerAngle: 0 }, redHatchback)).toBe(false);
      // In the air it pushes nothing, and the other one still does.
      expect(field.step(STEP, { ...on, flight: { above: 9 } }, away).moved).toEqual([]);
      return fallen.shift;
    };
    expect(shiftAfter(true)).toEqual(shiftAfter(false));
  });
});

/** A tree of 16 m at (0, 6) that fell for so many steps without a car near it afterwards. */
function lying(onStreet?: (x: number, z: number) => boolean, steps = 300) {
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
  for (let i = 0; i < steps; i++) field.step(STEP);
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

describe("REQ-059 the work of a step stays flat over a long drive", () => {
  /** Felled trees of 16 m in a row, 100 m apart, that lie still; and the counted street question. */
  function row(count: number) {
    const trees = Array.from({ length: count }, (_, i) => ({ x: i * 100, z: 6, height: 16 }));
    const onStreet = vi.fn(() => true);
    const field = createBreakables({
      grid: createCarCollisionGrid(
        [],
        trees.map(({ x, z }) => ({ x, z, radius: 0.25 })),
      ),
      street: emptyStreetLife(),
      trees,
      groundAt: () => 0,
      onStreet,
    });
    const { mass, width } = redHatchback;
    const items = new Set([...field.grid.cells.values()].flat());
    for (const item of items) {
      const { x } = item as unknown as { x: number };
      const contact = { kind: "tree", point: [x, 5.75], normal: [0, -1], impactSpeed: 20 } as const;
      field.strike(item, contact, { x, z: 3.7, heading: 0, speed: 20, mass, width });
    }
    for (let i = 0; i < 300; i++) field.step(STEP);
    vi.clearAllMocks();
    return { field, onStreet };
  }
  /** On the trunk of the tree at x = 100. */
  const on = { x: 105, z: 10, heading: 0, length: 4, width: 1.8 };

  it.each([3, 60])("tests one trunk and looks up one trunk among %d", (count) => {
    const { field, onStreet } = row(count);
    const before = field.trunks();
    expect(before).toHaveLength(count * 6);
    expect(field.step(STEP, on).moved).toHaveLength(1);
    expect(vi.mocked(trunk.pushedOut)).toHaveBeenCalledTimes(1);
    // The six pieces of the trunk that moved; the others keep theirs.
    expect(onStreet).toHaveBeenCalledTimes(6);
    const after = field.trunks();
    expect(after.filter((box) => !before.includes(box))).toHaveLength(6);
    expect(after.slice(12)).toEqual(before.slice(12));
  });

  it("asks nothing while the car is far from every trunk", () => {
    const { field, onStreet } = row(3);
    const before = field.trunks();
    expect(field.step(STEP, { ...on, z: 500 }).moved).toEqual([]);
    expect(vi.mocked(trunk.pushedOut)).not.toHaveBeenCalled();
    expect(onStreet).not.toHaveBeenCalled();
    expect(field.trunks()).toBe(before);
  });

  it("asks what is in view only for a trunk that has lain there for 30 s", () => {
    const { field } = row(3);
    const canSee = vi.fn(() => true);
    expect(field.clearTrunks(canSee)).toEqual([]);
    expect(canSee).not.toHaveBeenCalled();
    for (let i = 0; i < 31 * 60; i++) field.step(STEP);
    expect(field.clearTrunks(canSee)).toEqual([]);
    expect(canSee).toHaveBeenCalledTimes(3);
    // The places to look at are kept from the last move.
    expect(vi.mocked(trunk.outline)).not.toHaveBeenCalled();
  });

  it("looks through all trunks again only after 20 m, and for another vehicle", () => {
    const { field } = row(60);
    const far = { ...on, z: 500 };
    const looked = (hull?: typeof on) => {
      vi.mocked(trunk.mayTouch).mockClear();
      field.step(STEP, ...(hull ? [hull] : []));
      return vi.mocked(trunk.mayTouch).mock.calls.length;
    };
    expect(looked(far)).toBe(60);
    expect(looked({ ...far, z: 480 })).toBe(0);
    expect(looked()).toBe(0);
    expect(looked({ ...far, z: 479.9 })).toBe(60);
    expect(looked({ ...far, z: 479.9, length: 7 })).toBe(60);
    expect(looked({ ...far, z: 479.9, length: 7, width: 3.6 })).toBe(60);
    // One trunk is near enough now: all are looked through, and that one is tested.
    expect(looked(on)).toBe(61);
    expect(looked(on)).toBe(1);
  });

  it("knows a trunk that the vehicle reaches before all are looked through again", () => {
    const { field } = row(3);
    const { fallen } = field.breaks[1] as { fallen: Fallen };
    const [tx, tz] = fallen.state.toward;
    const [dx, dz] = fallen.shift ?? [NaN, NaN];
    const along = (way: number) => ({
      ...on,
      x: fallen.x + dx + tx * way,
      z: fallen.z + dz + tz * way,
    });
    // Too far to touch it: 0.8 * 16 m, twice 0.4 m and half of 4 m + 1.8 m are 16.5 m.
    expect(field.step(STEP, along(24)).moved).toEqual([]);
    vi.mocked(trunk.mayTouch).mockClear();
    expect(field.step(STEP, along(5)).moved).toEqual([fallen]);
    expect(vi.mocked(trunk.mayTouch)).toHaveBeenCalledTimes(1);
  });

  it("follows a tree to the ground also when the vehicle is far away and fast", () => {
    const { field } = lying(() => true);
    const { field: other, fallen } = lying(() => true, 0);
    // More than 20 m in each step, so that the trunks are looked up again in every one.
    for (let i = 0; i < 300; i++)
      other.step(STEP, { x: 900 + i * 25, z: 0, heading: 0, length: 4, width: 1.8 });
    expect(fallen.state.resting).toBe(true);
    expect(other.trunks()).toEqual(trunk.stemPieces(fallen));
    expect(other.trunks()).toEqual(field.trunks());
  });
});

describe("REQ-059 the quick test before the exact one", () => {
  const tree = (tilt: number, height: number, toward: readonly [number, number]) => ({
    x: 3,
    z: -2,
    shift: [1, 0.5] as const,
    height,
    lift: 0.025 * height,
    state: { tilt, toward },
  });

  it("is true up to its reach and false beyond it", () => {
    // 0.8 * 20 m, twice 0.5 m, and half of 4 m + 2 m; the foot lies at (4, -1.5).
    const hull = { x: 4, z: 18.5, heading: 0, length: 4, width: 2 };
    const one = tree(LYING, 20, [0, 1]);
    expect(trunk.mayTouch(one, hull)).toBe(true);
    expect(trunk.mayTouch(one, { ...hull, z: 18.51 })).toBe(false);
    expect(trunk.mayTouch(one, { ...hull, z: 23.5 }, 5)).toBe(true);
    expect(trunk.mayTouch(one, { ...hull, z: 23.51 }, 5)).toBe(false);
    // Without a shift the foot is the stump.
    const still = { x: 4, z: -1.5, height: 20, lift: 0.5, state: one.state };
    expect(trunk.mayTouch(still, hull)).toBe(true);
    expect(trunk.mayTouch(still, { ...hull, z: 18.51 })).toBe(false);
  });

  it("never rules out a trunk that the exact one pushes, however it stands", () => {
    let [pushed, ruledOut] = [0, 0];
    for (const { length, width } of [redHatchback, tank])
      for (const height of [2, 9, 40])
        for (const tilt of [0, 0.6, 1.2, LYING, 1.8])
          for (let turn = 0; turn < 12; turn++)
            for (let away = 0; away < 48; away += 0.5) {
              const toward = [Math.sin(turn), Math.cos(turn)] as const;
              const one = tree(tilt, height, toward);
              const [x, z] = [4 + toward[0] * away, -1.5 + toward[1] * away];
              const hull = { x, z, heading: turn * 1.7, length, width };
              const exact = trunk.pushedOut(one, hull) !== undefined;
              const quick = trunk.mayTouch(one, hull);
              if (exact) expect(quick, JSON.stringify({ one, hull })).toBe(true);
              pushed += Number(exact);
              ruledOut += Number(!quick);
            }
    expect(pushed).toBeGreaterThan(1000);
    expect(ruledOut).toBeGreaterThan(1000);
  });
});
