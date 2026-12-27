// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: rammed police cars call more, up to ten. On a straight street; crowd.real.test.ts has the
// shipped map. The game does not count rammed police cars yet, so these tests feed the number.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid, type CarCollisionGrid } from "../../../src/car/collision";
import { boxContact } from "../../../src/cars/collision";
import {
  createPoliceDriver,
  createPoliceOffice,
  HALF_LENGTH,
  type PolicePose,
  type PoliceView,
} from "../../../src/police/drive";
import type * as Route from "../../../src/police/route";
import { POLICE, steps, wantedCars } from "../../../src/police/rules";
import { bodyOf, createSquad } from "../../../src/police/squad";
import { createRng } from "../../../src/rng";
import { cage, car, distance, open, street, view, wall } from "./street";

/** How often the way to the player was searched over all lanes. */
const searched = vi.hoisted(() => ({ times: 0 }));
vi.mock("../../../src/police/route", async (original) => {
  const route = await original<typeof Route>();
  return {
    ...route,
    createRoads: (graph: Parameters<typeof route.createRoads>[0]) => {
      const roads = route.createRoads(graph);
      const wayTo: typeof roads.wayTo = (goals) => {
        searched.times += 1;
        return roads.wayTo(goals);
      };
      return { ...roads, wayTo };
    },
  };
});

type Poses = readonly (PolicePose | undefined)[];
type Player = PoliceView["player"];

const STANDS: Player = { x: -1.5, z: 0, heading: 0, speed: 0 };
/** Southwards at 50 km/h from z = -300. */
const drives = (step: number): Player => ({
  ...STANDS,
  z: -300 + (step * 50) / 216,
  speed: 50 / 3.6,
});
const SIZE = { halfLength: 2.05, halfWidth: 0.9 };
/** So many rammed cars bring all ten at once. */
const HARDEST = 5;

function squad(grid: CarCollisionGrid = open, side = 1.5) {
  const random = createRng(3);
  return createSquad({
    graph: street(side),
    grid: () => grid,
    heightAt: () => 0,
    contains: () => true,
    pick: (count) => random.int(count),
  });
}

interface Chase {
  readonly player?: (step: number) => Player;
  readonly incidents?: (step: number) => number;
  readonly boxes?: PoliceView["boxes"];
  readonly canSee?: PoliceView["canSee"];
}

/** The poses of all slots in each step of a chase. */
function chase(police: ReturnType<typeof squad>, seconds: number, changes: Chase = {}): Poses[] {
  const { player = () => STANDS, incidents = () => HARDEST, boxes = [], canSee } = changes;
  return Array.from({ length: steps(seconds) }, (_, step) => {
    const at = player(step);
    const seen = view({
      player: at,
      boxes: [{ ...at, ...SIZE }, ...boxes],
      ...(canSee && { canSee }),
    });
    return police.step("chasing", seen, incidents(step));
  });
}
const there = (poses: Poses) => poses.filter((pose) => pose !== undefined);
/** The steps in which an empty slot got a car. */
const arrivals = (all: readonly Poses[]) =>
  all.flatMap((poses, step) =>
    poses.flatMap((pose, slot) => (pose && !all[step - 1]?.[slot] ? [step] : [])),
  );
type Body = Parameters<typeof boxContact>[0];
/** How deep (m) one body stands in another one. */
const depth = (one: Body, two: Body) =>
  distance(one, two) > 6 ? 0 : (boxContact(one, two)?.depth ?? 0);
/** The deepest that any two of them stand in each other. */
const deepest = (bodies: readonly Body[]) =>
  Math.max(0, ...bodies.flatMap((one, k) => bodies.slice(k + 1).map((two) => depth(one, two))));
const within = (poses: Poses, at: { x: number; z: number }, range: number) =>
  there(poses).filter((pose) => distance(pose, at) <= range).length;

