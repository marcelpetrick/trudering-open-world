// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-076: a tree keeps the damage of every hit, falls when it is whole, and shows where it was hit.
import { describe, expect, it } from "vitest";
import { PUSH_SECONDS, withPush } from "../../../src/car/crush";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { buggy, redHatchback, tank } from "../../../src/car/spec";
import { wreckGrid } from "../../../src/npc/wreckGrid";
import { createBreakables, type Hitter } from "../../../src/street/breakables";
import { breakLimit } from "../../../src/street/breakRules";
import { emptyStreetLife } from "../../../src/street/furniture";
import { mayTouch, pushedOut } from "../../../src/street/trunk";

const STEP = 1 / 60;
const DEGREE = Math.PI / 180;
type Vehicle = typeof redHatchback;

/** A big tree at (0, 0) and a small one at (50, 0). */
function world() {
  const trees = [
    { x: 0, z: 0, height: 15 },
    { x: 50, z: 0, height: 6 },
  ];
  const field = createBreakables({
    grid: createCarCollisionGrid(
      [],
      trees.map(({ x, z }) => ({ x, z, radius: 0.25 })),
    ),
    street: emptyStreetLife(),
    trees,
    groundAt: () => 0,
  });
  const wait = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) field.step(STEP);
  };
  /** Drives square at the tree at x from the direction of `heading`; undefined when it holds. */
  const hit = (kmh: number, { x = 0, heading = 0, vehicle = redHatchback } = {}) => {
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const speed = kmh / 3.6;
    const from = { x: x - 6 * sin, z: -6 * cos, heading, speed, steerAngle: 0 };
    const move = collideCar(field.grid, from, { ...from, x: x + 6 * sin, z: 6 * cos });
    if (!move.contact) throw new Error("No tree stands there");
    const car: Hitter = { ...move.car, speed, ...vehicle };
    return field.strike(move.obstacle, move.contact, car);
  };
  /** The same after a pause, so that it counts as a hit of its own. */
  const ram = (...how: Parameters<typeof hit>) => {
    wait(1.1);
    return hit(...how);
  };
  const damage = (tree = 0) => field.hurtTrees.find((one) => one.tree === tree)?.damage ?? 0;
  return { field, wait, hit, ram, damage };
}

describe("REQ-076 the damage of the hits", () => {
  it("adds up, and the tree falls the usual way at 100 %", () => {
    const { field, ram, damage } = world();
    expect(ram(25)).toBeUndefined();
    expect(damage()).toBeCloseTo(0.25, 9);
    expect(ram(35)).toBeUndefined();
    expect(damage()).toBeCloseTo(0.74, 9);
    expect(field.breaks).toEqual([]);
    const done = ram(26);
    expect(done).toMatchObject({ kind: "bigTree", fallen: { tree: 0 } });
    expect(done?.keep).toBeCloseTo(0.35, 9);
    expect(damage()).toBe(1);
    expect(field.breaks).toEqual([done]);
    expect(damage(1)).toBe(0);
  });

  it("is whole after four hits of 25 %, not after three", () => {
    const { ram } = world();
    expect([1, 2, 3, 4].map(() => ram(25) !== undefined)).toEqual([false, false, false, true]);
  });

  it("fells the tree at once at the limit, and just below it leaves it standing", () => {
    expect(world().ram(50)).toBeDefined();
    const { ram, damage } = world();
    expect(ram(49.9)).toBeUndefined();
    expect(damage()).toBeCloseTo(0.996, 3);
  });

  it("leaves no trace of a slow touch", () => {
    const { field, ram } = world();
    for (let i = 0; i < 40; i++) expect(ram(9.9)).toBeUndefined();
    expect(field.hurtTrees).toEqual([]);
    expect(field.takeWounds()).toEqual([]);
    ram(10);
    expect(field.hurtTrees).toHaveLength(1);
  });

  it("counts the mass: the same speed harms less with the buggy and fells with the tank", () => {
    const { field, ram, damage } = world();
    ram(30, { vehicle: buggy });
    expect(damage()).toBeCloseTo((0.36 * buggy.mass) / redHatchback.mass, 9);
    expect(ram(30, { x: 50, vehicle: tank })).toBeDefined();
    expect(field.hurtTrees.map(({ tree }) => tree)).toEqual([0, 1]);
  });

  it("starts whole in a new world, as after a reload", () => {
    const { ram, damage } = world();
    ram(45);
    expect(damage()).toBeGreaterThan(0.8);
    expect(world().damage()).toBe(0);
  });

  it("judges a tree behind something else by the speed before that", () => {
    const { field } = world();
    const from = { x: 0, z: -6, heading: 0, speed: 9.5 / 3.6, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: 6 });
    if (!contact) throw new Error("No tree stands there");
    field.strike(obstacle, contact, { ...car, speed: from.speed, ...redHatchback }, 0.95);
    expect(field.hurtTrees[0]?.damage).toBeCloseTo(0.04, 9);
  });
});

