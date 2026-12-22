// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  collideCar,
  createCarCollisionGrid,
  withPosts,
  type CollisionRing,
} from "../../../src/car/collision";
import { boxContact } from "../../../src/npc/collision";
import type { RoadGraph } from "../../../src/npc/graph";
import { createRng } from "../../../src/npc/rng";
import type { ChasePhase } from "../../../src/police/chase";
import {
  createPoliceDriver,
  HALF_LENGTH,
  HALF_WIDTH,
  type PolicePose,
  type PoliceView,
  type PoliceWorld,
} from "../../../src/police/drive";
import { POLICE, steps } from "../../../src/police/rules";
import { graphOf, lane, straight } from "../npc/fixtures";

type Box = PoliceView["boxes"][number];

/** One street from z = -600 to 600: southwards at x = -side, back northwards at x = side. */
function street(side = 1.5): RoadGraph {
  const south = [
    [-side, -600],
    [-side, 600],
  ] as const;
  const north = [
    [side, 600],
    [side, -600],
  ] as const;
  return graphOf([lane(south, 50, [1], { to: 0 }), lane(north, 50, [0], { to: 1 })]);
}

const open = createCarCollisionGrid([]);
const wall = (x0: number, x1: number, z0: number, z1: number): CollisionRing => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const car = (x: number, z: number, changes: Partial<Box> = {}): Box => ({
  x,
  z,
  heading: 0,
  halfLength: 2,
  halfWidth: 0.9,
  speed: 0,
  ...changes,
});

function driver(changes: Partial<PoliceWorld> & { graph?: RoadGraph } = {}, seed = 1) {
  const random = createRng(seed);
  return createPoliceDriver({
    graph: street(),
    grid: () => open,
    heightAt: () => 0,
    contains: () => true,
    pick: (count) => random.int(count),
    ...changes,
  });
}

/** The player stands on the southward lane of the street at x = 0 and sees nothing. */
function view(changes: Partial<PoliceView> = {}): PoliceView {
  return {
    player: { x: -1.5, z: 0, heading: 0, speed: 0 },
    boxes: [],
    canSee: () => false,
    ...changes,
  };
}

type Driver = ReturnType<typeof driver>;
function run(police: Driver, seconds: number, seen: PoliceView, phase: ChasePhase = "chasing") {
  const poses: (PolicePose | undefined)[] = [];
  for (let i = 0; i < steps(seconds); i++) poses.push(police.step(phase, seen));
  return poses;
}
const there = (poses: readonly (PolicePose | undefined)[]) => poses.filter((pose) => !!pose);
const last = (poses: readonly (PolicePose | undefined)[]) => {
  const pose = poses.at(-1);
  if (!pose) throw new Error("no police car");
  return pose;
};
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
/** The steps in which the car was put somewhere else: at 90 km/h it drives 0.42 m in a step. */
const jumps = (poses: readonly PolicePose[]) =>
  poses.flatMap((pose, i) => (distance(pose, poses[i - 1] ?? pose) > 0.6 ? [i] : []));
/** Four walls round a place, 3 m to the sides and 4 m to the front and back. */
const cage = ({ x, z }: { x: number; z: number }) =>
  createCarCollisionGrid([
    wall(x - 4, x + 4, z - 5, z - 4),
    wall(x - 4, x + 4, z + 4, z + 5),
    wall(x - 4, x - 3, z - 5, z + 5),
    wall(x + 3, x + 4, z - 5, z + 5),
  ]);

