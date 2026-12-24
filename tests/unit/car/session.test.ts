// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-020, owner 2026-12-15: at 0 % the car explodes, the player is thrown out, and after some seconds a
// new car stands at the spawn point with 100 %.
import { describe, expect, test } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { CAR_STEP_SECONDS, type CarInput } from "../../../src/car/physics";
import type { RoadSurface } from "../../../src/roads/height";
import {
  WRECK_SECONDS,
  ejectSpot,
  newCarSession,
  reportCarCrash,
  stepCarSession,
  type CarEvent,
  type CarSession,
} from "../../../src/car/session";

const spawn = { x: 0, z: 0, heading: 0 };
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const forward: CarInput = { ...idle, throttle: 1 };
/** A trunk 12 m ahead of the spawn. */
const grid = createCarCollisionGrid([], [{ x: 0, z: 12, radius: 0.25 }]);

function drive(session: CarSession, input: CarInput, ticks: number, canRespawn = true) {
  let current = session;
  const events: CarEvent[] = [];
  for (let tick = 0; tick < ticks; tick++) {
    const step = stepCarSession(current, input, grid, { spawn, canRespawn });
    current = step.session;
    events.push(...step.events);
  }
  return { session: current, events };
}

describe("car session", () => {
  test("a new car stands at the spawn with full health", () => {
    expect(newCarSession(spawn)).toEqual({
      car: { ...spawn, speed: 0, steerAngle: 0 },
      damage: { health: 100, contacts: new Map() },
      wreck: undefined,
    });
  });

  test("seven 50 km/h tree crashes explode the car just once", () => {
    let session = newCarSession(spawn);
    const healths: number[] = [];
    const explosions: CarEvent[] = [];
    for (let crash = 0; crash < 7; crash++) {
      const rearmed = drive(
        { ...session, car: { ...session.car, z: 0, speed: 0 } },
        idle,
        60,
      ).session;
      const result = stepCarSession(
        { ...rearmed, car: { ...rearmed.car, z: 9.69, speed: 50 / 3.6 } },
        idle,
        grid,
        { spawn },
      );
      session = result.session;
      for (const event of result.events) {
        if (event.type === "crash") healths.push(event.crash.health);
        if (event.type === "explode") explosions.push(event);
      }
    }
    expect(healths).toEqual([85, 70, 55, 40, 25, 10, 0]);
    expect(explosions).toEqual([
      {
        type: "explode",
        x: 0,
        z: expect.closeTo(12 - 0.25 - 2.05, 4) as number,
        heading: 0,
      },
    ]);
    expect(session.wreck).toBe(0);
    expect(session.car.speed).toBe(0);
  });

  test("the wreck ignores the pedals and respawns after WRECK_SECONDS when the spot is free", () => {
    const wrecked: CarSession = {
      ...newCarSession(spawn),
      car: { x: 3, z: 9, heading: 1, speed: 0, steerAngle: 0.2 },
      damage: { health: 0, contacts: new Map() },
      wreck: 0,
    };
    const waiting = drive(wrecked, forward, Math.round(WRECK_SECONDS / CAR_STEP_SECONDS) - 1);
    expect(waiting.events).toEqual([]);
    expect(waiting.session.car).toEqual(wrecked.car);
    expect(WRECK_SECONDS).toBe(8);

    const blocked = drive(waiting.session, idle, 120, false);
    expect(blocked.events).toEqual([]);
    expect(blocked.session.wreck).toBeGreaterThanOrEqual(WRECK_SECONDS);

    const respawned = drive(blocked.session, idle, 1);
    expect(respawned.session).toEqual(newCarSession(spawn));
    expect(respawned.events).toEqual([{ type: "respawn", car: newCarSession(spawn).car }]);
    expect(drive(waiting.session, idle, 1).events).toEqual(respawned.events);
    expect(stepCarSession(blocked.session, idle, grid, { spawn })).toEqual(respawned);
  });

  test("a 21.6 km/h crash reported by another car costs 4 % and can explode the car", () => {
    const hit = { kind: "car", point: [1, 2], normal: [0, -1], impactSpeed: 6 } as const;
    const first = reportCarCrash(newCarSession(spawn), hit);
    expect(first.session.damage.health).toBe(96);
    expect(first.events).toEqual([{ type: "crash", crash: { ...hit, cost: 4, health: 96 } }]);

    const last = reportCarCrash(
      { ...newCarSession(spawn), damage: { health: 4, contacts: new Map() } },
      hit,
    );
    expect(last.session.wreck).toBe(0);
    expect(last.events.map((event) => event.type)).toEqual(["crash", "explode"]);
    // A wreck takes no more damage.
    expect(reportCarCrash(last.session, hit)).toEqual({ session: last.session, events: [] });
    // A slow touch costs nothing and sends no event.
    expect(reportCarCrash(newCarSession(spawn), { ...hit, impactSpeed: 1 }).events).toEqual([]);
  });

  test("traffic shares the clear interval after hitting a tree", () => {
    const before = { ...newCarSession(spawn), car: { ...spawn, z: 9.69, speed: 6, steerAngle: 0 } };
    const tree = stepCarSession(before, forward, grid, { spawn });
    expect(tree.session.damage.health).toBe(96);
    const impact = { kind: "car", point: [1, 2], normal: [0, -1], impactSpeed: 6 } as const;
    const traffic = reportCarCrash(tree.session, impact);
    expect(traffic.events).toEqual([]);
    const reset = { ...traffic.session, car: { ...traffic.session.car, z: 0, speed: 0 } };
    expect(reportCarCrash(drive(reset, idle, 60).session, impact).session.damage.health).toBe(92);
  });
});

