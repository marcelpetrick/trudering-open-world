// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the timed errand with its checkpoints, on foot and by car.
import { describe, expect, it } from "vitest";
import {
  abortMission,
  acceptMission,
  canAccept,
  missionSeconds,
  missionTarget,
  offerMission,
  stepMission,
  type Mission,
  type MissionPlayer,
} from "../../../src/missions/mission";
import { pointsFor, targetSeconds } from "../../../src/missions/score";
import { breadErrand } from "./fixtures";

const KMH = 1 / 3.6;
const foot = (x: number, z = 0): MissionPlayer => ({ mode: "walk", pogo: false, x, z, speed: 4 });
const stick = (x: number, z = 0): MissionPlayer => ({ ...foot(x, z), pogo: true });
const car = (x: number, z = 0, kmh = 0): MissionPlayer => ({
  mode: "car",
  pogo: false,
  x,
  z,
  speed: kmh * KMH,
});
const running = (player = foot(0)) => acceptMission(offerMission(breadErrand()), player);

/** Steps a mission along the players, one per 60 Hz tick; collects the events. */
function play(mission: Mission, players: readonly MissionPlayer[]) {
  const events: string[] = [];
  let now = mission;
  for (const player of players) {
    const { mission: next, event } = stepMission(now, player);
    if (event) events.push(event);
    now = next;
  }
  return { mission: now, events };
}
const repeat = (player: MissionPlayer, ticks: number) => Array<MissionPlayer>(ticks).fill(player);

describe("the phases of a mission", () => {
  it("is offered first, and its clock stands still", () => {
    const offered = offerMission(breadErrand());
    expect(offered).toEqual({ phase: "offered", errand: breadErrand() });
    expect(stepMission(offered, foot(300))).toEqual({ mission: offered });
    expect(missionSeconds(offered)).toBe(0);
    expect(missionTarget(offered)).toEqual({ name: "Shop", x: 300, z: 0 });
  });

  it("runs once accepted, towards the shop and then towards home", () => {
    const start = running();
    expect(start.phase).toBe("running");
    expect(missionTarget(start)).toEqual({ name: "Shop", x: 300, z: 0 });
    const shop = play(start, [foot(300)]);
    expect(shop.events).toEqual(["checkpoint"]);
    expect(missionTarget(shop.mission)).toEqual({ kind: "home", name: "Home", x: 0, z: 0 });
    const home = play(shop.mission, [foot(0)]);
    expect(home.events).toEqual(["finished"]);
    expect(home.mission.phase).toBe("finished");
    expect(missionTarget(home.mission)).toBeUndefined();
  });

  it("counts home only after the shop", () => {
    const { mission, events } = play(running(), repeat(foot(0), 60));
    expect(events).toEqual([]);
    expect(mission.phase).toBe("running");
  });

  it("can be declined or given up, but not after the end", () => {
    const declined = abortMission(offerMission(breadErrand()));
    expect(declined).toEqual({ phase: "aborted", errand: breadErrand(), seconds: 0 });
    const half = play(running(), repeat(foot(150), 90)).mission;
    const aborted = abortMission(half);
    expect(aborted).toEqual({ phase: "aborted", errand: breadErrand(), seconds: 1.5 });
    expect(missionTarget(aborted)).toBeUndefined();
    expect(missionSeconds(aborted)).toBe(1.5);
    expect(stepMission(aborted, foot(300))).toEqual({ mission: aborted });
    expect(abortMission(aborted)).toBe(aborted);
    const finished = play(running(), [foot(300), foot(0)]).mission;
    expect(abortMission(finished)).toBe(finished);
  });

  it("starts only from an offer", () => {
    const run = play(running(), [foot(300)]).mission;
    expect(acceptMission(run, foot(0))).toBe(run);
    expect(canAccept(run, foot(0))).toBe(false);
    const finished = play(run, [foot(0)]).mission;
    expect(acceptMission(finished, foot(0))).toBe(finished);
    expect(stepMission(finished, foot(300))).toEqual({ mission: finished });
  });
});

describe("the start", () => {
  it.each([
    ["on foot at 6 m", foot(6), true],
    ["on foot at 6.01 m", foot(6.01), false],
    ["on foot 6 m to the side", foot(0, -6), true],
    ["at the shop", foot(300), false],
    ["in the car at 10 m", car(10), true],
    ["in the car at 10.01 m", car(10.01), false],
    ["in the car at 9.9 km/h", car(0, 0, 9.9), true],
    ["in the car at 10 km/h", car(0, 0, 10), false],
    ["in the fly view", { ...foot(0), mode: "fly" as const }, false],
  ])("starts the clock %s: %#", (_name, player, starts) => {
    const offered = offerMission(breadErrand());
    expect(canAccept(offered, player)).toBe(starts);
    const mission = acceptMission(offered, player);
    if (starts) expect(mission.phase).toBe("running");
    else expect(mission).toBe(offered);
  });

  it("is the start of the errand, not its last checkpoint", () => {
    // The task of a pedestrian ends at the school.
    const errand = { ...breadErrand(), start: { x: 50, z: 20 } };
    expect(canAccept(offerMission(errand), foot(50, 20))).toBe(true);
    expect(canAccept(offerMission(errand), foot(0))).toBe(false);
  });
});

