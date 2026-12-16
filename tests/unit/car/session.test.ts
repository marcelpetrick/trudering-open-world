// SPDX-License-Identifier: GPL-3.0-or-later
// Owner 2026-12-15: at 0 % the car explodes, the player is thrown out, and after some seconds a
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
const back: CarInput = { ...idle, throttle: -1 };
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

/** Drive into the trunk until a crash, then back up 6 m. */
function crashOnce(session: CarSession) {
  let current = session;
  const events: CarEvent[] = [];
  for (let tick = 0; tick < 60 * 10 && !events.some((e) => e.type === "crash"); tick++) {
    const step = stepCarSession(current, forward, grid, { spawn });
    current = step.session;
    events.push(...step.events);
  }
  for (let tick = 0; tick < 60 * 10 && current.car.z > 6 && current.wreck === undefined; tick++) {
    const step = stepCarSession(current, back, grid, { spawn });
    current = step.session;
    events.push(...step.events);
  }
  return { session: drive(current, { ...idle, brake: true }, 60).session, events };
}

describe("car session", () => {
  test("a new car stands at the spawn with full health", () => {
    expect(newCarSession(spawn)).toEqual({
      car: { ...spawn, speed: 0, steerAngle: 0 },
      damage: { health: 100, contacts: new Map() },
      wreck: undefined,
    });
  });

  test("ten tree crashes take 10 % each; the tenth explodes the car once", () => {
    let session = newCarSession(spawn);
    const healths: number[] = [];
    const explosions: CarEvent[] = [];
    for (let crash = 0; crash < 10; crash++) {
      const result = crashOnce(session);
      session = result.session;
      for (const event of result.events) {
        if (event.type === "crash") healths.push(event.crash.health);
        if (event.type === "explode") explosions.push(event);
      }
    }
    expect(healths).toEqual([90, 80, 70, 60, 50, 40, 30, 20, 10, 0]);
    expect(explosions).toHaveLength(1);
    expect(session.wreck).toBeGreaterThan(0);
    expect(session.car.speed).toBe(0);
    const [explode] = explosions;
    expect(explode).toEqual({
      type: "explode",
      x: expect.closeTo(0, 9),
      z: expect.closeTo(12 - 0.25 - 2.05, 4),
      heading: 0,
    });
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
  });

  test("a crash reported by another car costs 5 % and can explode the car", () => {
    const hit = { kind: "car", point: [1, 2], normal: [0, -1], impactSpeed: 6 } as const;
    const first = reportCarCrash(newCarSession(spawn), hit);
    expect(first.session.damage.health).toBe(95);
    expect(first.events).toEqual([{ type: "crash", crash: { ...hit, cost: 5, health: 95 } }]);

    const last = reportCarCrash(
      { ...newCarSession(spawn), damage: { health: 5, contacts: new Map() } },
      hit,
    );
    expect(last.session.wreck).toBe(0);
    expect(last.events.map((event) => event.type)).toEqual(["crash", "explode"]);
    // A wreck takes no more damage.
    expect(reportCarCrash(last.session, hit)).toEqual({ session: last.session, events: [] });
    // A slow touch costs nothing and sends no event.
    expect(reportCarCrash(newCarSession(spawn), { ...hit, impactSpeed: 1 }).events).toEqual([]);
  });

  test("separate traffic crashes are charged even during static contact debounce", () => {
    const before = { ...newCarSession(spawn), car: { ...spawn, z: 9.69, speed: 6, steerAngle: 0 } };
    const tree = stepCarSession(before, forward, grid, { spawn });
    expect(tree.session.damage.health).toBe(90);
    const impact = { kind: "car", point: [1, 2], normal: [0, -1], impactSpeed: 6 } as const;
    const traffic = reportCarCrash(tree.session, impact);
    expect(traffic.events).toEqual([{ type: "crash", crash: { ...impact, cost: 5, health: 85 } }]);
    expect(reportCarCrash(traffic.session, impact).session.damage.health).toBe(80);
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
});