describe("eject spot", () => {
  const car = { x: 10, z: 20, heading: Math.PI / 2 };

  test("throws the player 3 m out to the left of a car (its local +x) when that is free", () => {
    const spot = ejectSpot(car, () => true);
    expect(spot?.x).toBeCloseTo(10, 12);
    expect(spot?.z).toBeCloseTo(17, 12);
  });

  test("tries other sides and farther out, and never returns a blocked point", () => {
    const tried: [number, number][] = [];
    const spot = ejectSpot(car, (x, z) => {
      tried.push([x, z]);
      return tried.length === 10;
    });
    expect(tried).toHaveLength(10);
    // The ninth try is the second ring: 4.5 m to the left.
    expect(tried[8]?.[0]).toBeCloseTo(10, 12);
    expect(tried[8]?.[1]).toBeCloseTo(15.5, 12);
    expect(spot).toEqual({ x: tried[9]?.[0], z: tried[9]?.[1] });
    expect(ejectSpot(car, () => false)).toBeUndefined();
  });
});

describe("ground under the car (REQ-027)", () => {
  const open = createCarCollisionGrid([], []);
  /** Ticks of full throttle from the spawn until 50 km/h, and the points the ground was read at. */
  function ticksTo50(surfaceAt?: (x: number, z: number) => RoadSurface) {
    let session = newCarSession(spawn);
    const asked: { x: number; z: number }[] = [];
    const probe = surfaceAt && ((x: number, z: number) => (asked.push({ x, z }), surfaceAt(x, z)));
    let ticks = 0;
    while (session.car.speed < 50 / 3.6 && ticks < 60 * 20) {
      const before = session.car;
      session = stepCarSession(session, forward, open, { spawn, surfaceAt: probe }).session;
      ticks++;
      if (probe) expect(asked.at(-1)).toEqual({ x: before.x, z: before.z });
    }
    return { ticks, asked: asked.length };
  }

  test("without road data the car keeps the full drive force", () => {
    expect(ticksTo50()).toEqual({ ticks: 210, asked: 0 });
  });

  test("on the carriageway the car reaches 50 km/h in 210 ticks, off it in 436", () => {
    expect(ticksTo50(() => "carriageway")).toEqual({ ticks: 210, asked: 210 });
    expect(ticksTo50(() => "sidewalk")).toEqual({ ticks: 436, asked: 436 });
    expect(ticksTo50(() => "other")).toEqual({ ticks: 436, asked: 436 });
  });

  test("the ground is read under the car centre before each tick", () => {
    // Asphalt for the first 5 m, then grass: slower than all asphalt, faster than all grass.
    const { ticks } = ticksTo50((_x, z) => (z < 5 ? "carriageway" : "other"));
    expect(ticks).toBeGreaterThan(210);
    expect(ticks).toBeLessThan(436);
  });

  test("a raised kerb scrapes the rear door without charging health", () => {
    const moving = { ...newCarSession(spawn), car: { ...spawn, speed: 6, steerAngle: 0 } };
    const step = stepCarSession(moving, idle, open, {
      spawn,
      road: {
        surfaceAt: (x) => (x < 0.8 ? "carriageway" : "sidewalk"),
        groundAt: (x) => (x < 0.8 ? 0 : 0.12),
      },
    });
    expect(step.events).toEqual([]);
    expect(step.session.damage.health).toBe(100);
    expect(step.session.damage.wear?.scratches).toEqual([
      {
        panel: "rearLeft",
        at: expect.closeTo(-1.3, 12) as number,
        length: expect.closeTo(step.session.car.z, 12) as number,
      },
    ]);
  });
});

test("a car already sliding starts a drift timer on its first tick", () => {
  const open = createCarCollisionGrid([]);
  const session = newCarSession(spawn);
  const car = {
    ...session.car,
    speed: 25,
    tyres: {
      yawRate: 0,
      lateralAccel: 0,
      slipAngle: 0.6,
      frontSlip: 0,
      rearSlip: 0,
      roadSteer: 0,
      rearLocked: false,
    },
  };
  const first = stepCarSession({ ...session, car }, idle, open, { spawn }).session;
  expect(first.drift).toEqual({
    angle: expect.closeTo(0.6, 1) as number,
    seconds: CAR_STEP_SECONDS,
  });
  const next = stepCarSession(first, idle, open, { spawn }).session;
  expect(next.drift?.seconds).toBe(2 * CAR_STEP_SECONDS);
});

test("REQ-036 sustained rear slip from the tyre model bends the outer wheel", () => {
  const open = createCarCollisionGrid([]);
  let session = newCarSession(spawn);
  session = { ...session, car: { ...session.car, speed: 120 / 3.6 } };
  // The player holds a long drift: Space whenever the tail comes back, and the gas between.
  let hard = 0;
  for (let tick = 0; tick < 180 && !session.damage.wear?.wheels.rearRight; tick++) {
    const handbrake = Math.abs(session.car.tyres?.slipAngle ?? 0) < 0.6;
    const slide = { throttle: 1, steer: 1, brake: false, handbrake };
    session = stepCarSession(session, slide, open, { spawn }).session;
    if ((session.drift?.seconds ?? 0) > 0) hard++;
  }
  // A-34: over 25° at more than 60 km/h for over 1.5 s.
  expect(hard).toBe(91);
  expect(session.car.speed * 3.6).toBeGreaterThan(60);
  expect(session.drift?.angle).toBeGreaterThan((25 * Math.PI) / 180);
  expect(session.damage.wear?.wheels.rearRight).toBe(1);
  expect(session.damage.wear?.wheels.rearLeft).toBeUndefined();
});
