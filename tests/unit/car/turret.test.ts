// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: the turret turns the gun of the tank aside, so the gun never enters a house.
// REQ-097: where a shot of paint leaves the gun, and how the gun jumps back.
import { Vector3, type Box3, type Mesh } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  createCarCollisionGrid,
  tallThings,
  type CarCollisionGrid,
  type CollisionRing,
} from "../../../src/car/collision";
import type { CarInput, CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { tank } from "../../../src/car/spec";
import { createTankModel } from "../../../src/car/tankModel";
import { GUN_REACH } from "../../../src/car/turret";
import { TRUNK_RADIUS } from "../../../src/game/collision";

vi.setConfig({ testTimeout: 60_000 });

const DT = 1 / 60;
const gas: CarInput = { throttle: 1, steer: 0, brake: false, handbrake: false };
const none: CarInput = { ...gas, throttle: 0 };
const box = (x0: number, z0: number, x1: number, z1: number): CollisionRing => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const pose = (over: Partial<CarState> = {}): CarState => ({
  ...{ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 },
  ...over,
});
type House = readonly [x0: number, z0: number, x1: number, z1: number];
const gridOf = (houses: readonly House[], trunks: readonly { x: number; z: number }[] = []) =>
  createCarCollisionGrid(
    houses.map((house) => box(...house)),
    trunks.map((trunk) => ({ ...trunk, radius: TRUNK_RADIUS })),
  );

/** Every corner of the turret and the gun of one model, thinned out where they lie close together. */
const TURRET_POINTS = ["turret", "gun", "turret-details"].map((name) => {
  const part = createTankModel().root.getObjectByName(name) as Mesh;
  const position = part.geometry.getAttribute("position");
  const points = new Map<string, Vector3>();
  for (let index = 0; index < position.count; index++) {
    const point = new Vector3().fromBufferAttribute(position, index);
    points.set(
      point
        .toArray()
        .map((value) => Math.round(value * 10))
        .join(),
      point,
    );
  }
  return [name, [...points.values()]] as const;
});

/** How deep (m) any corner of the drawn turret or gun stands in one of the houses. */
function depthIn(model: ReturnType<typeof createTankModel>, houses: readonly House[]) {
  model.root.updateMatrixWorld(true);
  const point = new Vector3();
  let depth = 0;
  for (const [name, points] of TURRET_POINTS) {
    const { matrixWorld } = model.root.getObjectByName(name) as Mesh;
    for (const corner of points) {
      const { x, z } = point.copy(corner).applyMatrix4(matrixWorld);
      for (const [x0, z0, x1, z1] of houses)
        depth = Math.max(depth, Math.min(x - x0, x1 - x, z - z0, z1 - z));
    }
  }
  return depth;
}

/** Where the muzzle is over the ground, seen from the middle of the tank. */
function gunOf(model: ReturnType<typeof createTankModel>) {
  const turret = model.root.getObjectByName("turret-group");
  const gun = model.root.getObjectByName("gun");
  return { angle: turret?.rotation.y ?? 0, back: 0 - (gun?.position.z ?? 0) };
}

/** Drives the tank for some steps and draws one frame per `steps` of them. */
function drive(
  grid: CarCollisionGrid,
  input: (tick: number) => CarInput,
  {
    start = pose(),
    ticks = 240,
    steps = 1,
    each = () => undefined,
    model = createTankModel(),
  }: {
    start?: CarState;
    ticks?: number;
    steps?: number;
    each?: (model: ReturnType<typeof createTankModel>, car: CarState) => void;
    model?: ReturnType<typeof createTankModel>;
  } = {},
) {
  let session = { ...newCarSession(start), car: start };
  model.place(start, () => 0, 0);
  model.aim?.(start, grid, 0);
  each(model, start);
  for (let tick = 1; tick <= ticks; tick++) {
    session = stepCarSession(session, input(tick), grid, { spawn: start, spec: tank }).session;
    if (tick % steps !== 0) continue;
    model.place(session.car, () => 0, steps * DT);
    model.aim?.(session.car, grid, steps * DT);
    each(model, session.car);
  }
  return { model, car: session.car };
}

describe("the gun of the tank at a house (REQ-058)", () => {
  const wall: House = [-20, 12, 20, 22];

  it.each([1, 4])("stays out of a wall that the tank runs into, %i steps per frame", (steps) => {
    let deepest = 0;
    const { model, car } = drive(gridOf([wall]), () => gas, {
      start: pose({ z: -8, speed: 15 }),
      ticks: 200,
      steps,
      each: (now) => (deepest = Math.max(deepest, depthIn(now, [wall]))),
    });
    expect(car.z).toBeCloseTo(12 - tank.length / 2, 3);
    expect(deepest).toBeLessThan(0.01);
    // The gun has turned aside at its full length.
    expect(Math.abs(gunOf(model).angle)).toBeGreaterThan(0.9);
    expect(gunOf(model).back).toBeLessThan(0.05);
  });

  it("turns smoothly, stays on its side and comes back when the tank has backed off", () => {
    const grid = gridOf([wall]);
    const angles: number[] = [];
    const each = (now: ReturnType<typeof createTankModel>) => void angles.push(gunOf(now).angle);
    const { model } = drive(grid, (tick) => (tick < 420 ? gas : { ...gas, throttle: -1 }), {
      ticks: 900,
      each,
    });
    const jumps = angles.slice(1).map((angle, index) => Math.abs(angle - (angles[index] ?? 0)));
    expect(Math.max(...jumps)).toBeLessThan(0.03);
    const [most, least] = [Math.max(...angles), Math.min(...angles)];
    expect(Math.min(most, -least)).toBeLessThan(0.02);
    expect(Math.max(most, -least)).toBeGreaterThan(0.9);
    expect(gunOf(model).angle).toBeCloseTo(0, 2);
  });

  it("is out of the house at once where the tank is put, also in a narrow yard", () => {
    const yards: House[][] = [
      [[-9, 4.2, 9, 12]],
      // Only the way back is open.
      [
        [-9, 4.2, 9, 12],
        [-9, -20, -2.1, 4.2],
        [2.1, -20, 9, 4.2],
      ],
      // Closed on all sides: the gun moves back into the turret.
      [
        [-9, 4.2, 9, 12],
        [-9, -4.2, -2.1, 4.2],
        [2.1, -4.2, 9, 4.2],
        [-9, -12, 9, -4.2],
      ],
    ];
    for (const houses of yards) {
      const model = createTankModel();
      model.place(pose(), () => 0, 0);
      model.aim?.(pose(), gridOf(houses), 0);
      expect(depthIn(model, houses)).toBeLessThan(0.01);
      // Neither the gun nor the turret waits for the first step.
      model.place(pose(), () => 0, DT);
      model.aim?.(pose(), gridOf(houses), DT);
      expect(depthIn(model, houses)).toBeLessThan(0.01);
    }
  });

  it("comes back to the bow at once where the hull carries it into a corner", () => {
    const front: House = [-9, 4.2, 9, 12];
    const { model } = drive(gridOf([front]), () => none, { ticks: 120 });
    const aside = Math.abs(gunOf(model).angle);
    expect(aside).toBeGreaterThan(0.9);
    // Walls on both sides now: the turned turret would stand in one of them.
    const corner: House[] = [front, [-9, -9, -1.9, 4.2], [1.9, -9, 9, 4.2]];
    model.aim?.(pose(), gridOf(corner), DT);
    expect(depthIn(model, corner)).toBeLessThan(0.01);
    expect(Math.abs(gunOf(model).angle)).toBeLessThan(aside / 2);
    expect(gunOf(model).back).toBeGreaterThan(2);
  });

  it("keeps gun and turret out of the houses on any drive between them", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let trip = 0; trip < 12; trip++) {
      const houses = Array.from({ length: 14 }, (): House => {
        const [x, z] = [(random() - 0.5) * 60, (random() - 0.5) * 60];
        return [x, z, x + 4 + random() * 8, z + 4 + random() * 8];
      }).filter(([x0, z0, x1, z1]) => x0 > 6 || x1 < -6 || z0 > 6 || z1 < -6);
      let steer = 0;
      let throttle = 1;
      let deepest = 0;
      drive(
        gridOf(houses),
        (tick) => {
          if (tick % 40 === 1) [steer, throttle] = [random() * 2 - 1, random() < 0.25 ? -1 : 1];
          return { ...gas, steer, throttle };
        },
        {
          start: pose({ heading: random() * 6 }),
          ticks: 600,
          steps: 1 + (trip % 4),
          each: (now) => (deepest = Math.max(deepest, depthIn(now, houses))),
        },
      );
      expect(deepest, `trip ${trip}`).toBeLessThan(0.02);
    }
  });
});

