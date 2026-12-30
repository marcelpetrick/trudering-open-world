// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-087: the people with a dog in the simulation: how many, the same crowd as without dogs, and what
// the traffic sees of a dog.
import { describe, expect, it } from "vitest";
import { dogOf, dogPlaces } from "../../../src/npc/dogWalkers";
import { pedestrianPose, writeDogHome, type Pedestrian } from "../../../src/npc/pedestrians";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { PEDESTRIAN_RING } from "../../../src/npc/spawn";
import type { FenceBetween } from "../../../src/street/fenceBetween";
import { alone, type ViewOfOne } from "./alone";
import { graphOf, lane, town } from "./fixtures";

const graph = town();
const DT = 1 / 30;
const view = (x = 0, z = 0, change: Partial<ViewOfOne> = {}): ViewOfOne => ({ x, z, ...change });
const noFence: FenceBetween = () => false;
const crowd = (target: number, change: NpcOptions = {}) =>
  createNpcSimulation(graph, {
    seed: 4,
    pedestrianRing: { ...PEDESTRIAN_RING, target },
    ...change,
  });
const withDogs = (people: readonly Pedestrian[]) => people.filter(({ dog }) => dog > 0);
/** Everything about somebody but their dog. */
const person = ({ id, edge, t, forward, speed, side, look, mate }: Pedestrian) => [
  ...[id, edge, t, forward, speed, side, look, mate?.id],
];