describe("where the police car appears (REQ-051)", () => {
  it("comes only with a chase", () => {
    const police = driver();
    for (const phase of ["idle", "caught", "leaving"] as const) {
      expect(police.step(phase, view())).toBeUndefined();
    }
    expect(police.step("chasing", view())).toBeDefined();
    expect(police.step("idle", view())).toBeUndefined();
  });

  it("appears on a street 80 to 150 m away, out of view, at every seed", () => {
    const canSee = (_x: number, z: number) => z > 0;
    for (let seed = 1; seed <= 20; seed++) {
      const seen = view({ canSee });
      const pose = driver({}, seed).step("chasing", seen);
      if (!pose) throw new Error("no police car");
      const away = distance(pose, seen.player);
      expect(away).toBeGreaterThanOrEqual(79);
      expect(away).toBeLessThanOrEqual(151);
      expect(pose.z).toBeLessThan(0);
      expect(Math.abs(Math.abs(pose.x) - 1.5)).toBeLessThan(0.1);
    }
  });

  it("appears as far away as it can when every place is in view", () => {
    const seen = view({ canSee: () => true });
    const pose = last(run(driver(), 1 / 60, seen));
    expect(distance(pose, seen.player)).toBeGreaterThan(145);
  });

  it("keeps clear of other cars, of walls and of the edge of the area", () => {
    const player = { x: -1.5, z: 0, heading: 0, speed: 0 };
    for (let seed = 1; seed <= 10; seed++) {
      const pose = driver(
        {
          grid: () => createCarCollisionGrid([wall(-10, 10, -130, -95)]),
          contains: (_x, z) => z < 0,
        },
        seed,
      ).step("chasing", view({ player, boxes: [car(-1.5, -90)] }));
      if (!pose) throw new Error("no police car");
      expect(pose.z).toBeLessThan(-130);
    }
  });

  it("tries again every half second while there is no place", () => {
    let free = false;
    const police = driver({ contains: () => free });
    expect(there(run(police, 1, view()))).toEqual([]);
    police.step("chasing", view());
    free = true;
    expect(there(run(police, 0.5, view()))).toHaveLength(1);
    // Without any street in reach there is never a place.
    const empty = driver({ graph: graphOf([]) });
    expect(there(run(empty, 2, view()))).toEqual([]);
  });

  it("comes by the next street when no lane leads to the player's own street", () => {
    // The one-way street of the player begins 50 m behind and has no way in.
    const own = [
      [0, -50],
      [0, 600],
    ] as const;
    const next = [
      [15, -600],
      [15, 600],
    ] as const;
    const graph = graphOf([lane(own, 50, [], { to: 0 }), lane(next, 50, [], { to: 1 })]);
    const player = { x: 0, z: 0, heading: 0, speed: 0 };
    const poses = there(run(driver({ graph }), 25, view({ player })));
    expect(poses[0]?.x).toBeCloseTo(15, 6);
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange);
  });

  it("does the same again with the same random numbers", () => {
    const seen = view({ boxes: [car(-1.5, -40)] });
    expect(run(driver({}, 7), 12, seen)).toEqual(run(driver({}, 7), 12, seen));
  });
});

