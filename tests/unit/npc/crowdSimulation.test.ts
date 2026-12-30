// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026 (A-59): the crowd around the player in the simulation: how many, where, in groups, and
// nobody appears in view.
import { describe, expect, it } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import { circleOutOfBox } from "../../../src/cars/collision";
import { PERSON_RADIUS, pedestrianPose } from "../../../src/npc/pedestrians";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { createFenceBetween } from "../../../src/street/fenceBetween";
import { alone, type ViewOfOne } from "./alone";
import { graphOf, lane, town } from "./fixtures";

const graph = town();
/** One spawn check. */
const CHECK = 0.25;
/** One simulation step. */
const DT = 1 / 30;
const view = (x = 0, z = 0, change: Partial<ViewOfOne> = {}): ViewOfOne => ({ x, z, ...change });
const crowd = (target: number, change: NpcOptions = {}) =>
  createNpcSimulation(graph, {
    seed: 4,
    pedestrianRing: { ...PEDESTRIAN_RING, target },
    ...change,
  });

describe("the crowd around the player (REQ-026, A-59)", () => {
  it("reaches the limit in a busy ring and stays below it on a lone side street", () => {
    // The streets of the town hold 176 people in the ring, and half as many more in a crowd that
    // may be half as large again (REQ-091).
    const sizes = [100, 200, 300].map((target) => {
      const npc = crowd(target);
      npc.step(CHECK, alone(view()));
      return npc.pedestrians.length;
    });
    expect(sizes).toEqual([100, 176, 263]);
    // One path of 120 m in the ring: 15 slots of a side street, 0.4 people each.
    const lone = createNpcSimulation(graphOf([], { xz: [600, 0, 1800, 0], e: [0, 1, 0] }), {
      pedestrianRing: { ...PEDESTRIAN_RING, target: 150 },
    });
    for (let i = 0; i < 40; i++) lone.step(CHECK, alone(view()));
    expect(lone.pedestrians).toHaveLength(6);
  });

  it("is denser around a shop than elsewhere", () => {
    const near = (busyPlaces: NonNullable<NpcOptions["busyPlaces"]>) => {
      let count = 0;
      for (const seed of [1, 2, 3]) {
        const npc = crowd(60, { busyPlaces, seed });
        npc.step(CHECK, alone(view()));
        for (const person of npc.pedestrians) {
          const { x, z } = pedestrianPose(graph.walk, person);
          if (Math.hypot(x - 105, z - 50) <= 40) count++;
        }
      }
      return count;
    };
    // The middle of a side street, 50 m from the main streets beside it.
    expect(near([{ x: 105, z: 50, kind: "shop" }])).toBeGreaterThan(2 * near([]));
  });

  // 200 simulated seconds: longer than the usual limit on a busy machine with coverage.
  it("keeps a busy street busy: people do not spread evenly over time", { timeout: 30_000 }, () => {
    // Paths every 50 m with a turn at each corner, and shops along the one at x = 100.
    const line = [-200, -150, -100, -50, 0, 50, 100, 150, 200];
    const xz = line.flatMap((x) => line.flatMap((z) => [10 * x, 10 * z]));
    const e = line.flatMap((_, i) =>
      line.flatMap((__, k) => {
        const v = line.length * i + k;
        return [
          ...(k + 1 < line.length ? [v, v + 1, 0] : []),
          ...(i + 1 < line.length ? [v, v + line.length, 0] : []),
        ];
      }),
    );
    const corners = graphOf([], { xz, e });
    const busyPlaces = [-150, -100, -50, 0, 50, 100, 150].map((z) => ({
      x: 100,
      z,
      kind: "shop" as const,
    }));
    const count = { busy: 0, quiet: 0 };
    for (const seed of [1, 2]) {
      const npc = createNpcSimulation(corners, {
        seed,
        busyPlaces,
        pedestrianRing: { ...PEDESTRIAN_RING, target: 100 },
      });
      for (let i = 0; i < 100 / DT; i++) {
        npc.step(DT, alone(view()));
        if (i < 50 / DT || i % 90 !== 0) continue;
        for (const person of npc.pedestrians) {
          const { x, z } = pedestrianPose(corners.walk, person);
          if (Math.abs(z) > 150 || Math.abs(Math.abs(x) - 100) > 2) continue;
          if (x > 0) count.busy++;
          else count.quiet++;
        }
      }
    }
    // The path at x = -100 is the same without shops.
    expect(count.quiet).toBeGreaterThan(50);
    expect(count.busy / count.quiet).toBeGreaterThan(4);
  });

  it("starts nobody within 60 m of the player, and strangers at least 3 m apart", () => {
    for (const seed of [1, 2, 3]) {
      const npc = crowd(300, { seed });
      // No time passes, so everybody still stands where they started.
      npc.step(0, alone(view()));
      const places = npc.pedestrians.map((person) => ({
        ...pedestrianPose(graph.walk, person),
        alone: !person.mate,
      }));
      expect(places.length).toBeGreaterThan(150);
      expect(Math.min(...places.map(({ x, z }) => Math.hypot(x, z)))).toBeGreaterThanOrEqual(60);
      places.forEach((a, i) => {
        if (!a.alone) return;
        for (const b of places.slice(0, i)) {
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(3);
        }
      });
    }
  });

  it("starts some people in small groups, side by side with the first", () => {
    const npc = crowd(150);
    npc.step(1 / 60, alone(view()));
    const members = npc.pedestrians.filter(({ mate }) => mate);
    expect(members.length).toBeGreaterThan(20);
    expect(members.length).toBeLessThan(75);
    for (const person of members) {
      const { mate } = person;
      if (!mate) throw new Error("no mate");
      expect(npc.pedestrians).toContain(mate);
      expect([person.speed, person.forward, person.edge]).toEqual([
        mate.speed,
        mate.forward,
        mate.edge,
      ]);
      const [a, b] = [pedestrianPose(graph.walk, person), pedestrianPose(graph.walk, mate)];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1.3);
    }
  });

  /** True on the +x or +z side of the middle of a path: there walks a part of most groups. */
  const farSide = (x: number, z: number) => {
    const off = (v: number) => ((v - 5 + 650) % 100) - 50;
    return Math.abs(off(x)) < 2 ? off(x) > 0.01 : off(z) > 0.01;
  };

  it("starts the others of a group beside or behind the first, never inside a house", () => {
    const npc = crowd(150, { insideFootprint: farSide });
    npc.step(0, alone(view()));
    const members = npc.pedestrians.filter(({ mate }) => mate);
    expect(members.length).toBeGreaterThan(2);
    const free = crowd(150);
    free.step(0, alone(view()));
    const all = [...members, ...free.pedestrians.filter(({ mate }) => mate)];
    for (const { mate, back, t } of all) expect(back).toBeCloseTo((mate?.t ?? 0) - t, 9);
    expect(new Set(all.map(({ back }) => back))).toEqual(new Set([0, 0.9]));
    for (const person of npc.pedestrians) {
      const { x, z } = pedestrianPose(graph.walk, person);
      expect(farSide(x, z)).toBe(false);
    }
  });

  it("starts the others of a group out of view too", () => {
    const npc = crowd(150);
    const known = new Set<number>();
    for (let x = -900; x <= -300; x += 10) {
      npc.step(CHECK, alone(view(x, 0, { canSee: farSide })));
      for (const person of npc.pedestrians) {
        if (known.has(person.id)) continue;
        known.add(person.id);
        // They have walked along the path since they came, not across it.
        const { x: px, z: pz } = pedestrianPose(graph.walk, person);
        expect(farSide(px, pz)).toBe(false);
      }
    }
    expect(known.size).toBeGreaterThan(50);
  });

  it("walks on alone when the first of the group has left the simulation", () => {
    const npc = crowd(150);
    npc.step(0, alone(view()));
    const other = npc.pedestrians.find(({ mate }) => mate);
    const first = other?.mate;
    if (!other || !first) throw new Error("no group");
    // The first is far away at the end of the same path, which is 1,200 m long.
    first.t += first.t > 600 ? -590 : 590;
    npc.step(CHECK, alone(view()));
    expect(npc.pedestrians).not.toContain(first);
    expect(npc.pedestrians).toContain(other);
    expect([other.mate, other.back]).toEqual([undefined, undefined]);
  });

  it("walks round a traffic car that stands in its way (REQ-026)", () => {
    // The path runs along the lane, 1 m beside its middle.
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
    const road = graphOf(lanes, { xz: [10, 0, 10, -4000], e: [0, 1, 0] });
    const npc = createNpcSimulation(road, {
      seed: 4,
      carRing: { min: 40, max: 150, despawn: 400, target: 1 },
      pedestrianRing: { ...PEDESTRIAN_RING, target: 60 },
      busyPlaces: [50, 100, 150, 200, 250, 300, 350].map((z) => ({ x: 0, z: -z, kind: "shop" })),
    });
    npc.step(0, alone(view(0, -200)));
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { s: 230, speed: 0, stalled: Infinity });
    const passed = new Set<number>();
    let touched = 0;
    for (let i = 0; i < 60 / DT; i++) {
      npc.step(DT, alone(view(0, -200)));
      const [box] = npc.carBoxes();
      if (!box) throw new Error("the car left");
      for (const person of npc.pedestrians) {
        const { x, z } = pedestrianPose(road.walk, person);
        if (Math.abs(z - box.z) < 1) passed.add(person.id);
        if (i > 30 && circleOutOfBox(x, z, PERSON_RADIUS, box)) touched++;
      }
    }
    expect(passed.size).toBeGreaterThan(5);
    expect(touched).toBe(0);
  });

  it("never puts anybody in view while the player moves into a street, only after a jump", () => {
    const npc = crowd(60);
    const all = { canSee: () => true };
    // No path within 180 m; the player then drives into the town at 144 km/h.
    for (let x = -900; x <= -500; x += 10) npc.step(CHECK, alone(view(x, 0, all)));
    expect(npc.pedestrians).toHaveLength(0);
    // Out of view they come.
    npc.step(CHECK, alone(view(-500, 0)));
    expect(npc.pedestrians.length).toBeGreaterThan(0);
    // A jump changes the whole picture, so the new place may be full at once.
    npc.step(CHECK, alone(view(300, 300, all)));
    expect(npc.pedestrians.length).toBeGreaterThan(50);
  });

  it("nobody appears or vanishes in view during a drive through the town", () => {
    const npc = crowd(150);
    // The camera sees a wedge ahead of the car, which drives east at 90 km/h.
    let x = -300;
    const canSee = (px: number, pz: number) => {
      const [ahead, side] = [px - x, Math.abs(pz)];
      return ahead > 0 && ahead < 250 && side < ahead;
    };
    npc.step(CHECK, alone(view(x, 0, { canSee })));
    const known = new Map(npc.pedestrians.map((person) => [person.id, person]));
    let came = 0;
    let went = 0;
    for (let i = 0; i < 24 * 4; i++) {
      x += 25 * CHECK;
      npc.step(CHECK, alone(view(x, 0, { canSee })));
      const now = new Set(npc.pedestrians.map(({ id }) => id));
      for (const person of npc.pedestrians) {
        if (known.has(person.id)) continue;
        known.set(person.id, person);
        came++;
        // They may have walked for one check since they came.
        const { x: px, z: pz } = pedestrianPose(graph.walk, person);
        expect(canSee(px + 1, pz) && canSee(px - 1, pz)).toBe(false);
      }
      for (const [id, person] of known) {
        if (now.has(id)) continue;
        known.delete(id);
        went++;
        const { x: px, z: pz } = pedestrianPose(graph.walk, person);
        expect(canSee(px, pz)).toBe(false);
      }
    }
    expect([came > 50, went > 50]).toEqual([true, true]);
  });

  it("keeps up with a fast car: the ring is filled again within 5 s", () => {
    const npc = crowd(100);
    npc.step(CHECK, alone(view()));
    // 150 m in 3 s, then the car stands.
    for (let x = 0; x < 150; x += 12.5) npc.step(CHECK, alone(view(x, 0)));
    for (let i = 0; i < 20; i++) npc.step(CHECK, alone(view(150, 0)));
    expect(npc.pedestrians.length).toBeGreaterThanOrEqual(95);
  });

  it("starts the same cars whatever the number of people", () => {
    const starts = [20, 150].map((target) => {
      const npc = crowd(target);
      npc.step(0, alone(view()));
      return npc.cars.map(({ lane, s, variant, paint, route }) => [lane, s, variant, paint, route]);
    });
    expect(starts[0]).toHaveLength(10);
    expect(starts[0]).toEqual(starts[1]);
    // Later cars too: people draw their own random numbers.
    const later = [20, 150].map((target) => {
      const npc = crowd(target);
      npc.step(0, alone(view()));
      for (const { id } of [...npc.cars]) npc.removeCar(id);
      npc.step(CHECK, alone(view()));
      return npc.cars.map(({ lane, variant, paint }) => [lane, variant, paint]);
    });
    expect(later[0]).toHaveLength(10);
    expect(later[0]).toEqual(later[1]);
  });

  it("drives the same cars after a minute when nobody gets in their way", () => {
    // Square paths of 40 m in the middle of the blocks, 30 m from every street: the people take
    // a random turn at each corner, and no car ever meets them.
    const xz: number[] = [];
    const e: number[] = [];
    for (const x of [-170, -70, 30, 130]) {
      for (const z of [-170, 130]) {
        const v = xz.length / 2;
        for (const [px, pz] of [
          [x, z],
          [x + 40, z],
          [x + 40, z + 40],
          [x, z + 40],
        ] as const) {
          xz.push(10 * px, 10 * pz);
        }
        e.push(v, v + 1, 0, v + 1, v + 2, 0, v + 2, v + 3, 0, v + 3, v, 0);
      }
    }
    const parks = { ...graph, walk: graphOf([], { xz, e }).walk };
    // CR-09: a fence across one side of every park, which changes the way of the people there.
    const across = [-170, -70, 30, 130].map((x) => ({
      h: 1,
      p: [
        [x + 20, -190],
        [x + 20, -150],
      ] as const,
    }));
    const fenceBetween = createFenceBetween({ hedges: [], fences: across }, () => []);
    const [few, many, fenced] = [
      { target: 5 },
      { target: 60 },
      { target: 60, fences: { fenceBetween } },
    ].map(({ target, fences }) => {
      const npc = createNpcSimulation(parks, {
        seed: 4,
        pedestrianRing: { ...PEDESTRIAN_RING, target },
        ...fences,
      });
      for (let i = 0; i < 60 * 30; i++) npc.step(DT, alone(view()));
      const cars = npc.cars.map(({ id, lane, s, speed, paint }) => [lane, s, speed, paint, id > 0]);
      const places = npc.pedestrians.map(({ edge, t }) => [edge, t]);
      return { cars, places, people: npc.pedestrians.length };
    });
    expect([few?.people, many?.people]).toEqual([5, 29]);
    expect(few?.cars).toHaveLength(10);
    expect(few?.cars).toEqual(many?.cars);
    expect(few?.cars).toEqual(fenced?.cars);
    expect(fenced?.places).not.toEqual(many?.places);
  });

  it.each(
    VEHICLES.flatMap((vehicle) => [
      { vehicle, id: vehicle.id, speed: vehicle.maxSpeed },
      // Below 1 m/s nobody jumps aside: the vehicle moves them out of its way.
      { vehicle, id: vehicle.id, speed: 0.9 },
    ]),
  )("nobody is touched when the $id drives through a crowd at $speed m/s", ({ vehicle, speed }) => {
    // One path of 300 m with a shop every 50 m, so it is full of people on both sides.
    const path = graphOf([], { xz: [0, 0, 3000, 0], e: [0, 1, 0] });
    const busy = [0, 50, 100, 150, 200, 250, 300].map((x) => ({ x, z: 0, kind: "shop" as const }));
    const npc = createNpcSimulation(path, {
      seed: 4,
      pedestrianRing: { ...PEDESTRIAN_RING, target: 200 },
      busyPlaces: busy,
    });
    npc.step(0, alone(view(-60, 0)));
    const size = { halfLength: vehicle.length / 2, halfWidth: vehicle.width / 2 };
    const near = new Set<number>();
    let touched = 0;
    // It starts before the path, not on top of somebody.
    for (let x = -6; x < Math.min(320, 60 * speed); x += speed * DT) {
      const car = { x, z: 0, heading: Math.PI / 2, speed };
      npc.step(DT, alone(view(x, 0, { car, vehicle })));
      for (const person of npc.pedestrians) {
        const { x: px, z: pz } = pedestrianPose(path.walk, person);
        if (Math.hypot(px - x, pz) < 6) near.add(person.id);
        if (circleOutOfBox(px, pz, PERSON_RADIUS, { ...car, ...size })) touched++;
      }
    }
    expect(near.size).toBeGreaterThan(8);
    expect(touched).toBe(0);
  });
});