describe("how many police cars come (REQ-061)", () => {
  it.each([
    [1, 0, 1],
    [4, 0, 4],
    [1, 1, 3],
    [2, 3, 8],
    [2, 4, 10],
    [4, 4, 10],
    [4, 99, 10],
  ])("%i by time and %i rammed police cars: %i", (due, incidents, wanted) => {
    expect(wantedCars(due, incidents)).toBe(wanted);
  });

  it("without a rammed police car the chase is the one of today, to the millimetre", () => {
    const away = (step: number) => ({ ...STANDS, z: ((step * 25) / 60) % 400, speed: 25 });
    const police = squad();
    const all = Array.from({ length: steps(60) }, (_, step) =>
      police.step("chasing", view({ player: away(step), boxes: [] })),
    );
    expect(arrivals(all)).toEqual([0, 240, 1500, 3000]);
    // From the version before the ten cars.
    const before = [
      [-0.924, 247.496, 3.068, -4],
      [-1.694, 174.335, -0.754, 5.281],
      [-0.509, 225.028, -2.663, -4],
      [-0.867, 143.979, 0.105, 19.08],
    ];
    const now = there(all.at(-1) ?? []).map(({ x, z, heading, speed }) => [x, z, heading, speed]);
    expect(now).toEqual(
      before.map((pose) => pose.map((value) => expect.closeTo(value, 3) as number)),
    );
  });

  it("ten come one by one, 1.5 s apart, and never an eleventh", () => {
    const all = chase(squad(), 40);
    expect(arrivals(all)).toEqual([0, 90, 180, 270, 360, 450, 540, 630, 720, 810]);
    expect(Math.max(...all.map((poses) => there(poses).length))).toBe(10);
    expect(all.every((poses) => poses.length === 10)).toBe(true);
  });

  it("one rammed police car calls two more than come by time", () => {
    const all = chase(squad(), 27, { incidents: () => 1 });
    // One and two at once, the second by time after 4 s, the third after 25 s.
    expect(arrivals(all)).toEqual([0, 90, 180, 270, 1500]);
  });

  it("they come from the step on in which the player rams the first one", () => {
    const all = chase(squad(), 20, { incidents: (step) => (step < 480 ? 0 : HARDEST) });
    expect(arrivals(all)).toEqual([0, 240, 480, 570, 660, 750, 840, 930, 1020, 1110]);
  });

  it("another one comes 3 s after a loss, in the empty slot, and the police is never beaten", () => {
    const police = squad();
    const before = chase(police, 15).at(-1) ?? [];
    police.leave(3);
    expect(police.beaten).toBe(false);
    const all = [before.map((pose, slot) => (slot === 3 ? undefined : pose)), ...chase(police, 5)];
    expect(all.findIndex((poses) => poses[3] !== undefined)).toBe(180);
    expect(distance(all[180]?.[3] as PolicePose, STANDS)).toBeGreaterThan(POLICE.spawnMin - 1);
    // Four out, as many as come by time, and then all ten.
    for (const slot of [0, 1, 2]) police.leave(slot);
    expect(police.beaten).toBe(false);
    for (let slot = 0; slot < 10; slot++) police.leave(slot);
    expect(arrivals(chase(police, 5))).toEqual([179, 269]);
  });

  it("starts the next chase without delay after a late loss", () => {
    const police = squad();
    chase(police, 5);
    police.leave(0);
    police.step("idle", view());
    expect(arrivals(chase(police, 2))).toEqual([0, 90]);
  });

  it("called cars never appear in view; the first one of a chase today does when it must", () => {
    const canSee = () => true;
    expect(arrivals(chase(squad(), 5, { canSee }))).toEqual([]);
    expect(arrivals(chase(squad(), 5, { canSee, incidents: () => 0 }))).toEqual([0, 240]);
  });
});

// Other work may keep the machine busy, and the measuring of the coverage takes time too.
describe("ten police cars on one street (REQ-061)", { timeout: 60_000 }, () => {
  beforeEach(() => {
    searched.times = 0;
  });

  it("drive close behind a player at 50 km/h, in one line, and none touches another", () => {
    const all = chase(squad(), 40, { player: drives });
    expect(Math.max(...all.map((poses) => deepest(there(poses).map(bodyOf))))).toBeLessThan(0.01);
    const player = drives(steps(40) - 1);
    const end = there(all.at(-1) ?? []);
    expect(within(end, player, 80)).toBe(10);
    for (const pose of end) {
      expect(pose.z).toBeLessThan(player.z);
      expect(pose.x).toBeCloseTo(-1.5, 1);
    }
  });

  it("are no faster than the four of today", () => {
    const away = (step: number) => ({ ...drives(step), speed: 30, z: -500 + step / 2 });
    const speeds = chase(squad(), 30, { player: away }).flatMap((poses) =>
      there(poses).map(({ speed }) => speed),
    );
    expect(POLICE.maxSpeed).toBe(90 / 3.6);
    expect(Math.max(...speeds)).toBeGreaterThan(24.9);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(POLICE.maxSpeed);
  });

  const queue = Array.from({ length: 10 }, (_, i) => car(-1.5, -65 + i * 5.5));
  const both = [...queue, ...queue.map((box) => ({ ...box, x: 1.5, heading: Math.PI }))];
  const between = (side: number) =>
    createCarCollisionGrid([wall(-side - 1, -side, -300, 300), wall(side, side + 1, -300, 300)]);
  it.each([
    { where: "in an open street", grid: open, boxes: [] },
    { where: "round a queue", grid: open, boxes: queue },
    { where: "past a queue between walls 6 m apart", grid: between(3), boxes: queue },
    { where: "round queues on both lanes", grid: between(11), boxes: both },
  ])("get to a player who stands $where, and none touches another", ({ grid, boxes }) => {
    const all = chase(squad(grid), 60, { boxes });
    const bodies = all.map((poses) => there(poses).map(bodyOf));
    expect(Math.max(...bodies.map(deepest))).toBeLessThan(0.01);
    const inBoxes = bodies.map((some) =>
      Math.max(0, ...some.flatMap((body) => boxes.map((box) => depth(body, box)))),
    );
    expect(Math.max(...inBoxes)).toBeLessThan(0.01);
    expect(within(all.at(-1) ?? [], STANDS, POLICE.catchRange)).toBeGreaterThanOrEqual(2);
    expect(within(all.at(-1) ?? [], STANDS, 50)).toBeGreaterThanOrEqual(8);
  });

  it.each([0, 20, 50])("queue up behind a player at %i km/h where no two cars can pass", (kmh) => {
    // Walls 3.4 m apart; two police cars side by side need 3.6 m.
    const player = (step: number) => ({
      ...{ x: -0.3, z: kmh && -400 + (step * kmh) / 216 },
      ...{ heading: 0, speed: kmh / 3.6 },
    });
    const all = chase(squad(between(1.7), 0.3), 60, { player });
    expect(Math.max(...all.map((poses) => deepest(there(poses).map(bodyOf))))).toBeLessThan(0.01);
    // A queue of ten is 50 m long. In front of a player who stands there is a second one.
    const end = all.at(-1) ?? [];
    expect(within(end, player(steps(60) - 1), kmh ? 50 : 80)).toBeGreaterThanOrEqual(kmh ? 10 : 9);
  });

  it("search the way over all lanes once a second, not once per car", () => {
    const police = squad();
    searched.times = 0;
    chase(police, 20, { player: drives });
    const ten = searched.times;
    const four = squad();
    searched.times = 0;
    chase(four, 20, { player: drives, incidents: () => 0 });
    expect({ ten, today: searched.times }).toEqual({ ten: 20, today: 36 });
  });
});