describe("the way to the player (REQ-051)", () => {
  it("drives up fast, at most 90 km/h, and stops close to a standing player", () => {
    const seen = view();
    const poses = there(run(driver(), 15, seen));
    const fastest = Math.max(...poses.map(({ speed }) => speed));
    expect(fastest).toBeGreaterThan(17);
    expect(fastest).toBeLessThanOrEqual(25 + 1e-9);
    const end = last(poses);
    expect(end.speed).toBeCloseTo(0, 1);
    expect(distance(end, seen.player)).toBeLessThan(POLICE.catchRange);
    expect(distance(end, seen.player)).toBeGreaterThan(4);
  });

  it("reaches 90 km/h on a long street", () => {
    // The player drives away on the lane at 100 km/h.
    const police = driver();
    let fastest = 0;
    for (let i = 0; i < steps(14); i++) {
      const player = { x: -1.5, z: (i * 100) / 3.6 / 60, heading: 0, speed: 100 / 3.6 };
      fastest = Math.max(fastest, police.step("chasing", view({ player }))?.speed ?? 0);
    }
    expect(fastest).toBeCloseTo(25, 6);
  });

  it("stands on the ground everywhere", () => {
    const heightAt = (x: number, z: number) => 500 + x / 10 + z / 50;
    for (const { x, y, z } of there(run(driver({ heightAt }), 5, view()))) {
      expect(y).toBe(heightAt(x, z));
    }
  });

  it("drives straight at a player beside the street, but not through a wall", () => {
    const player = { x: 16, z: 20, heading: 0, speed: 0 };
    const reached = last(run(driver(), 20, view({ player })));
    expect(distance(reached, player)).toBeLessThan(POLICE.catchRange);
    const grid = createCarCollisionGrid([wall(8, 9, -40, 80)]);
    const poses = there(run(driver({ grid: () => grid }), 20, view({ player })));
    for (const pose of poses) {
      expect(pose.x).toBeLessThan(8);
      const at = { ...pose, steerAngle: 0 };
      expect(collideCar(grid, at, at).contact).toBeUndefined();
    }
    // It waits on the street, as close as the street comes.
    expect(Math.abs(last(poses).z - 20)).toBeLessThan(6);
    expect(last(poses).speed).toBeCloseTo(0, 1);
  });

  it("follows a player who drives off again", () => {
    const police = driver();
    const player = { x: -1.5, z: 0, heading: 0, speed: 0 };
    // It comes from behind.
    run(police, 15, view({ player, canSee: (_x, z) => z > 0 }));
    let pose: PolicePose | undefined;
    for (let i = 0; i < steps(8); i++) {
      const z = (i * 10) / 60;
      pose = police.step("chasing", view({ player: { ...player, z, speed: 10 } }));
    }
    expect(distance(pose ?? { x: 0, z: -99 }, { x: -1.5, z: 80 })).toBeLessThan(10);
  });

  it("turns round when the player gets behind it, also where nobody sees the turn", () => {
    const police = driver();
    // It comes from the north, so it stands with its front to the south.
    let from = last(run(police, 15, view({ canSee: (_x, z) => z > 0 })));
    expect(Math.cos(from.heading)).toBeGreaterThan(0.9);
    const behind = { x: 1.5, z: -120, heading: Math.PI, speed: 0 };
    const other = { x: -1.5, z: 120, heading: 0, speed: 0 };
    for (const player of [behind, other]) {
      const poses = there(run(police, 40, view({ player })));
      expect(jumps(poses)).toEqual([]);
      // It turns where it stands. It does not drive on to the end of the street and back.
      const start = distance(from, player);
      expect(Math.max(...poses.map((pose) => distance(pose, player)))).toBeLessThan(start + 15);
      from = last(poses);
      expect(distance(from, player)).toBeLessThan(POLICE.catchRange);
    }
  });

  it("starts again elsewhere when it is boxed in and cannot finish its turn", () => {
    let grid = open;
    const police = driver({ grid: () => grid });
    const from = last(run(police, 15, view({ canSee: (_x, z) => z > 0 })));
    grid = cage(from);
    const player = { x: 1.5, z: -120, heading: Math.PI, speed: 0 };
    const poses = there(run(police, 60, view({ player })));
    const [first = 0, ...more] = jumps(poses);
    expect(first).toBeGreaterThan(steps(POLICE.stuckTime - 1));
    expect(first).toBeLessThan(steps(3 * POLICE.stuckTime));
    expect(more).toEqual([]);
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange);
  });

  it("starts again behind the player when no way leads there and nobody sees it", () => {
    const police = driver({ graph: straight(), pick: () => 0 });
    const ahead = { x: 0, z: -390, heading: 0, speed: 0 };
    expect(last(run(police, 12, view({ player: ahead }))).z).toBeLessThan(-380);
    // Now the player is behind it on the one-way street.
    const player = { x: 0, z: -200, heading: 0, speed: 0 };
    const poses = there(run(police, 30, view({ player })));
    expect(jumps(poses)).toHaveLength(1);
    expect(jumps(poses)[0]).toBeGreaterThan(steps(POLICE.stuckTime - 1));
    expect(jumps(poses)[0]).toBeLessThan(steps(POLICE.stuckTime + 2));
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange);
  });

  it("looks for a free line to the player only every tenth step", () => {
    const grid = createCarCollisionGrid([wall(8, 9, -40, 80)]);
    let calls = 0;
    const counted = () => {
      calls += 1;
      return grid;
    };
    const police = driver({ grid: counted });
    const player = { x: 16, z: 20, heading: 0, speed: 0 };
    const waits = last(run(police, 20, view({ player })));
    expect(distance(waits, player)).toBeLessThan(POLICE.directRange);
    const looks: number[] = [];
    for (let i = 0; i < 600; i++) {
      calls = 0;
      police.step("chasing", view({ player }));
      // The move of the car itself asks for the grid once.
      if (calls > 1) looks.push(i);
    }
    expect(looks).toHaveLength(60);
    expect(looks.every((at, i) => i === 0 || at - (looks[i - 1] ?? 0) === 10)).toBe(true);
  });

  it("sees a thin post on the line to the player", () => {
    const player = { x: 16, z: 20, heading: 0, speed: 0 };
    // A row of posts with gaps of 1 m: no car fits through. The second row is close to the player.
    for (const row of [8, 11.5]) {
      const posts = Array.from({ length: 121 }, (_, i) => ({ x: row, z: i - 40, radius: 0.07 }));
      const grid = withPosts(open, posts);
      const poses = there(run(driver({ grid: () => grid }), 20, view({ player })));
      expect(poses.every(({ x, post }) => x < 5 && !post)).toBe(true);
    }
  });

  it("stays where it is while no way leads to the player", () => {
    // A one-way street that ends: the player is behind on it.
    const police = driver({ graph: straight(), pick: () => 0 });
    const ahead = { x: 0, z: -200, heading: 0, speed: 0 };
    const start = last(run(police, 1, view({ player: ahead })));
    expect(start.z).toBeGreaterThan(-200);
    const passed = view({ player: { x: 0, z: -10, heading: 0, speed: 0 }, canSee: () => true });
    run(police, 6, view({ player: ahead }));
    const stands = last(run(police, 10, passed));
    expect(stands.speed).toBe(0);
    expect(distance(last(run(police, 10, passed)), stands)).toBe(0);
  });
});

