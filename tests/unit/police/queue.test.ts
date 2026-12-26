// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051, A-53: the police car gets round queues and follows the player off the street. No step
// may move it more than 0.6 m, so a restart out of view cannot stand in for driving there.
import { describe, expect, it } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { boxGap } from "../../../src/cars/collision";
import { HALF_LENGTH, HALF_WIDTH, type PolicePose } from "../../../src/police/drive";
import { POLICE, steps } from "../../../src/police/rules";
import { peopleBoxes } from "../../../src/police/space";
import { graphOf, lane } from "../npc/fixtures";
import {
  car,
  distance,
  driver,
  jumps,
  last,
  open,
  run,
  there,
  view,
  wall,
  type Box,
} from "./street";

const north = (_x: number, z: number) => z > 0;
const bodyOf = (pose: PolicePose) => ({
  ...pose,
  halfLength: HALF_LENGTH,
  halfWidth: HALF_WIDTH,
});
/** Cars bumper to bumper on a line northwards of the player. */
const line = (x: number, from: number, to: number, changes: Partial<Box> = {}) =>
  Array.from({ length: Math.floor((to - from) / 5.5) + 1 }, (_, i) =>
    car(x, from + i * 5.5, changes),
  );

/** The smallest gap between the police car and any of the boxes. */
const closest = (poses: readonly PolicePose[], boxes: readonly Box[]) =>
  Math.min(...poses.flatMap((pose) => boxes.map((box) => boxGap(bodyOf(pose), box))));

/** The police car drove all the way: no jump, no car touched, no wall touched. */
function expectDriven(
  poses: readonly PolicePose[],
  boxes: readonly Box[],
  grid: Parameters<typeof collideCar>[0] = open,
) {
  expect(jumps(poses)).toEqual([]);
  expect(closest(poses, boxes)).toBeGreaterThan(-1e-6);
  const inWalls = poses.filter((pose) => {
    const at = { ...pose, steerAngle: 0 };
    return collideCar(grid, at, at).contact;
  });
  expect(inWalls).toEqual([]);
}