describe("REQ-076 one hit while the vehicle stays at the trunk", () => {
  it("counts a contact that goes on once, however long it lasts", () => {
    const { wait, hit, damage } = world();
    hit(30);
    for (let i = 0; i < 300; i++) {
      wait(STEP);
      hit(30);
    }
    expect(damage()).toBeCloseTo(0.36, 9);
  });

  it("counts the hardest moment of a contact, not the sum", () => {
    const { wait, hit, damage } = world();
    hit(5);
    wait(0.5);
    hit(20);
    wait(0.9);
    hit(40);
    expect(damage()).toBeCloseTo(0.64, 9);
  });

  it("counts a new hit when nothing has touched the tree for a second", () => {
    const { wait, hit, damage } = world();
    hit(30);
    wait(0.9);
    hit(30);
    expect(damage()).toBeCloseTo(0.36, 9);
    wait(1.1);
    hit(30);
    expect(damage()).toBeCloseTo(0.72, 9);
  });

  it("a player who holds the throttle at a trunk pushes too slowly to add damage", () => {
    const { field, damage } = world();
    const input = { throttle: 1, steer: 0, brake: false, handbrake: false };
    let session = newCarSession({ x: 0, z: -3.2, heading: 0 });
    session = { ...session, car: { ...session.car, speed: 30 / 3.6 } };
    let first = 0;
    for (let tick = 0; tick < 15 * 60; tick++) {
      ({ session } = stepCarSession(session, input, field.grid, {
        spawn: session.car,
        breaks: (obstacle, contact, car, earlier, { mass, width }) =>
          field.strike(obstacle, contact, { ...car, mass, width }, earlier),
      }));
      field.step(STEP);
      if (tick === 60) first = damage();
    }
    expect(first).toBeGreaterThan(0.3);
    expect(damage()).toBe(first);
    expect(field.breaks).toEqual([]);
  });

  it("the tank still tips a tree over after its push, not before", () => {
    const { field } = world();
    const from = { x: 0, z: -6, heading: 0, speed: 0.2, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: 6 });
    if (!contact) throw new Error("No tree stands there");
    const strike = (seconds: number) =>
      withPush(
        (thing, at, moving, earlier, vehicle) =>
          field.strike(thing, at, { ...moving, ...vehicle }, earlier),
        { obstacle, seconds },
        tank,
      )?.(obstacle, contact, car, 1, tank);
    expect(strike(PUSH_SECONDS - 0.1)).toBeUndefined();
    expect(field.hurtTrees).toEqual([]);
    expect(strike(PUSH_SECONDS)).toMatchObject({ kind: "bigTree" });
  });

  it("a thrown car that is pressed against a trunk again and again does one hit (REQ-068)", () => {
    const { field, wait, damage } = world();
    const wall = wreckGrid(
      () => field.grid,
      (obstacle, contact, car, earlier, vehicle) =>
        field.strike(obstacle, contact, { ...car, ...vehicle }, earlier),
    );
    const from = { x: 0, z: -4, heading: 0 };
    const stop = wall(from, { ...from, z: 0 });
    // As in flight.ts: the squeezed car hits at 26 km/h after each 0.5 s.
    for (let i = 0; i < 20; i++) {
      stop?.strike?.({ vx: 0, vz: 26 / 3.6, mass: 1250 } as never, 26 / 3.6);
      wait(0.5);
    }
    expect(damage()).toBeCloseTo((26 / 50) ** 2, 9);
  });
});

describe("REQ-076 two vehicles at one trunk", () => {
  const wreck = { ...redHatchback, mass: 1500 };

  it("each do a hit of their own, also at the same time", () => {
    const { wait, hit, damage } = world();
    hit(25, { vehicle: wreck });
    wait(0.2);
    hit(25);
    expect(damage()).toBeCloseTo(0.25 * (1500 / 1250) + 0.25, 9);
  });

  it("a wreck that rests at the trunk does not take the hits of the player away", () => {
    const { wait, hit, damage } = world();
    hit(40, { vehicle: wreck });
    const before = damage();
    for (let i = 0; i < 180; i++) {
      wait(STEP);
      hit(1, { vehicle: wreck });
    }
    hit(20);
    expect(damage()).toBeCloseTo(before + 0.16, 9);
  });
});

