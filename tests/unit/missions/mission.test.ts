// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the timed errand with its checkpoints, on foot and by car.
import { describe, expect, it } from "vitest";
import {
  abortMission,
  acceptMission,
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
const foot = (x: number, z = 0): MissionPlayer => ({ mode: "walk", x, z, speed: 4 });
const car = (x: number, z = 0, kmh = 0): MissionPlayer => ({ mode: "car", x, z, speed: kmh * KMH });
const running = () => acceptMission(offerMission(breadErrand()));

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
    expect(missionTarget(shop.mission)).toEqual({ name: "Home", x: 0, z: 0 });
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
    expect(acceptMission(run)).toBe(run);
    const finished = play(run, [foot(0)]).mission;
    expect(acceptMission(finished)).toBe(finished);
    expect(stepMission(finished, foot(300))).toEqual({ mission: finished });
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
    const target = targetSeconds(600, 0);
    expect(mission).toEqual({
      phase: "finished",
      errand: breadErrand(),
      seconds: 150,
      splits: [100, 150],
      targetSeconds: target,
      points: pointsFor(150, target),
    });
    expect(missionSeconds(mission)).toBe(150);
  });

  /** The target time after a drive of so many metres at 1 m per tick, and then a jump home. */
  const targetAfter = (players: readonly MissionPlayer[]) => {
    const { mission } = play(running(), players);
    if (mission.phase !== "finished") throw new Error("The mission did not finish.");
    return mission.targetSeconds;
  };
  const line = (player: (x: number) => MissionPlayer, from: number, to: number) =>
    Array.from({ length: Math.abs(to - from) + 1 }, (_, i) =>
      player(from + Math.sign(to - from) * i),
    );

  it("sets the target by the metres driven, also after a change from foot to car", () => {
    const drive = (x: number) => car(x, 0, 5);
    expect(targetAfter([...line(foot, 0, 300), ...line(foot, 300, 0)])).toBeCloseTo(215, 9);
    expect(targetAfter([...line(drive, 0, 300), ...line(drive, 300, 0)])).toBeCloseTo(
      // The car stops 10 m before the shop and before home: 590 m driven of 600 m.
      targetSeconds(600, 590),
      9,
    );
    // On foot to the shop, by car home.
    expect(targetAfter([...line(foot, 0, 300), ...line(drive, 300, 0)])).toBeCloseTo(
      targetSeconds(600, 290),
      9,
    );
  });

  it("counts a drive in every direction", () => {
    const drive = Array.from({ length: 11 }, (_, i) => car(500 + 0.6 * i, 500 + 0.8 * i));
    expect(targetAfter([...drive, foot(300), foot(0)])).toBeCloseTo(targetSeconds(600, 10), 9);
  });

  it("does not count a jump, such as a new car at the start, as a drive", () => {
    expect(targetAfter([car(100), car(102), car(104.1), foot(300), foot(0)])).toBeCloseTo(
      targetSeconds(600, 2),
      9,
    );
  });
});
