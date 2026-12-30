// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: people who are hit by water shake it off, and those hit by paint look at the mark on
// their clothes. Nobody is hurt, nobody scolds, and nobody gets onto a lane because of it.
import { describe, expect, it } from "vitest";
import {
  armRaise,
  createPedestrian,
  pedestrianMoving,
  pedestrianPose,
  pedestrianState,
  stepPedestrians,
  writeDogHome,
  type Pedestrian,
  type PedestrianEvent,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { handAt } from "../../../src/npc/look";
import type { FenceBetween } from "../../../src/street/fenceBetween";
import { POLISH_SHOUTS, SHOUTS, SHOUT_LINES, SHOUT_SECONDS } from "../../../src/npc/shout";
import { isPolish } from "../../../src/npc/street/startRules";
import {
  ASIDE,
  LANE_ROOM,
  MARK_SECONDS,
  REACT_SECONDS,
  coverOf,
  createLaneRoom,
  isReacting,
  keepsMark,
  newSplash,
  reacts,
  splashLine,
  splashPose,
  splashRow,
  splashWords,
  type SplashLineId,
} from "../../../src/npc/splash";
import type { Load } from "../../../src/throws/flight";
import { graphOf, straight, walkGraph } from "./fixtures";

const DT = 1 / 30;
const RED = 0xe8352e;
const LOADS: readonly Load[] = ["water", "paint"];

describe("the mark of a balloon (REQ-096)", () => {
  it("stays for a minute, and gets smaller in the last five seconds", () => {
    const paint = newSplash("paint", RED, 0, 0);
    expect(MARK_SECONDS).toBe(60);
    expect([coverOf(paint), coverOf(newSplash("water", 0, 0, 0))]).toEqual([0.6, 1]);
    expect(keepsMark(paint, 55)).toBe(true);
    expect(coverOf(paint)).toBe(0.6);
    expect(keepsMark(paint, 2.5)).toBe(true);
    expect(coverOf(paint)).toBeCloseTo(0.3, 9);
    expect(keepsMark(paint, 2.4)).toBe(true);
    expect(keepsMark(paint, 0.1)).toBe(false);
    expect(coverOf(paint)).toBeCloseTo(0, 9);
  });

  it("begins a reaction now, later or never", () => {
    expect(isReacting(undefined)).toBe(false);
    const wet = newSplash("water", 0, 0, 0);
    expect(reacts(wet, 1, "later")).toBe(false);
    expect([wet.begun, wet.react]).toEqual([false, 2.4]);
    expect(reacts(wet, 1, "now")).toBe(true);
    expect(wet.react).toBeCloseTo(1.4, 9);
    expect(reacts(wet, 1.3, "now")).toBe(true);
    expect(reacts(wet, 0.2, "now")).toBe(false);
    expect(wet.react).toBe(0);
    // Who has begun and walks on is done with it; who flees has no time for it at all.
    const walksOn = newSplash("paint", RED, 0, 0);
    expect(reacts(walksOn, 1, "now")).toBe(true);
    expect([reacts(walksOn, 1, "later"), walksOn.react]).toEqual([false, 0]);
    const flees = newSplash("paint", RED, 0, 0);
    expect([reacts(flees, 1, "never"), flees.react]).toEqual([false, 0]);
  });

  it("shakes the body to both sides, five times in a second, with an arm out", () => {
    expect(splashPose(undefined)).toBeUndefined();
    const wet = newSplash("water", 0, 0, 0);
    expect(splashPose(wet)).toBeUndefined();
    const turns: number[] = [];
    for (let i = 0; i < 240; i++) {
      reacts(wet, 0.01, "now");
      const pose = splashPose(wet);
      if (!pose) continue;
      turns.push(pose.turn);
      expect(pose.fold).toBe(0);
      if (i > 40 && i < 200) expect(pose.arm).toBeGreaterThan(0.7);
    }
    expect(Math.max(...turns)).toBeCloseTo(0.35, 2);
    expect(Math.min(...turns)).toBeCloseTo(-0.35, 2);
    const ways = turns.slice(50, 150).map(Math.sign);
    expect(ways.filter((way, i) => i > 0 && way !== ways[i - 1]).length).toBeGreaterThanOrEqual(9);
    // It begins and ends softly.
    expect(Math.abs(turns[0] ?? 1)).toBeLessThan(0.02);
    expect(Math.abs(turns.at(-1) ?? 1)).toBeLessThan(0.02);
    expect(splashPose(wet)).toBeUndefined();
  });

  it("brings a hand to the chest for paint, without a turn", () => {
    const paint = newSplash("paint", RED, 0, 0);
    reacts(paint, 1.5, "now");
    const { turn = 1, arm = 0, fold = 0 } = splashPose(paint) ?? {};
    expect(turn).toBe(0);
    const [side, high, ahead] = handAt(arm, fold);
    // The chest is 0.11 m before the middle, and 0.88 to 1.45 m high.
    expect(Math.abs(side)).toBeLessThan(0.12);
    expect(high).toBeGreaterThan(1.15);
    expect(high).toBeLessThan(1.35);
    expect(ahead).toBeGreaterThan(0.14);
    expect(ahead).toBeLessThan(0.25);
  });
});

describe("what they say (REQ-096)", () => {
  it("is startled and never a scolding, and has a bubble and a subtitle", () => {
    const scolding = ["Pass doch auf!", "Spinnst du?", "Geht's noch?", "Führerschein?!"];
    const heard = new Set<SplashLineId>();
    for (const load of LOADS)
      for (let id = 1; id <= 60; id++)
        for (let count = 1; count <= 4; count++) {
          const line = splashLine(load, id, count);
          heard.add(line);
          const words = splashWords(line);
          expect(scolding).not.toContain(words);
          expect(SHOUTS[splashRow(line)]).toBe(words);
          const language: readonly string[] = isPolish(id) ? POLISH_SHOUTS : SHOUT_LINES;
          expect(language).toContain(words);
          // Not the same line twice in a row.
          expect(splashLine(load, id, count + 1)).not.toBe(line);
        }
    expect([...heard].sort()).toEqual([
      ...["splash.bruh", "splash.crazy", "splash.dude", "splash.ej", "splash.halo"],
      ...["splash.ojej", "splash.sheesh", "splash.whoops"],
    ]);
  });
});

describe("the room beside the lanes", () => {
  it("is the distance to the nearest lane, up to 1.8 m", () => {
    // One lane from (0, 0) to (0, -400).
    const room = createLaneRoom(straight().lanes);
    expect(LANE_ROOM).toBe(1.8);
    expect([room(0, -10), room(1, -10), room(-1.7, -10)]).toEqual([0, 1, 1.7]);
    expect([room(1.8, -10), room(50, -10), room(0, -500), room(0, 50)]).toEqual(
      Array(4).fill(LANE_ROOM),
    );
    // Beyond its end.
    expect(room(0, 1)).toBeCloseTo(1, 9);
    expect(createLaneRoom([])(0, 0)).toBe(LANE_ROOM);
  });
});

/** One straight path from (0, 0) to (100, 0). */
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });
const world = (change: Partial<PedestrianWorld> = {}): PedestrianWorld => ({
  random: () => 0.5,
  insideFootprint: () => false,
  cars: [],
  pushers: [],
  boxes: [],
  ...change,
});
const person = (change: Partial<Pedestrian> = {}, t = 50) => ({
  ...createPedestrian(1, 0, t, true, 1.2, 0, 0),
  heading: Math.PI / 2,
  ...change,
});

