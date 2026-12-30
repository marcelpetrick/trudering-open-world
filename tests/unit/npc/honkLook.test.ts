// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-086: people near the vehicle of the player look at it when it honks. Each limit from both sides.
import { describe, expect, it } from "vitest";
import {
  HONK_AGAIN,
  HONK_LOOK,
  HONK_RANGE,
  LOOK_SECONDS,
  createPedestrian,
  noticeHonk,
  pedestrianPose,
  pedestrianState,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { newSplash } from "../../../src/npc/splash";
import { alone } from "./alone";
import { graphOf, town, walkGraph } from "./fixtures";

const DT = 1 / 30;
/** One straight path from (0, 0) east to (100, 0). */
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });

const world = (change: Partial<PedestrianWorld> = {}): PedestrianWorld => ({
  ...{ random: () => 0.9, insideFootprint: () => false, cars: [], pushers: [], boxes: [] },
  ...change,
});
/** Somebody at (50, 0) who walks east on the middle of the path. */
const person = (change: Partial<Pedestrian> = {}): Pedestrian => ({
  ...createPedestrian(1, 0, 50, true, 1.3, 0, 7),
  ...change,
});
function run(one: Pedestrian, seconds: number, given = world()) {
  for (let i = 0; i < Math.round(seconds / DT); i++) stepPedestrians(walk, [one], DT, given);
}

describe("somebody who hears a honk (REQ-086)", () => {
  it("looks at it for 1.2 s and walks on", () => {
    const one = person();
    expect([HONK_RANGE, HONK_LOOK, HONK_AGAIN]).toEqual([12, 1.2, 10]);
    expect(noticeHonk(walk, one, 50, 8, 0, 100)).toBe(true);
    expect(pedestrianState(walk, one)).toBe("look");
    run(one, 1.1);
    expect(pedestrianState(walk, one)).toBe("look");
    // The honk came from +z.
    expect(one.heading).toBeCloseTo(0, 9);
    const { t } = one;
    run(one, 0.2);
    expect(pedestrianState(walk, one)).toBe("walk");
    run(one, 0.5);
    expect(one.t).toBeGreaterThan(t + 0.3);
    expect(one.heading).toBeCloseTo(Math.PI / 2, 6);
  });

  it("turns with a vehicle that drives by", () => {
    const one = person();
    noticeHonk(walk, one, 44, 6, 0, 100);
    run(one, DT, world({ players: [{ x: 44, z: 6 }] }));
    expect(one.heading).toBeCloseTo(-Math.PI / 4, 9);
    run(one, DT, world({ players: [{ x: 56, z: 6 }] }));
    expect(one.heading).toBeCloseTo(Math.PI / 4, 9);
  });

  it.each([
    [11.9, 0, true],
    [12.1, 0, false],
    [7, 9.7, true],
    [7, 9.8, false],
  ])("%s m away and %s m below it: %s", (away, height, looks) => {
    expect(noticeHonk(walk, person(), 50, away, height, 100)).toBe(looks);
  });

  it("does so once in 10 s, however often it honks", () => {
    const one = person();
    expect(noticeHonk(walk, one, 50, 5, 0, 100)).toBe(true);
    run(one, 2);
    expect(noticeHonk(walk, one, 50, 5, 0, 109.9)).toBe(false);
    expect(pedestrianState(walk, one)).toBe("walk");
    expect(noticeHonk(walk, one, 50, 5, 0, 110)).toBe(true);
  });

  it("may do so in the first second of the game", () => {
    expect(noticeHonk(walk, person(), 50, 5, 0, 0)).toBe(true);
  });

  it.each<[string, Partial<Pedestrian>, boolean]>([
    ["rests with the dog", { resting: 2 }, true],
    ["jogs", { jogging: true }, true],
    ["flees", { fleeing: 1 }, false],
    ["scolds", { scolding: 1 }, false],
    ["looks at a crash", { looking: 2 }, false],
    ["greets", { greeting: 1 }, false],
    ["shakes off water", { splash: { ...newSplash("water", 0, 0, 0), begun: true } }, false],
  ])("somebody who %s: %s", (_, change, looks) => {
    const one = person(change);
    const before = { ...one };
    expect(noticeHonk(walk, one, 50, 5, 0, 100)).toBe(looks);
    if (!looks) expect(one).toEqual(before);
  });

  it("nobody stops on a crossing, but who waits at one looks", () => {
    const { walk: block } = walkGraph();
    const crosses = person({ edge: 4, t: 2 });
    const { x, z } = pedestrianPose(block, crosses);
    expect(noticeHonk(block, crosses, x, z + 3, 0, 100)).toBe(false);
    expect(noticeHonk(block, person({ edge: 4, t: 0, waited: 1 }), x, z + 3, 0, 100)).toBe(true);
  });

  it("a crash is more important: they turn to it and stay turned", () => {
    const one = person();
    noticeHonk(walk, one, 50, 5, 0, 100);
    const player = { x: 50, z: 5 };
    run(one, DT, world({ players: [player], crashes: [{ x: 50, z: -9 }] }));
    run(one, LOOK_SECONDS - 0.2, world({ players: [player] }));
    expect(pedestrianState(walk, one)).toBe("look");
    expect(Math.abs(one.heading)).toBeCloseTo(Math.PI, 9);
  });
});

it("the crowd: exactly those near the vehicle look, once (REQ-086)", () => {
  const ring = { min: 60, max: 180, despawn: 2000, target: 200 };
  const npc = createNpcSimulation(town(), { seed: 4, pedestrianRing: ring });
  npc.step(DT, alone({ x: 0, z: 0 }));
  const [one] = npc.pedestrians;
  if (!one) throw new Error("no people");
  const { x, z } = npc.states().pedestrians.find(({ id }) => id === one.id) ?? { x: 0, z: 0 };
  const near = npc
    .states()
    .pedestrians.filter((at) => Math.hypot(at.x - x, at.z - z) <= 12 && at.state !== "cross");
  expect(near.length).toBeGreaterThan(0);
  expect(npc.honk(x, z, 0)).toBe(near.length);
  const looking = npc.states().pedestrians.filter(({ state }) => state === "look");
  expect(looking.map(({ id }) => id)).toEqual(near.map(({ id }) => id));
  expect(npc.honk(x, z, 0)).toBe(0);
  for (let i = 0; i < 40; i++) npc.step(DT, alone({ x, z }));
  expect(npc.states().pedestrians.filter(({ state }) => state === "look")).toEqual([]);
});