describe("round a queue (REQ-051, A-53)", () => {
  it("passes a queue on its lane over the oncoming lane", () => {
    const boxes = line(-1.5, -65, -15);
    const seen = view({ boxes, canSee: north });
    const poses = there(run(driver(), 20, seen));
    expectDriven(poses, boxes);
    expect(distance(last(poses), seen.player)).toBeLessThan(POLICE.catchRange);
  });

  it("drives over the sidewalk when both lanes are taken, between the trees", () => {
    const boxes = [...line(-1.5, -65, -10), ...line(1.5, -65, -10, { heading: Math.PI })];
    const trees = [-60, -40, -20].flatMap((z) => [
      { x: -7.5, z, radius: 0.25 },
      { x: 7.5, z, radius: 0.25 },
    ]);
    const grid = createCarCollisionGrid(
      [wall(-12, -11, -200, 200), wall(11, 12, -200, 200)],
      trees,
    );
    const seen = view({ boxes, canSee: north });
    const poses = there(run(driver({ grid: () => grid }), 40, seen));
    expectDriven(poses, boxes, grid);
    const beside = poses.filter(({ z }) => z > -50 && z < -20);
    expect(beside.length).toBeGreaterThan(0);
    for (const { x } of beside) expect(Math.abs(x)).toBeGreaterThan(3);
    expect(distance(last(poses), seen.player)).toBeLessThan(POLICE.catchRange);
  });

  it("goes round a queue at a red light and across the junction", () => {
    // Southwards at x = -1.5 up to the stop line at z = -30, through the junction and on.
    const points = (x: number, from: number, to: number) =>
      [
        [x, from],
        [x, to],
      ] as const;
    const graph = graphOf([
      lane(points(-1.5, -600, -30), 50, [1], { to: 0 }),
      lane(points(-1.5, -30, -10), 50, [2], { j: 0 }),
      lane(points(-1.5, -10, 600), 50, [], { to: 1 }),
      lane(points(1.5, 600, -10), 50, [4], { to: 0 }),
      lane(points(1.5, -10, -30), 50, [5], { j: 0 }),
      lane(points(1.5, -30, -600), 50, [], { to: 2 }),
    ]);
    // An oncoming car stands beside the queue, so the lane beside is not free for 30 m.
    const boxes = [...line(-1.5, -66, -33), car(1.5, -44, { heading: Math.PI })];
    const player = { x: -1.5, z: 10, heading: 0, speed: 0 };
    const seen = view({ player, boxes, canSee: north });
    const poses = there(run(driver({ graph }), 40, seen));
    expectDriven(poses, boxes);
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange);
  });

  it("does not steer into a row of parked cars when it passes", () => {
    // Parked cars are walls. On the left they leave 2.1 m beside the queue, on the right 4 m.
    const parked = (x: number) =>
      line(x, -90, 10).map(({ z }) => wall(x - 0.9, x + 0.9, z - 2, z + 2));
    const grid = createCarCollisionGrid([...parked(2.4), ...parked(-7.6)]);
    const boxes = line(-1.5, -65, -15);
    const seen = view({ boxes, canSee: north });
    const poses = there(run(driver({ grid: () => grid }), 40, seen));
    expectDriven(poses, boxes, grid);
    expect(distance(last(poses), seen.player)).toBeLessThan(POLICE.catchRange);
  });

  it("gets away from an oncoming car that stops in front of it", () => {
    // The car comes while the police car is beside the queue. It stands 3 m before its bumper.
    const police = driver();
    const queue = line(-1.5, -65, -15);
    const poses: PolicePose[] = [];
    let z = 30;
    for (let i = 0; i < steps(40); i++) {
      const before = poses.at(-1);
      const near = before !== undefined && before.x > 0 && z - before.z < 7.5;
      if (!near && z > -300) z -= 8 / 60;
      const oncoming = car(1.5, z, { heading: Math.PI, speed: near ? 0 : 8 });
      const pose = police.step("chasing", view({ boxes: [...queue, oncoming], canSee: north }));
      if (!pose) continue;
      poses.push(pose);
      // An oncoming car does not steer, so it may touch the police car from the side a little.
      expect(boxGap(bodyOf(pose), oncoming)).toBeGreaterThan(-0.2);
    }
    expectDriven(poses, queue);
    expect(distance(last(poses), view().player)).toBeLessThan(POLICE.catchRange);
  });

  it("touches nobody on the sidewalk", () => {
    const boxes = [...line(-1.5, -65, -10), ...line(1.5, -65, -10, { heading: Math.PI })];
    const grid = createCarCollisionGrid([wall(-9, -8, -200, 200), wall(3, 4, -200, 200)]);
    const people = peopleBoxes([
      { x: -7.4, z: -55 },
      { x: -3.4, z: -38 },
      { x: -7.2, z: -22 },
    ]);
    const seen = view({ boxes, people, canSee: north });
    const poses = there(run(driver({ grid: () => grid }), 40, seen));
    expectDriven(poses, boxes, grid);
    expect(closest(poses, people)).toBeGreaterThan(0);
    expect(distance(last(poses), seen.player)).toBeLessThan(POLICE.catchRange);
  }, 30_000);

  it("waits for a person in its way and does not touch them", () => {
    // Walls on both sides of the lanes leave no way round.
    const grid = createCarCollisionGrid([wall(-4, -3, -200, 200), wall(3, 4, -200, 200)]);
    const people = peopleBoxes([-2.2, -0.7, 0.8, 2.2].map((x) => ({ x, z: -40 })));
    const police = driver({ grid: () => grid });
    const poses = there(run(police, 20, view({ people, canSee: () => true })));
    const south = poses.filter(({ z }) => z < 0);
    expect(south.length).toBeGreaterThan(0);
    for (const { z } of south) expect(z + HALF_LENGTH).toBeLessThan(-40);
    // It drives on once they have gone.
    const end = last(run(police, 20, view()));
    expect(distance(end, view().player)).toBeLessThan(POLICE.catchRange);
  }, 30_000);
});

/** A yard east of the street. Its gate is 5 m wide, from z = -15 to -10. */
const YARD = [
  wall(8, 9, -10, 60),
  wall(8, 9, -60, -15),
  wall(8, 40, 60, 61),
  wall(8, 40, -61, -60),
  wall(40, 41, -61, 61),
];

