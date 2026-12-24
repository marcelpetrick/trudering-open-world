// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: a car that was hit steers back to its lane, or gives up after bounded tries.
import { describe, expect, it } from "vitest";
import { startDriveOn, stepDriveOn } from "../../../src/npc/driveOn";
import type { Pose } from "../../../src/npc/graph";
import { graphOf, lane } from "./fixtures";

/** One lane from the origin to z = 200 (heading 0), and one back 3 m beside it. */
const street = graphOf([
  lane(
    [
      [0, 0],
      [0, 200],
    ],
    50,
    [],
    { to: 0 },
  ),
  lane(
    [
      [3, 200],
      [3, 0],
    ],
    50,
    [],
    { to: 1 },
  ),
  lane(
    [
      [0, 200],
      [3, 200],
    ],
    30,
    [],
    { j: 0 },
  ),
]);

/** The same way in pieces of 3 m, as the map has them near crossings. The fifth is in a junction. */
const pieces = graphOf(
  Array.from({ length: 10 }, (_, i) =>
    lane(
      [
        [0, 3 * i],
        [0, 3 * i + 3],
      ],
      50,
      i < 9 ? [i + 1] : [],
      i === 4 ? { j: 0 } : { to: 0 },
    ),
  ),
);

function run(
  start: Pose,
  blocked: (from: Pose, to: Pose) => boolean = () => false,
  graph = street,
) {
  const drive = startDriveOn(graph, start);
  if (!drive) return undefined;
  let step = stepDriveOn(graph, drive, start, 1 / 60, blocked);
  let reversed = false;
  for (let i = 0; i < 6000 && step.state === "driving"; i++) {
    step = stepDriveOn(graph, drive, step.pose, 1 / 60, blocked);
    reversed ||= drive.speed < 0;
  }
  return { ...step, drive, reversed };
}

describe("REQ-068 a hit car drives back to its lane", () => {
  it("joins at once when it stands on the lane, with its place beside the middle", () => {
    const done = run({ x: 0.3, z: 50, heading: 0.1 });
    expect(done).toMatchObject({ state: "joined", s: 50, drive: { lane: 0, gears: 0 } });
    // Left of the lane is positive, as in traffic.ts.
    expect(done?.state === "joined" && done.shift).toBeCloseTo(0.3, 9);
  });

  it("steers back from beside the lane, forwards only", () => {
    const done = run({ x: -2, z: 50, heading: -0.4 });
    expect(done).toMatchObject({ state: "joined", reversed: false });
    expect(done?.pose.z).toBeLessThan(80);
    expect(Math.abs(done?.pose.x ?? 9)).toBeLessThanOrEqual(0.35);
  });

  it("backs up to turn when it stands across the street", () => {
    const done = run({ x: 1.5, z: 60, heading: -Math.PI / 2 });
    expect(done).toMatchObject({ state: "joined", reversed: true });
    expect(done?.drive.seconds).toBeLessThan(25);
  });

  it("takes the lane that suits its direction, and none that is far away or ends", () => {
    expect(startDriveOn(street, { x: 1.5, z: 100, heading: Math.PI })?.lane).toBe(1);
    expect(startDriveOn(street, { x: 1.5, z: 100, heading: 0 })?.lane).toBe(0);
    expect(startDriveOn(street, { x: 30, z: 100, heading: 0 })).toBeUndefined();
    // 13 m before the end of its lane; the other lane has the road.
    expect(startDriveOn(street, { x: 0, z: 187, heading: 0 })?.lane).toBe(1);
  });

  it("drives on over short pieces of a street, also through a junction", () => {
    const done = run({ x: -1.5, z: 4, heading: -0.3 }, undefined, pieces);
    expect(done).toMatchObject({ state: "joined", reversed: false });
    // It started for the piece from z = 3 to 6 and joins the one where it is.
    const at = done?.pose.z ?? 0;
    expect(at).toBeGreaterThan(9);
    expect(done?.drive.lane).toBe(Math.floor(at / 3));
    expect(done?.state === "joined" && done.s).toBeCloseTo(at % 3, 6);
    // 14 m of road must be left over all pieces: the way ends at z = 30.
    expect(startDriveOn(pieces, { x: 0, z: 15.5, heading: 0 })?.lane).toBe(5);
    expect(startDriveOn(pieces, { x: 0, z: 16.5, heading: 0 })).toBeUndefined();
  });

  it("goes round a thing ahead by backing up, and gives up when nothing works", () => {
    const wall = (_from: Pose, { z }: Pose) => z > 52;
    const start = { x: -2.5, z: 50, heading: 0 };
    const round = run(start, (from, to) => wall(from, to) && to.x < -1.5);
    expect(round).toMatchObject({ state: "joined", reversed: true });
    const stuck = run(start, () => true);
    expect(stuck).toMatchObject({ state: "failed", pose: start });
    expect(stuck?.drive.gears).toBe(10);
    // It also gives up after 40 s.
    const drive = startDriveOn(street, start);
    if (!drive) throw new Error("no lane");
    drive.seconds = 40;
    expect(stepDriveOn(street, drive, start, 1 / 60, () => false).state).toBe("failed");
  });
});