describe("the one-time work of the driver (REQ-051)", () => {
  it("can be done early, and the chase stays the same", () => {
    const seen = view({ boxes: [car(-1.5, -40)] });
    const early = driver({}, 7);
    early.warmUp({ x: 0, z: 300 });
    const poses = run(early, 12, seen);
    // Also in the middle of a chase it changes nothing.
    early.warmUp({ x: 0, z: 300 });
    poses.push(...run(early, 12, seen));
    expect(poses).toEqual(run(driver({}, 7), 24, seen));
  });

  it("searches for a place and leaves the random numbers alone", () => {
    let grids = 0;
    let picks = 0;
    const police = driver({
      grid: () => {
        grids += 1;
        return open;
      },
      pick: () => {
        picks += 1;
        return 0;
      },
    });
    police.warmUp({ x: -1.5, z: 0 });
    // It tests all places 80 to 150 m away: 5 on each lane to the north and to the south.
    expect(grids).toBeGreaterThanOrEqual(18);
    expect(picks).toBe(0);
    expect(police.step("idle", view())).toBeUndefined();
  });
});

describe("other cars (REQ-051)", () => {
  const ahead = car(-1.5, -40);
  /** Runs and checks that the police car never overlaps a box. */
  function clear(police: Driver, seconds: number, seen: PoliceView) {
    const poses = there(run(police, seconds, seen));
    for (const pose of poses) {
      const own = { ...pose, halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH };
      for (const box of seen.boxes) expect(boxContact(own, box)).toBeUndefined();
    }
    return poses;
  }
  const north = (_x: number, z: number) => z > 0;

  it("passes a standing car on the opposite lane", () => {
    const seen = view({ boxes: [ahead], canSee: north });
    const poses = clear(driver(), 20, seen);
    const beside = poses.filter(({ z }) => Math.abs(z - ahead.z) < 1);
    expect(beside.length).toBeGreaterThan(0);
    for (const { x } of beside) expect(x).toBeGreaterThan(0.3);
    expect(distance(last(poses), seen.player)).toBeLessThan(7);
  });

  it("passes a queue on a narrow street, whose lanes lie closer together than two cars", () => {
    const player = { x: -0.7, z: 0, heading: 0, speed: 0 };
    const queue = [car(-0.7, -40), car(-0.7, -33), car(-0.7, -26)];
    const seen = view({ player, boxes: queue, canSee: north });
    const poses = clear(driver({ graph: street(0.7) }), 12, seen);
    expect(jumps(poses)).toEqual([]);
    const beside = poses.filter(({ z }) => z > -40 && z < -26);
    expect(beside.length).toBeGreaterThan(0);
    // Two half widths, the free width between them, and the lane at -0.7.
    for (const { x } of beside) expect(x).toBeGreaterThan(-0.7 + 0.9 + HALF_WIDTH);
    expect(distance(last(poses), player)).toBeLessThan(7);
  });

  it("waits behind it while the opposite lane is taken, and goes on when it is free", () => {
    const police = driver();
    const taken = [ahead, car(1.5, -36, { heading: Math.PI }), car(1.5, -48)];
    const waiting = clear(police, 12, view({ boxes: taken, canSee: () => true }));
    expect(last(waiting).z).toBeLessThan(-42);
    // It stands for 3 s before it backs off to look for another way.
    const back = waiting.findIndex(({ speed }) => speed < 0);
    const stood = back - waiting.slice(0, back).findLastIndex(({ speed }) => speed >= 0.5);
    expect(stood / POLICE.stepsPerSecond).toBeCloseTo(3, 1);
    const free = view({ boxes: [ahead] });
    expect(distance(last(clear(police, 25, free)), free.player)).toBeLessThan(7);
  });

  it("passes on a one-way street too", () => {
    const player = { x: 0, z: -300, heading: 0, speed: 0 };
    const box = car(0, -240);
    const canSee = (_x: number, z: number) => z < -230;
    const poses = clear(driver({ graph: straight() }), 25, view({ player, boxes: [box], canSee }));
    expect(distance(last(poses), player)).toBeLessThan(7);
  });

  it("keeps out of the player's car, which stands beside a wall", () => {
    const own = car(-1.5, 0, { halfLength: 2.05 });
    const grid = createCarCollisionGrid([wall(-6, -5, -200, 200)]);
    const poses = clear(driver({ grid: () => grid }), 20, view({ boxes: [own] }));
    for (const pose of poses) {
      const at = { ...pose, steerAngle: 0 };
      expect(collideCar(grid, at, at).contact).toBeUndefined();
    }
  });

  it("is pushed aside by a car that drives into it, but not into a wall", () => {
    const grid = createCarCollisionGrid([wall(-6, -5, -200, 200)]);
    const police = driver({ grid: () => grid });
    const stopped = last(run(police, 20, view()));
    let pose = stopped;
    // The box pushes on for 7 m, but the wall is only 3 m away.
    for (let i = 0; i < 600; i++) {
      const box = car(stopped.x + 6 - i / 60, stopped.z, { heading: -Math.PI / 2, speed: 1 });
      pose = police.step("caught", view({ boxes: [box] })) ?? pose;
      const at = { ...pose, steerAngle: 0 };
      expect(collideCar(grid, at, at).contact).toBeUndefined();
    }
    // It stands a little askew, so its corner is at the wall.
    expect(pose.x).toBeLessThan(-3.6);
  });
});