describe("the driver of one of many police cars (REQ-061)", () => {
  /** A driver of a chase with called cars, or of one like today. */
  function oneOfMany(crowded = true) {
    const graph = street();
    const office = createPoliceOffice(graph);
    let grid = open;
    const world = {
      graph,
      grid: () => grid,
      heightAt: () => 0,
      contains: () => true,
      pick: () => 0,
    };
    const driver = createPoliceDriver(world, office);
    const step = (changes: Partial<PoliceView> = {}) => {
      office.crowd(crowded);
      return driver.step("chasing", view(changes));
    };
    return { step, change: (now: CarCollisionGrid) => (grid = now) };
  }
  /** The poses until the car has passed `end` behind a player who drives away. */
  function driveBy(police: ReturnType<typeof oneOfMany>, end: number): PolicePose[] {
    const poses: PolicePose[] = [];
    for (let i = 0; i < steps(30) && (poses.at(-1)?.z ?? -Infinity) < end; i++) {
      const pose = police.step({ player: drives(i) });
      if (pose) poses.push(pose);
    }
    return poses;
  }

  it("moves out of the police car ahead that it touches, and rolls on at the speed of that one", () => {
    const police = oneOfMany();
    const pose = driveBy(police, -200).at(-1) as PolicePose;
    expect(pose.speed).toBeGreaterThan(20);
    // Its rear is 0.1 m inside the front of the police car, and it drives 10 m/s.
    const ahead = { ...bodyOf(pose), z: pose.z + 2 * HALF_LENGTH - 0.1, speed: 10 };
    const after = police.step({ player: drives(0), partners: [ahead] }) as PolicePose;
    expect(boxContact(bodyOf(after), ahead)).toBeUndefined();
    expect(after.speed).toBeCloseTo(10, 2);
  });

  it("drops out when it is far behind and nobody sees it", () => {
    const police = oneOfMany();
    const pose = police.step() as PolicePose;
    const ahead = (gap: number) => ({ player: { ...STANDS, x: pose.x, z: pose.z + gap } });
    expect(police.step(ahead(155))).toBeDefined();
    expect(police.step({ ...ahead(165), canSee: () => true })).toBeDefined();
    expect(police.step(ahead(165))).toBeUndefined();
    const today = oneOfMany(false);
    today.step();
    expect(today.step(ahead(165))).toBeDefined();
  });

  it("drops out when it holds up the others for 1.5 s behind a player who drives", () => {
    const until = (player: Player) => {
      const police = oneOfMany();
      const at = driveBy(police, -200).at(-1) as PolicePose;
      police.change(cage(at));
      const seen = { player: { ...player, z: at.z + 60 } };
      return Array.from({ length: steps(4) }, () => police.step(seen)).findIndex((pose) => !pose);
    };
    const gone = until(drives(0));
    expect(gone).toBeGreaterThanOrEqual(steps(POLICE.holdUpTime));
    expect(gone).toBeLessThan(steps(3));
    expect(until(STANDS)).toBe(-1);
  });
});
