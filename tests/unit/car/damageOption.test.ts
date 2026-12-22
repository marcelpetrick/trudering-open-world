// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-052, A-49: with car damage off no path harms the player's car, but every crash still
// happens: the car stops at the obstacle and the crash event (sound, posts) is sent once.
import { describe, expect, test } from "vitest";
import {
  createCarCollisionGrid,
  type CarCollisionGrid,
  type CollisionRing,
  type CrashContact,
} from "../../../src/car/collision";
import { FULL_HEALTH, type DamageState } from "../../../src/car/damage";
import { CAR_STEP_SECONDS, type CarInput, type CarState } from "../../../src/car/physics";
import type { RoadProbe } from "../../../src/car/roadDamage";
import {
  newCarSession,
  reportCarCrash,
  stepCarSession,
  WRECK_SECONDS,
  type CarEvent,
  type CarSession,
} from "../../../src/car/session";

const spawn = { x: 0, z: 0, heading: 0 };
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const empty = createCarCollisionGrid([], []);
const wall: CollisionRing = [
  [-20, 12],
  [20, 12],
  [20, 13],
  [-20, 13],
];
/** A long wall beside the left flank (+x) of a car that drives north to south. */
const flank: CollisionRing = [
  [0.95, -50],
  [2, -50],
  [2, 50],
  [0.95, 50],
];

/** The tyres of a car that slides at 0.6 rad (34 degrees) to its way. */
const sliding: NonNullable<CarState["tyres"]> = {
  yawRate: 0,
  lateralAccel: 0,
  slipAngle: 0.6,
  frontSlip: 0,
  rearSlip: 0,
  rearLocked: false,
  roadSteer: 0,
};

interface Path {
  readonly name: string;
  readonly car: Partial<CarState>;
  readonly input?: CarInput;
  readonly grid?: CarCollisionGrid;
  readonly road?: RoadProbe;
  readonly drift?: NonNullable<CarSession["drift"]>;
  readonly ticks: number;
  /** Crash events with damage on; the same number is sent with damage off. */
  readonly crashes: number;
}

/** A 10 cm kerb across the way at z = 1.5. */
const kerb: RoadProbe = {
  surfaceAt: (_x, z) => (z < 1.5 ? "carriageway" : "sidewalk"),
  groundAt: (_x, z) => (z < 1.5 ? 0 : 0.1),
};

const paths: readonly Path[] = [
  {
    name: "a tree",
    car: { z: 9.5, speed: 50 / 3.6 },
    grid: createCarCollisionGrid([], [{ x: 0, z: 12, radius: 0.25 }]),
    ticks: 40,
    crashes: 1,
  },
  {
    name: "a deadly 190 km/h wall",
    car: { z: 9, speed: 190 / 3.6 },
    grid: createCarCollisionGrid([wall], []),
    ticks: 40,
    crashes: 1,
  },
  {
    name: "a fence",
    car: { z: 9.5, speed: 50 / 3.6 },
    grid: createCarCollisionGrid([wall], [], undefined, "fence"),
    ticks: 40,
    crashes: 1,
  },
  {
    name: "a post",
    car: { z: 9.5, speed: 50 / 3.6 },
    grid: createCarCollisionGrid([], [{ x: 0, z: 12, radius: 0.05 }], undefined, "post"),
    ticks: 40,
    crashes: 1,
  },
  {
    name: "a slow bump that only scratches",
    car: { z: 9.6, speed: 6 / 3.6 },
    input: { ...idle, throttle: 0.2 },
    grid: createCarCollisionGrid([wall], []),
    ticks: 30,
    crashes: 0,
  },
  {
    name: "a scrape along a house wall",
    car: { heading: 0.03, speed: 40 / 3.6 },
    grid: createCarCollisionGrid([flank], []),
    ticks: 60,
    crashes: 0,
  },
  { name: "a kerb", car: { speed: 60 / 3.6 }, road: kerb, ticks: 20, crashes: 0 },
];

function run(path: Path, damage: boolean | undefined, before: DamageState = FULL_HEALTH) {
  const { car, input = idle, grid = empty, road, drift } = path;
  let session: CarSession = {
    ...newCarSession(spawn),
    car: { ...spawn, speed: 0, steerAngle: 0, ...car },
    damage: before,
    ...(drift && { drift }),
  };
  const events: CarEvent[] = [];
  for (let tick = 0; tick < path.ticks; tick++) {
    const step = stepCarSession(session, input, grid, {
      spawn,
      road,
      ...(damage !== undefined && { damage }),
    });
    session = step.session;
    events.push(...step.events);
  }
  return { session, events };
}