/** Hits somebody with a balloon that bursts at this place beside them. */
function hit(someone: Pedestrian, load: Load, dx: number, dz: number, paths = walk) {
  const { x, z } = pedestrianPose(paths, someone);
  someone.splash = newSplash(load, RED, x + dx, z + dz);
}

/** Steps one person; returns how long (s) they reacted. */
function run(someone: Pedestrian, seconds: number, given = world(), paths = walk) {
  let reacting = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepPedestrians(paths, [someone], DT, given);
    if (pedestrianState(paths, someone) === "splashed") reacting += DT;
  }
  return reacting;
}

describe("a walker who is hit (REQ-096)", () => {
  it.each(LOADS)("stands for the time of the reaction and then walks on: %s", (load) => {
    const someone = person();
    const events: PedestrianEvent[] = [];
    const given = world({ onEvent: (event) => events.push(event) });
    hit(someone, load, 0, 1);
    const { t } = someone;
    const seconds = REACT_SECONDS[load];
    expect([REACT_SECONDS.water, REACT_SECONDS.paint]).toEqual([2.4, 3]);
    expect(run(someone, seconds - 2 * DT, given)).toBeCloseTo(seconds - 2 * DT, 6);
    expect(someone.t).toBe(t);
    expect([pedestrianMoving(someone), armRaise(someone)]).toEqual([false, 0]);
    expect(events).toEqual([{ kind: "splash", id: 1 }]);
    run(someone, 1, given);
    expect(pedestrianState(walk, someone)).toBe("walk");
    expect(someone.t).toBeGreaterThan(t + 0.8);
    // Once is enough; the mark is still there.
    expect(run(someone, 3, given)).toBe(0);
    expect(events).toHaveLength(1);
    expect(someone.splash).toBeDefined();
  });

  it("says a line in a bubble", () => {
    const someone = person();
    hit(someone, "paint", 0, 1);
    run(someone, DT);
    expect(someone.line).toBe(splashRow(splashLine("paint", 1, 1)));
    expect(someone.shouting).toBe(SHOUT_SECONDS);
    run(someone, SHOUT_SECONDS + DT);
    expect(someone.shouting).toBe(0);
  });

  it("steps half a metre away from the burst, and back to the path as they walk on", () => {
    const from = (dx: number, dz: number) => {
      const someone = person();
      hit(someone, "water", dx, dz);
      run(someone, 1);
      const { x, z } = pedestrianPose(walk, someone);
      return [x - 50, z] as const;
    };
    const near = (value: number) => expect.closeTo(value, 2) as number;
    expect(ASIDE).toBe(0.5);
    expect(from(0, 1)).toEqual([near(0), near(-0.5)]);
    expect(from(0, -2)).toEqual([near(0), near(0.5)]);
    expect(from(-1, 0)).toEqual([near(0.5), near(0)]);
    // A balloon right on the head: to their right.
    expect(from(0, 0)).toEqual([near(0), near(0.5)]);
    const someone = person();
    hit(someone, "water", 0, 1);
    run(someone, 8);
    expect(Math.abs(pedestrianPose(walk, someone).z)).toBeLessThan(0.02);
  });

  it("does not step into a house, onto a lane or nearer to one", () => {
    const after = (change: Partial<PedestrianWorld>, dz = 1) => {
      const someone = person();
      hit(someone, "water", 0, dz);
      run(someone, 1, world(change));
      const { x, z } = pedestrianPose(walk, someone);
      return [Math.round((x - 50) * 100) / 100, Math.round(z * 100) / 100 + 0];
    };
    // The burst is south of them (+z), so they would go north: a house, or a lane, is there.
    expect(after({ insideFootprint: (_, z) => z < -0.3 })).toEqual([0.5, 0]);
    expect(after({ laneRoom: (_, z) => Math.min(1.8, 1.9 + z) })).toEqual([0.5, 0]);
    // Where the way ahead is shut, too, they go back.
    const shut = (x: number, z: number) => z < -0.3 || x > 50.3;
    expect(after({ insideFootprint: shut })).toEqual([-0.5, 0]);
    // 1.8 m from the middle of a lane is far enough.
    expect(after({ laneRoom: (_, z) => Math.min(1.8, 2.3 + z) })).toEqual([0, -0.5]);
    // Between a house and a lane, and at both ends too, they stay where they are.
    expect(after({ laneRoom: (x, z) => (x === 50 && z === 0 ? 1 : 0.9) })).toEqual([0, 0]);
  });

  it("does not step to somebody else, who would have to make room", () => {
    const other = createPedestrian(3, 0, 50, true, 0, -0.9, 0);
    const someone = person();
    hit(someone, "water", 0, 1);
    for (let i = 0; i < 30; i++) stepPedestrians(walk, [other, someone], DT, world());
    expect(pedestrianPose(walk, other).z).toBeCloseTo(-0.9, 6);
    const { x, z } = pedestrianPose(walk, someone);
    expect([x - 50, z]).toEqual([expect.closeTo(0.5, 2), expect.closeTo(0, 2)]);
  });

  it("with a dog does not step through a hedge, and neither does the dog get onto a lane", () => {
    const after = (dog: 0 | 1, change: Partial<PedestrianWorld>) => {
      const someone = person({ dog });
      hit(someone, "water", 0, 1);
      run(someone, 1, world(change));
      return Math.round(pedestrianPose(walk, someone).z * 100) / 100 + 0;
    };
    const hedge: FenceBetween = (...[, az, , bz, , only]) =>
      only !== "fence" && az > -0.2 !== bz > -0.2;
    const fence: FenceBetween = (...[, az, , bz]) => az > -0.2 !== bz > -0.2;
    expect([after(0, { fenceBetween: hedge }), after(1, { fenceBetween: hedge })]).toEqual([
      ...[-0.5, 0],
    ]);
    // A fence stops everybody (CR-09).
    expect([after(0, { fenceBetween: fence }), after(1, { fenceBetween: fence })]).toEqual([0, 0]);
    // The dog is 0.45 m to the left of its walker, north of them.
    const home = { x: 0, z: 0 };
    writeDogHome(walk, person({ dog: 1 }), home);
    expect(home.z).toBeCloseTo(-0.45, 6);
    const laneRoom = (_: number, z: number) => Math.min(1.8, 2.4 + z);
    expect([after(0, { laneRoom }), after(1, { laneRoom })]).toEqual([-0.5, 0]);
  });

  it("with a dog that sniffs goes on with the pause after it", () => {
    const someone = person({ dog: 1, resting: 3 });
    hit(someone, "water", 0, 1);
    expect(run(someone, 2.3)).toBeCloseTo(2.3, 6);
    expect(someone.resting).toBe(3);
    run(someone, 0.2);
    expect(pedestrianState(walk, someone)).toBe("pause");
  });

  it("on a crossing first gets to the other side", () => {
    const { walk: block } = walkGraph();
    // Edge 4 is the crossing from (40, 0) to (40, -10), and then the path goes on.
    const someone = { ...createPedestrian(1, 4, 4, true, 1.2, 0, 0) };
    hit(someone, "water", 1, 0, block);
    expect(run(someone, 4.9, world(), block)).toBe(0);
    expect(pedestrianState(block, someone)).toBe("cross");
    expect(run(someone, 0.5, world(), block)).toBeGreaterThan(0.3);
    expect(block.edges[someone.edge]?.crossing).toBe(false);
    // Who waits for the cars stands already, and waits on after it.
    const waits = { ...createPedestrian(1, 4, 0, true, 1.2, 0, 0), waited: 1 };
    hit(waits, "water", 1, 0, block);
    const cars = [{ x: 40, z: -5, speed: 10 }];
    expect(run(waits, 2.3, world({ cars }), block)).toBeCloseTo(2.3, 6);
    expect([waits.t, waits.waited]).toEqual([0, 1]);
    run(waits, 0.2, world({ cars }), block);
    expect(pedestrianState(block, waits)).toBe("wait");
  });

  it("who jumps aside goes on doing that, and only has the mark", () => {
    const playerCar = { x: 49.5, z: -5, heading: 0, speed: 10 };
    const someone = person();
    run(someone, DT, world({ playerCars: [playerCar] }));
    expect(pedestrianState(walk, someone)).toBe("flee");
    const line = someone.line;
    hit(someone, "paint", 0, 1);
    expect(run(someone, 6)).toBe(0);
    expect([someone.line, someone.splash?.react]).toEqual([line, 0]);
    // A car also ends a reaction: nobody shakes before it (REQ-031).
    const other = person();
    hit(other, "water", 0, 1);
    expect(run(other, 1)).toBeCloseTo(1, 6);
    run(other, DT, world({ playerCars: [playerCar] }));
    expect(pedestrianState(walk, other)).toBe("flee");
    run(other, 0.4);
    expect(Math.abs(pedestrianPose(walk, other).x - 49.5)).toBeGreaterThan(2);
    expect(run(other, 4)).toBe(0);
  });

  it("does not look at a crash or greet somebody meanwhile", () => {
    const someone = person({ looking: 2, greeting: 1 });
    hit(someone, "water", 0, 1);
    const events: PedestrianEvent[] = [];
    const walker = { x: 50, z: 1.5 };
    const crashes = [{ x: 45, z: 0 }];
    const given = world({ walkers: [walker], crashes, onEvent: (event) => events.push(event) });
    run(someone, 1, given);
    expect(events).toEqual([{ kind: "splash", id: 1 }]);
    expect([someone.looking, someone.greeting]).toEqual([0, 0]);
  });
});