describe("REQ-076 chips and sound of a push that gets stronger", () => {
  it("come with the hit and then only with each further 15 % of damage", () => {
    const { field, wait, hit } = world();
    const bursts: number[] = [];
    for (let kmh = 20; kmh < 45; kmh += 0.25) {
      hit(kmh);
      wait(STEP);
      bursts.push(...field.takeWounds().map(({ burst }) => burst));
    }
    // From 16 % to 80 %: the first hit and four more.
    expect(bursts.length).toBeGreaterThan(90);
    const shown = bursts.filter((burst) => burst > 0);
    expect(shown).toHaveLength(5);
    expect(shown[0]).toBeCloseTo(0.16, 9);
    for (const more of shown.slice(1)) expect(more).toBeCloseTo(0.16, 1);
  });

  it("come again with the next hit", () => {
    const { field, ram } = world();
    ram(12);
    ram(12);
    expect(field.takeWounds().map(({ burst }) => burst)).toEqual([
      expect.closeTo(0.0576, 9),
      expect.closeTo(0.0576, 9),
    ]);
  });
});

describe("REQ-076 the place of the wound", () => {
  it("is as high as a thrown car flies, and at its bumper when it slides", () => {
    const heightOf = (lift: number) => {
      const { field } = world();
      const wall = wreckGrid(
        () => field.grid,
        (obstacle, contact, car, earlier, vehicle) =>
          field.strike(obstacle, contact, { ...car, ...vehicle }, earlier),
        () => 7,
      );
      const from = { x: 0, z: -4, heading: 0 };
      const stop = wall(from, { ...from, z: 0 });
      const body = {
        x: 0,
        y: 7 + 0.7 + lift,
        z: -2,
        vx: 0,
        vy: 0,
        vz: 7,
        halfHeight: 0.7,
        time: 1,
      };
      stop?.strike?.({ ...body, mass: 1500 } as never, 7);
      return field.hurtTrees[0]?.wounds[0]?.height ?? NaN;
    };
    expect(heightOf(0)).toBeCloseTo(0.5, 1);
    expect(heightOf(1.5) - heightOf(0)).toBeCloseTo(1.5, 9);
    // A dented car that has sunk in a little is not below the ground.
    expect(heightOf(-0.1)).toBe(heightOf(0));
  });

  it("is the side that was hit, at the height of the bumper", () => {
    const { field, ram } = world();
    ram(30, { heading: Math.PI / 2 });
    const [one] = field.takeWounds();
    expect(one?.tree.wounds).toHaveLength(1);
    const [wound] = one?.tree.wounds ?? [];
    expect(wound?.side[0]).toBeCloseTo(-1, 6);
    expect(wound?.side[1]).toBeCloseTo(0, 6);
    expect(wound?.height).toBeCloseTo(0.5, 2);
    expect(wound?.damage).toBeCloseTo(0.36, 9);
    expect(one).toMatchObject({ kind: "bigTree", added: wound?.damage });
    expect(one?.travel[0]).toBeCloseTo(1, 12);
    // It is handed over once.
    expect(field.takeWounds()).toEqual([]);
  });

  it("is higher for the tank and for a car in the air", () => {
    const { field, ram } = world();
    ram(5, { vehicle: tank });
    expect(field.hurtTrees[0]?.wounds[0]?.height).toBeCloseTo(1.02, 1);
    const from = { x: 50, z: -6, heading: 0, speed: 5, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: 6 });
    if (!contact) throw new Error("No tree stands there");
    const flight = { above: 1.2 } as NonNullable<Hitter["flight"]>;
    field.strike(obstacle, contact, { ...car, speed: 5, ...redHatchback, flight });
    expect(field.hurtTrees[1]?.wounds[0]?.height).toBeCloseTo(1.7, 2);
  });

  it("grows when the same side is hit again; another side gets a wound of its own", () => {
    const { field, ram } = world();
    ram(20);
    ram(20, { heading: 20 * DEGREE });
    const wounds = () => field.hurtTrees[0]?.wounds ?? [];
    expect(wounds()).toHaveLength(1);
    expect(wounds()[0]?.damage).toBeCloseTo(0.32, 9);
    // It lies between the two hits, and its direction keeps the length 1.
    const [x = 0, z = 0] = wounds()[0]?.side ?? [];
    expect(Math.atan2(-x, -z)).toBeCloseTo(10 * DEGREE, 6);
    expect(Math.hypot(x, z)).toBeCloseTo(1, 12);
    ram(20, { heading: Math.PI });
    expect(wounds()).toHaveLength(2);
    // The same side much higher up is another place, too.
    ram(4, { vehicle: { ...tank, width: 5 } });
    expect(wounds()).toHaveLength(3);
  });

  it("is also there when one hit fells the tree", () => {
    const { field, ram } = world();
    ram(80);
    expect(field.takeWounds()).toMatchObject([{ added: 1, tree: { damage: 1 } }]);
  });
});

