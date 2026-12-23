// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051, A-53: the police car drives round a player on foot and their picnic, also when it
// drives off after the catch. The rules (patrol.ts) and the real driver run together.
import { describe, expect, it } from "vitest";
import { boxGap, type Box } from "../../../src/npc/collision";
import { HALF_LENGTH, HALF_WIDTH, type PolicePose } from "../../../src/police/drive";
import { createPatrol, type PatrolView } from "../../../src/police/patrol";
import { POLICE, steps } from "../../../src/police/rules";
import { graphOf, lane } from "../npc/fixtures";
import { car, distance, driver, jumps } from "./street";

/** A one-way street southwards from z = -600 to 600. */
const oneWay = graphOf([
  lane(
    [
      [-1.5, -600],
      [-1.5, 600],
    ],
    50,
    [],
    { to: 0 },
  ),
]);
const PLAYER_CAR = { x: -1.5, z: 0, heading: 0, speed: 0 };
const personAt = ({ x, z }: { x: number; z: number }) =>
  car(x, z, { halfLength: 0.25, halfWidth: 0.25 });
const gapTo = (pose: PolicePose, body: Box) =>
  boxGap({ ...pose, halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH }, body);

/** A chase of a car on the street, up to the step in which the police car drives off. */
function untilLeaving() {
  const patrol = createPatrol(driver({ graph: oneWay }), () => true);
  const view: PatrolView = {
    driving: true,
    afoot: false,
    player: PLAYER_CAR,
    blanket: undefined,
    boxes: () => [],
    people: () => [],
    traffic: () => [],
    canSee: () => true,
  };
  for (const id of [1, 2, 3, 4]) patrol.hit("traffic", id, true);
  for (let i = 0; i < steps(60) && patrol.phase !== "leaving"; i++) patrol.step(view);
  const { pose } = patrol;
  if (patrol.phase !== "leaving" || !pose) throw new Error("no police car drives off");
  return { patrol, view, pose };
}

/** Lets the police car drive off; the poses until it is gone. */
function driveOff({ patrol, view }: ReturnType<typeof untilLeaving>, changes: Partial<PatrolView>) {
  const poses: PolicePose[] = [];
  for (let i = 0; i < steps(POLICE.leaveTime); i++) {
    patrol.step({ ...view, driving: false, afoot: true, ...changes });
    if (!patrol.pose) return poses;
    poses.push(patrol.pose);
  }
  throw new Error("the police car stays");
}

/** On the only lane, some metres south of the player's car: the police car leaves this way. */
const onItsWay = (metres: number) => ({ ...PLAYER_CAR, z: metres });

describe("a player on foot (REQ-051, A-53)", () => {
  it("is not touched by the police car that drives off, and it gets away", () => {
    for (const metres of [0, 4, 15, 30]) {
      const player = onItsWay(metres);
      const poses = driveOff(untilLeaving(), { player });
      const gap = Math.min(...poses.map((pose) => gapTo(pose, personAt(player))));
      expect({ metres, touched: gap <= 0, jumps: jumps(poses) }).toEqual({
        metres,
        touched: false,
        jumps: [],
      });
      expect(Math.max(...poses.map((pose) => distance(pose, player)))).toBeGreaterThan(59);
    }
  });

  it("keeps the picnic whole, although they sit beside its middle", () => {
    const middle = onItsWay(15);
    const blanket = car(middle.x, middle.z, { halfLength: 0.8, halfWidth: 0.8 });
    const player = { ...middle, x: middle.x + 1.2 };
    const poses = driveOff(untilLeaving(), { player, blanket });
    expect(Math.min(...poses.map((pose) => gapTo(pose, blanket)))).toBeGreaterThan(0);
    expect(Math.max(...poses.map((pose) => distance(pose, player)))).toBeGreaterThan(59);
  });

  it("is still caught: the police car stops in front of them", () => {
    const patrol = createPatrol(driver(), () => true);
    for (const id of [1, 2, 3, 4]) patrol.hit("traffic", id, true);
    const { view } = untilLeaving();
    let least = Infinity;
    for (let i = 0; i < steps(40) && patrol.phase === "chasing"; i++) {
      patrol.step({ ...view, driving: false, afoot: true, player: PLAYER_CAR });
      if (patrol.pose) least = Math.min(least, gapTo(patrol.pose, personAt(PLAYER_CAR)));
    }
    expect(patrol.phase).toBe("caught");
    expect(least).toBeGreaterThan(1);
  });

  it("is not in the way while they sit in the airplane", () => {
    // The place where they took off is empty.
    const player = onItsWay(15);
    const poses = driveOff(untilLeaving(), { player, afoot: false });
    expect(Math.min(...poses.map((pose) => gapTo(pose, personAt(player))))).toBeLessThan(0);
  });
});