describe("walls, posts and the edge (REQ-051)", () => {
  it("reports a post that it runs into", () => {
    const grid = withPosts(open, [{ x: -1.5, z: -40, radius: 0.07 }]);
    const canSee = (_x: number, z: number) => z > 0;
    const hits = there(run(driver({ grid: () => grid }), 10, view({ canSee }))).flatMap(
      ({ post }) => post ?? [],
    );
    expect(hits[0]).toMatchObject({ kind: "post" });
    expect(hits[0]?.impactSpeed).toBeGreaterThan(5);
    expect(
      distance({ x: hits[0]?.point[0] ?? 0, z: hits[0]?.point[1] ?? 0 }, { x: -1.5, z: -40 }),
    ).toBeCloseTo(0.07, 6);
  });

  it("does not touch the posts beside it when it steers across due north", () => {
    // Northwards the heading changes between 180 and -180 degrees. That is no spin of the car.
    const posts = Array.from({ length: 151 }, (_, i) => ({ x: 3.3, z: i, radius: 0.07 }));
    const grid = withPosts(open, posts);
    const seen = view({ player: { x: 1.5, z: 0, heading: 0, speed: 0 }, boxes: [car(1.5, 40)] });
    const canSee = (_x: number, z: number) => z < 0;
    const poses = there(run(driver({ grid: () => grid }), 20, { ...seen, canSee }));
    const signs = new Set(poses.map(({ heading }) => Math.sign(heading)));
    expect(signs).toEqual(new Set([1, -1]));
    expect(Math.min(...poses.map(({ heading }) => Math.abs(heading)))).toBeGreaterThan(1.5);
    expect(poses.flatMap(({ post }) => post ?? [])).toEqual([]);
    expect(distance(last(poses), seen.player)).toBeLessThan(POLICE.catchRange);
  });

  it("does not report walls", () => {
    const grid = createCarCollisionGrid([wall(-20, 20, -40, -39)]);
    const canSee = (_x: number, z: number) => z > -50;
    const poses = there(run(driver({ grid: () => grid }), 10, view({ canSee })));
    expect(poses.every(({ post }) => post === undefined)).toBe(true);
    expect(Math.max(...poses.map(({ z }) => z))).toBeLessThan(-41);
  });

  it("stays inside the area", () => {
    const contains = (_x: number, z: number) => z < -50;
    for (const { z } of there(run(driver({ contains }), 10, view()))) {
      expect(z).toBeLessThan(-50);
    }
  });

  it("backs off from a wall, and starts again elsewhere only out of view", () => {
    // Both lanes are walled off 40 m before the player; the way from the other side is free.
    const grid = createCarCollisionGrid([wall(-20, 20, -40, -39)]);
    let watched = true;
    const canSee = (_x: number, z: number) => (z > 0 ? watched : z > -80 && watched);
    const police = driver({ grid: () => grid });
    const seen = view({ canSee });
    const blocked = there(run(police, 30, seen));
    expect(Math.min(...blocked.map(({ speed }) => speed))).toBeCloseTo(-POLICE.crawlSpeed, 1);
    blocked.forEach((pose, i) => {
      expect(pose.z).toBeLessThan(-41);
      expect(distance(pose, blocked[i - 1] ?? pose)).toBeLessThan(0.5);
    });
    watched = false;
    let caught = false;
    for (let i = 0; i < 6 && !caught; i++) {
      caught = distance(last(run(police, 20, seen)), seen.player) < 7;
    }
    expect(caught).toBe(true);
  });

  it("drives on when something behind it stops it from backing off", () => {
    let grid = open;
    const police = driver({ grid: () => grid });
    const stopped = last(run(police, 15, view({ canSee: (_x, z) => z > 0 })));
    const behind = stopped.z - HALF_LENGTH - 0.3;
    grid = createCarCollisionGrid([wall(-20, 20, behind - 1, behind)]);
    const player = { x: stopped.x + 8.5, z: stopped.z, heading: 0, speed: 0 };
    const poses = there(run(police, 20, view({ player, canSee: () => true })));
    expect(Math.min(...poses.map(({ speed }) => speed))).toBeLessThan(-0.5);
    expect(Math.min(...poses.map(({ z }) => z))).toBeGreaterThan(behind);
    // It gives up 0.6 s after it touches the wall. The whole time of backing off is 1.4 s.
    const back = poses.findIndex(({ speed }) => speed < 0);
    const forward = poses.findIndex(({ speed }, i) => i > back && speed > 0);
    expect(forward - back).toBeGreaterThan(steps(POLICE.stallTime));
    expect(forward - back).toBeLessThan(steps(1.2));
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange);
  });

  it("stays at the wall while there is no unseen place to start again", () => {
    const grid = createCarCollisionGrid([wall(-20, 20, -40, -39)]);
    let choice = true;
    const police = driver({
      grid: () => grid,
      contains: (_x, z) => choice || (z > -79 && z < 79),
    });
    const canSee = (_x: number, z: number) => z > 0;
    run(police, 6, view({ canSee }));
    choice = false;
    for (const { z } of there(run(police, 30, view({ canSee })))) expect(z).toBeLessThan(-41);
  });
});

