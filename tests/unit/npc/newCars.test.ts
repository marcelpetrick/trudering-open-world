// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026: a new car stands on nobody. Where somebody is in its place it comes a few metres before or
// behind them on the same lane, so the street stays as full.
import { describe, expect, it } from "vitest";
import type { Dog } from "../../../src/npc/dogWalkers";
import { createNpcSimulation, type Guest } from "../../../src/npc/simulation";
import { SLOT_METRES, type Ring } from "../../../src/npc/spawn";
import { alone } from "./alone";
import { graphOf, lane, straight } from "./fixtures";

/** So short that no car has moved when the test looks. */
const MOMENT = 1e-6;
const RING: Ring = { min: 60, max: 180, despawn: 200, target: 10 };
const NOBODY: Ring = { ...RING, target: 0 };
/** Beside a street to the north, 400 m along it. */
const ASIDE = { x: 100, z: -400 };

/** Somebody so far (m) along the street. */
const standing = (along: number, aside = 0): Guest => ({
  ...{ id: 7000 + along, x: aside, z: -along, heading: 0 },
  ...{ pace: 0, phase: 0, look: 1, arm: 0 },
});
/** One at each of these distances (m) from every place for a car. */
const atEach = (...from: number[]) =>
  Array.from({ length: 54 }, (_, k) => k * SLOT_METRES).flatMap((at) =>
    from.map((by) => standing(at + by)),
  );

interface Scene {
  readonly length?: number;
  readonly place?: { readonly x: number; readonly z: number };
  readonly seed?: number;
}

/** How far (m) along the street the cars are that come at once. */
function firstCars(
  guests: readonly Guest[],
  { length = 800, place = ASIDE, seed = 1 }: Scene = {},
) {
  const npc = createNpcSimulation(straight(length), {
    seed,
    carRing: RING,
    pedestrianRing: NOBODY,
  });
  npc.step(MOMENT, alone({ ...place, guests }));
  return npc.cars.map(({ s }) => Math.round(s * 100) / 100);
}
const offSlots = (cars: readonly number[]) => [...new Set(cars.map((s) => s % SLOT_METRES))];

describe("a new car and somebody in its place (REQ-026)", () => {
  it("comes 3 m farther on, or 3 m before, and as many cars come", () => {
    const free = firstCars([]);
    expect(free.length).toBeGreaterThan(4);
    expect(offSlots(free)).toEqual([0]);
    expect(firstCars(atEach(0))).toEqual(free.map((s) => s + 3));
    expect(firstCars(atEach(0, 3))).toEqual(free.map((s) => s - 3));
    const farther = firstCars(atEach(0, 3, -3));
    expect(farther).toHaveLength(free.length);
    expect(farther[0]).toBe((free[0] as number) + 6);
    expect(firstCars(atEach(0, 3, -3, 6))[0]).toBe((free[0] as number) - 6);
  });

  it("does not come where people stand all along the street", () => {
    expect(firstCars(atEach(0, 3, 6, 9, 12))).toEqual([]);
  });

  it("minds only who is within its outline and 20 cm", () => {
    // Half of the widest car is 0.95 m, the body of a person 0.3 m.
    const beside = (aside: number) => atEach(0).map((one) => ({ ...one, x: aside }));
    expect(offSlots(firstCars(beside(1.44)))).toEqual([3]);
    expect(offSlots(firstCars(beside(1.46)))).toEqual([0]);
  });

  it("stays on its lane, with 15 m to its end, and 60 m from the player", () => {
    const all = (scene: Scene, ...from: number[]) =>
      Array.from({ length: 8 }, (_, seed) =>
        firstCars(atEach(0, ...from), { ...scene, seed }),
      ).flat();
    // At the last place, 780 m, 3 m farther on would leave only 14 m.
    expect(Math.max(...all({ length: 797, place: { x: 100, z: -780 } }))).toBe(777);
    // The first place has nothing behind it.
    expect(Math.min(...all({ place: { x: 100, z: 0 } }, 3))).toBe(6);
    // The place at 300 m is 61 m from this player.
    const near = all({ place: { x: 0, z: -361 } });
    expect(near).toContain(297);
    expect(Math.min(...near.map((s) => Math.abs(s - 361)))).toBeGreaterThanOrEqual(60);
  });

  it("does not come into view for it", () => {
    const npc = createNpcSimulation(straight(800), {
      seed: 1,
      carRing: { ...RING, target: 1 },
      pedestrianRing: NOBODY,
    });
    const view = { ...ASIDE, guests: atEach(0) };
    npc.step(MOMENT, alone(view));
    const [first] = npc.cars.map(({ id }) => id);
    npc.want({ people: 0, cars: 6 }, true);
    // The player sees all that is 1 to 7 m farther on than a place for a car.
    const canSeeCar = (_: number, z: number) => -z % SLOT_METRES > 1 && -z % SLOT_METRES < 7;
    const came = new Map(npc.cars.map(({ id }) => [id, 0]));
    for (let i = 0; i < 6; i++) {
      npc.step(0.25 - MOMENT, alone({ ...view, canSeeCar }));
      // The check for new cars comes in this short step.
      npc.step(2 * MOMENT, alone({ ...view, canSeeCar }));
      for (const { id, s } of npc.cars) if (!came.has(id)) came.set(id, s % SLOT_METRES);
    }
    came.delete(first as number);
    expect(came.size).toBeGreaterThan(1);
    expect(Math.min(...came.values())).toBeGreaterThan(8);
  });

  /**
   * Where new cars come when people of the crowd are at the places for cars, so far (m) beside the middle
   * of the lane, with a dog or not.
   */
  const besideCrowd = (side: number, dog: Dog) => {
    const street = lane(
      [
        [0, 0],
        [0, -800],
      ],
      50,
      [],
      { to: 0 },
    );
    const graph = graphOf([street], { xz: [0, 0, 0, -8000], e: [0, 1, 0] });
    const npc = createNpcSimulation(graph, {
      seed: 1,
      carRing: { ...RING, max: 120 },
      pedestrianRing: NOBODY,
    });
    for (let at = 330; at <= 480; at += SLOT_METRES) npc.adopt(standing(at), 0, at, true);
    for (const person of npc.pedestrians) Object.assign(person, { side, dog, pushX: 0, pushZ: 0 });
    npc.step(MOMENT, alone(ASIDE));
    expect(npc.cars.length).toBeGreaterThan(1);
    return offSlots(npc.cars.map(({ s }) => Math.round(s * 100) / 100));
  };

  it("minds the people of the crowd, too", () => {
    expect(besideCrowd(0.45, 0)).toEqual([3]);
  });

  it("minds a dog whose walker stands beside its place (REQ-087)", () => {
    // The dog is 0.45 m to the left of the walker, on the side of the lane. Its body is 0.25 m, so with
    // the 20 cm it needs 1.4 m to the middle of the lane, and the walker needs 1.45 m.
    expect(besideCrowd(1.84, 0)).toEqual([0]);
    expect(besideCrowd(1.84, 2)).toEqual([3]);
    expect(besideCrowd(1.86, 2)).toEqual([0]);
  });
});