describe("after the player off the street (REQ-051, A-53)", () => {
  it("finds the way through the gate of a yard", () => {
    const grid = createCarCollisionGrid(YARD);
    const player = { x: 22, z: 5, heading: 0, speed: 0 };
    const seen = view({ player, canSee: north });
    const poses = there(run(driver({ grid: () => grid }), 40, seen));
    expectDriven(poses, [], grid);
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange);
  });

  it("follows a car that turns off and drives over a meadow", () => {
    const police = driver();
    const own = { x: -1.5, z: 0, heading: 0, speed: 0 };
    run(police, 12, view({ player: own, canSee: north }));
    let player = own;
    let pose: PolicePose | undefined;
    for (let i = 0; i < steps(12); i++) {
      const heading = Math.min(Math.PI / 2, i / 60);
      const speed = Math.min(12, i / 15);
      player = {
        x: player.x + (Math.sin(heading) * speed) / 60,
        z: player.z + (Math.cos(heading) * speed) / 60,
        heading,
        speed,
      };
      pose = police.step("chasing", view({ player, canSee: north }));
    }
    expect(player.x).toBeGreaterThan(90);
    expect(distance(pose ?? own, player)).toBeLessThan(20);
  });

  it("turns towards the place where a crossing player will be", () => {
    /** The heading after a second behind a player who crosses 24 m ahead. */
    const headingFor = (speed: number) => {
      const police = driver();
      let pose = last(run(police, 12, view({ canSee: north })));
      const { x, z } = pose;
      for (let i = 0; i < 60; i++) {
        const player = { x: x + i / 15, z: z + 24, heading: Math.PI / 2, speed };
        pose = police.step("chasing", view({ player, canSee: north })) ?? pose;
      }
      return pose.heading;
    };
    // The same places, but the second player says that they stand.
    expect(headingFor(4)).toBeGreaterThan(headingFor(0) + 0.02);
  });

  it.each([
    ["while it searches a way into the yard", 2],
    ["on its way into the yard", 90],
  ])("turns away when the chase ends %s", (_when, after) => {
    const grid = createCarCollisionGrid(YARD);
    const police = driver({ grid: () => grid });
    const player = { x: 30, z: 5, heading: 0, speed: 0 };
    const seen = view({ player, canSee: () => true });
    let pose = last(run(police, 1 / 60, seen));
    // From 45 m on it looks for a way to the player's car itself.
    while (distance(pose, player) >= 44) pose = last(run(police, 1 / 60, seen));
    pose = last(run(police, after / 60, seen));
    const gap = distance(pose, player);
    expect(pose.x).toBeLessThan(8);
    const poses = there(run(police, 20, seen, "leaving"));
    expectDriven([pose, ...poses], [], grid);
    // It rolls on a little while it brakes, but it does not come into the yard.
    expect(Math.min(...poses.map((at) => distance(at, player)))).toBeGreaterThan(gap - 10);
    expect(Math.max(...poses.map(({ x }) => x))).toBeLessThan(8);
    expect(distance(last(poses), player)).toBeGreaterThan(gap + 30);
  });

  it("looks for a new way when the player drives on inside the yard", () => {
    const grid = createCarCollisionGrid(YARD);
    const police = driver({ grid: () => grid });
    const first = { x: 32, z: 14, heading: 0, speed: 0 };
    const seen = view({ player: first, canSee: north });
    let pose = last(run(police, 8, seen));
    // It has just left its lane for the yard when the player drives to another place there.
    while (pose.x < -1) pose = last(run(police, 1 / 60, seen));
    const player = { ...first, x: 20 };
    expect(distance(first, player)).toBeGreaterThan(POLICE.movedOn);
    const poses = there(run(police, 20, view({ player, canSee: north })));
    expectDriven([pose, ...poses], [], grid);
    expect(distance(last(poses), player)).toBeLessThan(POLICE.catchRange);
    // About 10 s. By the first place it would be there only after 14 s.
    const caught = poses.findIndex((at) => distance(at, player) < POLICE.catchRange);
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThan(steps(12));
  }, 30_000);

  it("drives back to the street when the player is gone from the yard", () => {
    const grid = createCarCollisionGrid(YARD);
    const police = driver({ grid: () => grid });
    const yard = { x: 22, z: 5, heading: 0, speed: 0 };
    const inside = there(run(police, 40, view({ player: yard, canSee: north })));
    expect(last(inside).x).toBeGreaterThan(9);
    const player = { x: -1.5, z: 180, heading: 0, speed: 0 };
    const back = there(run(police, 50, view({ player, canSee: () => true })));
    expectDriven([...inside, ...back], [], grid);
    expect(distance(last(back), player)).toBeLessThan(POLICE.catchRange);
  }, 30_000);
});