describe("dogs in the crowd (REQ-087)", () => {
  it("has none without the fences: the game before the street life", () => {
    const npc = crowd(150);
    npc.step(0, alone(view()));
    expect(withDogs(npc.pedestrians)).toEqual([]);
    expect(npc.states().pedestrians.some((one) => "dog" in one)).toBe(false);
  });

  it("starts the same people and cars with and without dogs", () => {
    for (const seed of [1, 2, 3]) {
      const [before, after] = [{ seed }, { seed, fenceBetween: noFence }].map((change) => {
        const npc = crowd(150, change);
        npc.step(0, alone(view()));
        return { people: npc.pedestrians.map(person), cars: npc.cars, npc };
      });
      expect(after?.people).toEqual(before?.people);
      expect(after?.cars).toEqual(before?.cars);
      expect(withDogs(after?.npc.pedestrians ?? []).length).toBeGreaterThan(5);
    }
  });

  it("gives dogs only to people who start alone, all three breeds in turn", () => {
    const npc = crowd(176, { fenceBetween: noFence });
    npc.step(0, alone(view()));
    const mates = new Set(npc.pedestrians.map(({ mate }) => mate));
    const owners = withDogs(npc.pedestrians);
    expect(owners.some((one) => one.mate ?? mates.has(one))).toBe(false);
    expect(new Set(owners.slice(0, 3).map(({ dog }) => dog))).toEqual(new Set([1, 2, 3]));
    // Each one is what dogOf says for the dogs before it.
    owners.forEach(({ look, dog }, i) => {
      expect(
        dogOf(
          look,
          true,
          owners.slice(0, i).map((one) => one.dog),
        ),
      ).toBe(dog);
    });
    // They do not all pause at the same time.
    expect(new Set(owners.map(({ cycle }) => cycle)).size).toBe(owners.length);
    const names = npc.states().pedestrians.map(({ dog }) => dog);
    expect(new Set(names)).toEqual(new Set([undefined, "shepherd", "poodle", "chihuahua"]));
  });

  it("starts no dog on a path that a hedge closes", () => {
    const asked: string[] = [];
    const npc = crowd(150, {
      fenceBetween: (...[, , , , which, only]) => {
        if (only === "fence") return false;
        asked.push(which);
        return true;
      },
    });
    npc.step(0, alone(view()));
    expect(withDogs(npc.pedestrians)).toEqual([]);
    expect(new Set(asked)).toEqual(new Set(["built"]));
  });

  it("starts no dog in a car or a thing beside its walker, and the walker without it", () => {
    // One path to the north. Whoever walks south has the dog 5 to 15 cm left or right of its middle.
    const path = graphOf([], { xz: [0, 0, 0, -8000], e: [0, 1, 0] });
    // A long thing with its near side 40 cm to the east of the middle.
    const thing = { x: 0.45, z: -400, heading: 0, halfLength: 400, halfWidth: 0.05 };
    /** The people with a dog who walk south, and how far to the east their dogs are. */
    const southwards = (lying: ViewOfOne["lying"]) => {
      const found = Array.from({ length: 40 }, (_, seed) => {
        const npc = createNpcSimulation(path, {
          ...{ seed, fenceBetween: noFence },
          pedestrianRing: { ...PEDESTRIAN_RING, target: 60 },
        });
        npc.step(0, alone(view(100, -400, { lying })));
        return npc.pedestrians.filter(({ forward }) => !forward);
      }).flat();
      const at = { x: 0, z: 0 };
      const dogs = withDogs(found).map((one) => (writeDogHome(path.walk, one, at), at.x));
      return { people: found.length, dogs };
    };
    const [free, beside] = [southwards([]), southwards([thing])];
    // The body of a dog is 25 cm, and it keeps 10 cm.
    const near = (dogs: readonly number[]) => dogs.filter((x) => x > 0.4 - 0.25 - 0.1);
    expect(near(free.dogs).length).toBeGreaterThan(0);
    expect(near(beside.dogs)).toEqual([]);
    expect(beside.dogs.length).toBeGreaterThan(0);
    expect(beside.people).toBeGreaterThan(100);
  });

  it("never has more dogs than places, also after a long time", () => {
    // A small crowd that changes all the time.
    const npc = crowd(10, { fenceBetween: noFence });
    let most = 0;
    for (let i = 0; i < 400; i++) {
      npc.step(0.25, alone(view(10 * i - 2000, 0)));
      most = Math.max(most, withDogs(npc.pedestrians).length);
    }
    expect(most).toBe(dogPlaces(10));
  });

  it("passes the closed paths and the hedges on to the people with a dog", () => {
    // A path of 80 m each way from a corner; a hedge closes the one to the east.
    const paths = graphOf([], {
      xz: [-800, 0, 0, 0, 800, 0, 0, 800],
      e: [0, 1, 0, 1, 2, 0, 1, 3, 0],
    });
    const closed: FenceBetween = (ax, _az, bx, _bz, _which, only) =>
      only !== "fence" && Math.min(ax, bx) < 40 && Math.max(ax, bx) > 40;
    const npc = createNpcSimulation(paths, {
      seed: 4,
      pedestrianRing: { min: 0, max: 180, despawn: 400, target: 60 },
      busyPlaces: [-60, -20, 20, 60].map((at) => ({ x: at, z: 40, kind: "school" as const })),
      fenceBetween: closed,
    });
    let [owners, others] = [0, 0];
    for (let i = 0; i < 120 / DT; i++) {
      npc.step(DT, alone(view(0, 100)));
      for (const one of npc.pedestrians) {
        if (one.edge !== 1) continue;
        if (one.dog > 0) owners++;
        else others++;
      }
    }
    expect(withDogs(npc.pedestrians).length).toBeGreaterThan(1);
    expect([owners, others > 100]).toEqual([0, true]);
  });

  it("stops a car for the dog, too", () => {
    // Somebody stands beside the lane, 1.75 m from its middle: only the dog is on it.
    const lanes = [
      lane(
        [
          [0, 0],
          [0, -400],
        ],
        30,
        [],
        { to: 0 },
      ),
    ];
    const road = graphOf(lanes, { xz: [18, -2200, 18, -1000], e: [0, 1, 0] });
    const slowest = (dog: 0 | 2) => {
      const npc = createNpcSimulation(road, {
        seed: 4,
        fenceBetween: noFence,
        carRing: { min: 0, max: 400, despawn: 900, target: 1 },
        pedestrianRing: { min: 0, max: 400, despawn: 900, target: 1 },
      });
      npc.step(0, alone(view(0, -200)));
      const [car, one] = [npc.cars[0], npc.pedestrians[0]];
      if (!car || !one) throw new Error("nobody there");
      Object.assign(car, { s: 100, speed: 8 });
      // Facing north, so the lane is to the left.
      Object.assign(one, { t: 30, forward: false, side: -0.05, speed: 0, dog, cycle: 50 });
      expect(pedestrianPose(road.walk, one).x).toBeCloseTo(1.75, 9);
      let least = Infinity;
      for (let i = 0; i < 12 / DT; i++) {
        npc.step(DT, alone(view(0, -200)));
        least = Math.min(least, car.speed, npc.cars[0]?.speed ?? 0);
      }
      return least;
    };
    expect(slowest(0)).toBeGreaterThan(7);
    expect(slowest(2)).toBeLessThan(0.1);
  });
});