describe("the gun of the tank in the open", () => {
  it("points ahead, and turns aside for a tree in its way", () => {
    expect(gunOf(drive(gridOf([]), () => gas).model)).toEqual({ angle: 0, back: 0 });
    const trunk = { x: 0, z: tank.length / 2 + TRUNK_RADIUS + 0.1 };
    const { model } = drive(gridOf([], [trunk]), () => none, { start: pose({ z: -30, speed: 0 }) });
    expect(gunOf(model).angle).toBe(0);
    const { model: near } = drive(gridOf([], [trunk]), () => none);
    expect(Math.abs(gunOf(near).angle)).toBeGreaterThan(0.08);
    expect(Math.abs(gunOf(near).angle)).toBeLessThan(0.4);
  });
});

describe("a shot of the tank (REQ-097)", () => {
  type Tank = ReturnType<typeof createTankModel>;
  const open = gridOf([]);
  const ready = (
    over: Partial<CarState> = {},
    groundAt: (x: number, z: number) => number = () => 0,
  ) => {
    const model = createTankModel();
    model.place(pose(over), groundAt, 0);
    model.aim?.(pose(over), open, 0);
    return model;
  };
  /** The middle of the front end of the gun, from the points that are drawn. */
  const tipOf = (model: Tank) => {
    const gun = model.root.getObjectByName("gun") as Mesh;
    gun.geometry.computeBoundingBox();
    const { min, max } = gun.geometry.boundingBox as Box3;
    model.root.updateMatrixWorld(true);
    return new Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, max.z).applyMatrix4(
      gun.matrixWorld,
    );
  };
  const expectAtTip = (model: Tank) => {
    // Asked first: it may not count on a picture that was drawn since the tank moved.
    const { x, y, z } = model.muzzle?.() ?? { x: NaN, y: NaN, z: NaN };
    const tip = tipOf(model);
    expect([x, y, z]).toEqual(tip.toArray().map((value) => expect.closeTo(value, 6) as number));
  };

  it("leaves at the front end of the gun, in the direction of the hull", () => {
    const model = ready({ x: 100, z: -40, heading: 0.7 }, () => 12);
    const { x, y, z, heading } = model.muzzle?.() ?? { x: 0, y: 0, z: 0, heading: 0 };
    expect(x).toBeCloseTo(100 + Math.sin(0.7) * GUN_REACH, 3);
    expect(z).toBeCloseTo(-40 + Math.cos(0.7) * GUN_REACH, 3);
    expect(y).toBeCloseTo(12 + 2.12, 1);
    expect(heading).toBeCloseTo(0.7, 6);
    expectAtTip(model);
  });

  it("follows the turret that has turned aside before a house", () => {
    const { model, car } = drive(gridOf([[-20, 12, 20, 22]]), () => gas, { ticks: 300 });
    const { angle } = gunOf(model);
    expect(Math.abs(angle)).toBeGreaterThan(0.9);
    expect(model.muzzle?.().heading).toBeCloseTo(car.heading + angle, 6);
    expectAtTip(model);
  });

  it("rises with the hull on a slope", () => {
    const model = ready({}, (_, z) => 0.2 * z);
    expect(model.muzzle?.().y).toBeGreaterThan(2.12 + 0.2 * 6);
    expect(model.muzzle?.().heading).toBeCloseTo(0, 6);
    expectAtTip(model);
  });

  it("throws the gun back at once, and it slides out again within 0.15 s", () => {
    const model = ready();
    const before = model.muzzle?.().z ?? 0;
    model.kick?.();
    expect(gunOf(model).back).toBeCloseTo(0.35, 9);
    expect(before - (model.muzzle?.().z ?? 0)).toBeCloseTo(0.35, 6);
    expectAtTip(model);
    const backs = Array.from({ length: 9 }, () => {
      model.aim?.(pose(), open, DT);
      return gunOf(model).back;
    });
    expect(backs[3]).toBeGreaterThan(0.1);
    expect(backs[3]).toBeLessThan(0.25);
    expect(backs[8]).toBe(0);
  });

  it("never slides the muzzle behind the bow, also with many shots at once", () => {
    const model = ready();
    for (let shot = 0; shot < 20; shot++) model.kick?.();
    expect(gunOf(model).back).toBeCloseTo(GUN_REACH - tank.length / 2, 9);
  });

  it("keeps the gun out of the house while it slides out again", () => {
    // Closed on all sides: the gun has no room to come out.
    const yard: House[] = [
      [-9, 4.2, 9, 12],
      [-9, -4.2, -2.1, 4.2],
      [2.1, -4.2, 9, 4.2],
      [-9, -12, 9, -4.2],
    ];
    const model = ready();
    model.aim?.(pose(), gridOf(yard), DT);
    for (let step = 0; step < 30; step++) {
      const { back } = gunOf(model);
      if (step % 10 === 0) model.kick?.();
      expect(gunOf(model).back).toBeGreaterThanOrEqual(back);
      expect(depthIn(model, yard)).toBeLessThan(0.01);
      model.aim?.(pose(), gridOf(yard), DT);
      expect(depthIn(model, yard)).toBeLessThan(0.01);
    }
  });
});

it("sees houses as tall things, but no fence and no parked car", () => {
  const outline = [box(2, 2, 6, 6)];
  const seen = (kind?: "fence" | "parked") =>
    tallThings(createCarCollisionGrid(outline, [], undefined, kind), 0, 0, 10);
  expect(seen().houses.length).toBeGreaterThan(0);
  expect(seen("fence")).toEqual({ houses: [], trees: [] });
  expect(seen("parked")).toEqual({ houses: [], trees: [] });
});