describe("REQ-076 the lean of a tree that is badly hurt", () => {
  const angle = (lean: readonly [number, number] | undefined) =>
    Math.hypot(...(lean ?? [NaN, NaN])) / DEGREE;

  it("starts at 60 %, goes the way of the hit and comes slowly", () => {
    const { field, ram, wait } = world();
    ram(38);
    wait(1);
    expect(field.step(STEP).leaning).toEqual([]);
    expect(angle(field.hurtTrees[0]?.lean)).toBe(0);
    ram(20);
    expect(angle(field.hurtTrees[0]?.lean)).toBe(0);
    const [first] = field.step(STEP).leaning;
    expect(first?.tree).toBe(0);
    expect(angle(first?.lean)).toBeGreaterThan(0);
    expect(angle(first?.lean)).toBeLessThan(0.5);
    wait(1);
    const [x, z] = field.hurtTrees[0]?.lean ?? [NaN, NaN];
    expect(x).toBeCloseTo(0, 9);
    expect(z / DEGREE).toBeGreaterThan(1.5);
    expect(z / DEGREE).toBeLessThan(4);
    // It rests then.
    expect(field.step(STEP).leaning).toEqual([]);
  });

  it("is known by the row of the tree, for the crows on its top", () => {
    const { field, ram } = world();
    expect(field.leans(0)).toBe(false);
    ram(35);
    expect(field.leans(0)).toBe(false);
    ram(20);
    expect([field.leans(0), field.leans(1)]).toEqual([true, false]);
  });

  it("goes on into the fall: the tree starts from where it leans", () => {
    const { field, ram, wait } = world();
    ram(45);
    wait(1);
    const lean = field.hurtTrees[0]?.lean;
    const done = ram(30);
    expect(done?.fallen?.lean).toEqual(lean);
    expect(angle(done?.fallen?.lean)).toBeGreaterThan(1.5);
    expect(field.step(STEP).leaning).toEqual([]);
    expect(world().ram(60)?.fallen?.lean).toEqual([0, 0]);
  });
});

it.each([10, 12, 16, 20])(
  "REQ-076: a last hit of %d km/h fells the tree too, and the trunk never holds the car",
  (kmh) => {
    const { field, ram } = world();
    ram(34.9);
    ram(34.9);
    const fallen = ram(kmh)?.fallen;
    if (!fallen) throw new Error("The tree must fall");
    const { length, width } = redHatchback;
    let [z, inside, longest] = [-length / 2 - 0.25, 0, 0];
    for (let tick = 0; tick < 8 * 60; tick++) {
      // The car goes on at a walking pace, past where the tree stood.
      z += 1.5 * STEP;
      const hull = { x: 0, z, heading: 0, length, width };
      field.step(STEP, hull);
      inside = mayTouch(fallen, hull) && pushedOut(fallen, hull) ? inside + 1 : 0;
      longest = Math.max(longest, inside);
    }
    expect(longest).toBeLessThanOrEqual(3);
    expect(fallen.state).toMatchObject({ landed: true, resting: true });
    expect(z).toBeGreaterThan(length / 2 + 0.25);
  },
);

it("REQ-076: knows the least speed of each vehicle at each tree", () => {
  const least = (vehicle: Vehicle, x: number) => {
    for (let kmh = 0.5; ; kmh += 0.1) {
      const { field, ram } = world();
      ram(kmh, { x, vehicle });
      if (field.hurtTrees.length > 0) return kmh;
    }
  };
  expect(least(redHatchback, 0)).toBeCloseTo(10, 0);
  expect(least(tank, 0)).toBeCloseTo(breakLimit("bigTree", tank.mass) / 2, 0);
  expect(least(tank, 50)).toBeCloseTo(breakLimit("smallTree", tank.mass) / 2, 0);
});