describe("a checkpoint", () => {
  it.each([
    ["on foot at 6 m", foot(306), true],
    ["on foot at 6.01 m", foot(306.01), false],
    ["on foot 6 m to the side", foot(300, -6), true],
    ["on foot at any speed", { ...foot(300), speed: 50 }, true],
    ["in the car at 10 m", car(310), true],
    ["in the car at 10.01 m", car(310.01), false],
    ["in the car at 9.9 km/h", car(300, 0, 9.9), true],
    ["in the car at 10 km/h", car(300, 0, 10), false],
    ["in the car reversing at 9.9 km/h", car(300, 0, -9.9), true],
    ["in the car reversing at 10 km/h", car(300, 0, -10), false],
    ["in the fly view", { ...foot(300), mode: "fly" as const, speed: 0 }, false],
  ])("counts %s: %#", (_name, player, counts) => {
    expect(play(running(), [player]).events).toEqual(counts ? ["checkpoint"] : []);
  });
});

describe("the clock and the result", () => {
  it("counts game time in steps of 1/60 s, without drift", () => {
    const { mission } = play(running(), repeat(foot(100), 3600));
    expect(missionSeconds(mission)).toBe(60);
  });

  it("keeps the time of each checkpoint and gives the points of the whole errand", () => {
    const there = [...repeat(foot(100), 5999), foot(300)];
    const back = [...repeat(foot(100), 2999), foot(0)];
    const { mission, events } = play(running(), [...there, ...back]);
    expect(events).toEqual(["checkpoint", "finished"]);
    // Every move here is a jump of more than 2 m, so there is no target and there are no points.
    const target = targetSeconds(breadErrand(), {
      footMetres: 0,
      pogoMetres: 0,
      carMetres: 0,
    });
    expect(target).toBe(0);
    expect(mission).toEqual({
      phase: "finished",
      errand: breadErrand(),
      seconds: 150,
      splits: [100, 150],
      targetSeconds: target,
      points: 0,
    });
    expect(missionSeconds(mission)).toBe(150);
  });

  /** The result after a way of 1 m per tick. */
  const finish = (players: readonly MissionPlayer[], start?: MissionPlayer) => {
    const { mission } = play(running(start), players);
    if (mission.phase !== "finished") throw new Error("The mission did not finish.");
    return mission;
  };
  const line = (player: (x: number) => MissionPlayer, from: number, to: number) =>
    Array.from({ length: Math.abs(to - from) + 1 }, (_, i) =>
      player(from + Math.sign(to - from) * i),
    );
  const drive = (x: number) => car(x, 0, 5);
  const target = (footMetres: number, carMetres: number, pogoMetres = 0) =>
    targetSeconds(breadErrand(), { footMetres, pogoMetres, carMetres });

  it("sets the target by the metres moved on foot and in the car", () => {
    // A checkpoint counts 6 m before the shop and before home on foot, and 10 m in the car.
    const run = finish([...line(foot, 0, 300), ...line(foot, 300, 0)]);
    expect(run.targetSeconds).toBeCloseTo(target(594, 0), 9);
    expect(run.points).toBe(pointsFor(run.seconds, target(594, 0)));
    const driven = finish([...line(drive, 0, 300), ...line(drive, 300, 0)], drive(0));
    expect(driven.targetSeconds).toBeCloseTo(target(0, 590), 9);
  });

  it("counts both after a change from foot to car", () => {
    const both = finish([...line(foot, 0, 300), ...line(drive, 300, 0)]);
    expect(both.targetSeconds).toBeCloseTo(target(300, 290), 9);
  });

  it("counts the metres on the pogo stick on their own", () => {
    const hopped = finish([...line(stick, 0, 300), ...line(stick, 300, 0)], stick(0));
    expect(hopped.targetSeconds).toBeCloseTo(target(0, 0, 594), 9);
    expect(hopped.points).toBe(pointsFor(hopped.seconds, target(0, 0, 594)));
    // On the stick to the shop and on foot back home.
    const both = finish([...line(stick, 0, 300), ...line(foot, 300, 0)], stick(0));
    expect(both.targetSeconds).toBeCloseTo(target(294, 0, 300), 9);
  });

  it("does not count the stick in the car or in the fly view", () => {
    const inCar = (x: number) => ({ ...drive(x), pogo: true });
    const driven = finish([...line(inCar, 0, 300), ...line(inCar, 300, 0)], inCar(0));
    expect(driven.targetSeconds).toBeCloseTo(target(0, 590), 9);
    const fly = (x: number): MissionPlayer => ({ ...stick(x), mode: "fly" });
    expect(finish([fly(100), fly(101), fly(102), foot(300), foot(0)]).targetSeconds).toBe(0);
  });

  it("counts a move in every direction", () => {
    const aside = (player: typeof foot) =>
      Array.from({ length: 11 }, (_, i) => player(500 + 0.6 * i, 500 + 0.8 * i));
    expect(finish([...aside(car), foot(300), foot(0)]).targetSeconds).toBeCloseTo(target(0, 10), 9);
    expect(finish([...aside(foot), foot(300), foot(0)]).targetSeconds).toBeCloseTo(
      target(10, 0),
      9,
    );
  });

  it("counts from the spot where the player accepts", () => {
    expect(finish([foot(1), foot(300), foot(0)]).targetSeconds).toBeCloseTo(target(1, 0), 9);
  });

  it("does not count a jump, such as a new car at the start", () => {
    const jump = finish([car(100), car(102), car(104.1), foot(300), foot(0)]);
    expect(jump.targetSeconds).toBeCloseTo(target(0, 2), 9);
    const onFoot = finish([foot(100), foot(102), foot(104.1), foot(300), foot(0)]);
    expect(onFoot.targetSeconds).toBeCloseTo(target(2, 0), 9);
  });

  it("does not count the step into or out of the car, or a flight", () => {
    const fly = (x: number): MissionPlayer => ({ ...foot(x), mode: "fly", speed: 0 });
    const steps = [car(100), foot(101), car(102), fly(103), fly(104), foot(300), foot(0)];
    expect(finish(steps).targetSeconds).toBe(0);
  });
});