describe("after the chase (REQ-051)", () => {
  it("brakes and stands during the hold", () => {
    const police = driver();
    const moving = last(run(police, 3, view()));
    expect(moving.speed).toBeGreaterThan(10);
    const held = run(police, 5, view(), "caught");
    expect(last(held).speed).toBe(0);
    expect(held.at(-60)).toEqual(last(held));
  });

  it("drives off at 50 km/h and goes when it is out of view and 60 m away", () => {
    const police = driver();
    const seen = view();
    run(police, 15, seen);
    const poses = there(run(police, 60, seen, "leaving"));
    const end = last(poses);
    expect(poses.length).toBeLessThan(steps(40));
    expect(Math.max(...poses.map(({ speed }) => speed))).toBeLessThanOrEqual(50 / 3.6 + 1e-9);
    expect(distance(end, seen.player)).toBeGreaterThan(59);
    expect(distance(end, seen.player)).toBeLessThan(61);
  });

  it("stays while it is in view, up to 300 m away", () => {
    const police = driver();
    const seen = view({ canSee: () => true });
    run(police, 15, seen);
    const poses = run(police, 59, seen, "leaving");
    expect(poses.at(-1)).toBeUndefined();
    expect(distance(last(there(poses)), seen.player)).toBeCloseTo(300, 0);
  });

  it("drives as far as it can on streets that lead nowhere else", () => {
    // The player's street is 300 m long. The far street is no way out: nothing leads there.
    const line = (x: number, from: number, to: number) =>
      [
        [x, from],
        [x, to],
      ] as const;
    const graph = graphOf([
      lane(line(-1.5, -150, 150), 50, [1], { to: 0 }),
      lane(line(1.5, 150, -150), 50, [0], { to: 1 }),
      lane(line(350, -600, 600), 50, [], { to: 2 }),
    ]);
    for (const seed of [1, 2, 3, 4]) {
      const police = driver({ graph }, seed);
      run(police, 20, view());
      const poses = run(police, 40, view(), "leaving");
      expect(poses.at(-1)).toBeUndefined();
      expect(distance(last(there(poses)), view().player)).toBeCloseTo(60, 0);
    }
  });

  it("goes after 20 s without progress once nobody looks", () => {
    /** The police car beside the player, with walls all round it. */
    const caged = () => {
      let grid = open;
      const police = driver({ grid: () => grid });
      grid = cage(last(run(police, 15, view())));
      return police;
    };
    const watched = view({ canSee: () => true });
    expect(there(run(caged(), 25, watched, "leaving"))).toHaveLength(steps(25));
    // The last progress was up to a second before it began to drive off.
    const stays = there(run(caged(), 25, view(), "leaving")).length;
    expect(stays).toBeLessThanOrEqual(steps(POLICE.goneStuck));
    expect(stays).toBeGreaterThan(steps(POLICE.goneStuck - 1));
  });

  it("goes after 20 s at the end of a street that leads nowhere", () => {
    const police = driver({ graph: straight(200) });
    const player = { x: 0, z: -190, heading: 0, speed: 0 };
    run(police, 15, view({ player }));
    const stays = there(run(police, 61, view({ player }), "leaving")).length;
    expect(stays).toBeLessThan(steps(POLICE.goneStuck + 5));
    expect(stays).toBeGreaterThan(steps(POLICE.goneStuck - 1));
  });

  it("goes after 20 s where it stopped at the end of a dead end", () => {
    // A one-way street of 250 m. The car drives on for 50 m to its last place and stops there.
    const line = (from: number, to: number, next: number[], end: number) =>
      lane(
        [
          [0, from],
          [0, to],
        ],
        50,
        next,
        { to: end },
      );
    const police = driver({ graph: graphOf([line(0, 150, [1], 0), line(150, 250, [], 1)]) });
    const player = { x: 0, z: 190, heading: 0, speed: 0 };
    run(police, 20, view({ player }));
    const poses = there(run(police, 61, view({ player }), "leaving"));
    expect(last(poses).z).toBeCloseTo(240, 0);
    const stood = poses.length - poses.findIndex(({ z }) => z > 239);
    expect(stood).toBeGreaterThan(steps(POLICE.goneStuck - 2));
    expect(stood).toBeLessThan(steps(POLICE.goneStuck + 2));
  });

  it("turns round when the player's car blocks a way that is only a little shorter", () => {
    // Both ends of the street lead to the same place far away: 537 m on past the player's car,
    // or 564 m with the cost of a turn.
    const line = (x0: number, z0: number, x1: number, z1: number) =>
      [
        [x0, z0],
        [x1, z1],
      ] as const;
    const graph = graphOf([
      lane(line(-1.5, -150, -1.5, 150), 50, [2], { to: 0 }),
      lane(line(1.5, 150, 1.5, -150), 50, [3], { to: 1 }),
      lane(line(-1.5, 150, 350, 0), 50, [4], { j: 0 }),
      lane(line(1.5, -150, 350, 0), 50, [4], { j: 1 }),
      lane(line(350, 0, 350, -60), 50, [], { to: 2 }),
    ]);
    const own = car(-1.5, 0, { halfLength: 2.05 });
    const canSee = (_x: number, z: number) => z > 0;
    const end = (boxes: readonly Box[]) => {
      const police = driver({ graph });
      run(police, 15, view({ boxes, canSee }));
      return last(there(run(police, 59, view({ boxes }), "leaving")));
    };
    expect(end([]).z).toBeGreaterThan(55);
    expect(end([own]).z).toBeLessThan(-55);
  });

  it("gets past the player's car when it drives off", () => {
    const police = driver();
    const seen = view({ boxes: [car(-1.5, 0, { halfLength: 2.05 })] });
    run(police, 15, seen);
    const poses = run(police, 59, seen, "leaving");
    expect(poses.at(-1)).toBeUndefined();
  });

  it("is taken away after 60 s when there is nowhere to drive off to", () => {
    // The only street is 200 m long: no place is 250 m away.
    const police = driver({ graph: straight(200) });
    const player = { x: 0, z: -190, heading: 0, speed: 0 };
    const seen = view({ player, canSee: () => true });
    run(police, 15, seen);
    const poses = there(run(police, 61, seen, "leaving"));
    expect(poses).toHaveLength(steps(60));
    expect(last(poses).speed).toBe(0);
  });
});