const crashesOf = (events: readonly CarEvent[]) =>
  events.flatMap((event) => (event.type === "crash" ? [event.crash] : []));

/** A dented, scratched car with a bent wheel. */
const worn: DamageState = {
  health: 40,
  contacts: new Map(),
  wear: {
    panels: { bonnet: { dent: 0.2, hinge: 0.68 } },
    glass: { windshield: 0.6 },
    wheels: { rearLeft: 1 },
    scratches: [{ panel: "frontLeft", at: 0, length: 0.4 }],
  },
};

describe("car damage off (REQ-052)", () => {
  test.each(paths)("$name harms the car with damage on, not with damage off", (path) => {
    const on = run(path, true);
    expect(on.session.damage).not.toMatchObject({ health: 100, wear: undefined });
    expect(on.session.damage.wear).toBeDefined();
    expect(crashesOf(on.events)).toHaveLength(path.crashes);
    // Damage is on unless the option says otherwise.
    expect(run(path, undefined)).toEqual(on);

    const off = run(path, false);
    expect(off.session.damage.health).toBe(100);
    expect(off.session.damage.wear).toBeUndefined();
    expect(off.session.wreck).toBeUndefined();
    // The crash still happens, once, at the same speed, and costs nothing.
    const [hit] = crashesOf(on.events);
    expect(crashesOf(off.events)).toEqual(hit ? [{ ...hit, cost: 0, health: 100 }] : []);
    expect(off.events).toHaveLength(path.crashes);
  });

  test.each(paths)("$name leaves the damage from before as it is", (path) => {
    const off = run(path, false, worn);
    expect(off.session.damage.health).toBe(40);
    expect(off.session.damage.wear).toBe(worn.wear);
    for (const crash of crashesOf(off.events)) expect(crash).toMatchObject({ cost: 0, health: 40 });
  });

  test("a long hard drift bends the outer rear wheel only with damage on", () => {
    const drifting: Path = {
      name: "drift",
      car: { speed: 90 / 3.6, tyres: sliding },
      drift: { angle: 0.6, seconds: 1.5 },
      ticks: 1,
      crashes: 0,
    };
    expect(run(drifting, true).session.damage.wear?.wheels).toEqual({ rearRight: 1 });
    expect(run(drifting, false).session.damage).toEqual(FULL_HEALTH);
  });

  test("a traffic hit costs nothing, reports the crash and starts the shared cooldown", () => {
    const hit: CrashContact = { kind: "car", point: [0, 2.05], normal: [0, -1], impactSpeed: 50 };
    const on = reportCarCrash(newCarSession(spawn), hit);
    expect(on.events.map(({ type }) => type)).toEqual(["crash", "explode"]);
    expect(reportCarCrash(newCarSession(spawn), hit, true)).toEqual(on);

    const off = reportCarCrash(newCarSession(spawn), hit, false);
    expect(off.events).toEqual([{ type: "crash", crash: { ...hit, cost: 0, health: 100 } }]);
    expect(off.session).toEqual({
      ...newCarSession(spawn),
      damage: { health: 100, contacts: new Map([["car", 0]]) },
    });
    // The next hit within a second is the same crash.
    expect(reportCarCrash(off.session, hit, false).events).toEqual([]);
  });

  test("damage counts again once it is switched back on", () => {
    const tree = paths[0] as Path;
    const off = run(tree, false).session;
    const clear = run({ ...tree, car: off.car, grid: empty, ticks: 60 }, false, off.damage).session;
    expect(clear.damage.contacts.size).toBe(0);
    expect(run(tree, true, clear.damage).session.damage.health).toBe(
      run(tree, true).session.damage.health,
    );
  });

  test("a wreck burns out and respawns also with damage off", () => {
    let session: CarSession = {
      ...newCarSession(spawn),
      damage: { ...worn, health: 0 },
      wreck: 0,
    };
    let ticks = 0;
    while (session.wreck !== undefined && ticks < 1000) {
      session = stepCarSession(session, idle, empty, { spawn, damage: false }).session;
      ticks += 1;
    }
    expect(ticks).toBe(Math.round(WRECK_SECONDS / CAR_STEP_SECONDS));
    expect(session).toEqual(newCarSession(spawn));
  });
});
