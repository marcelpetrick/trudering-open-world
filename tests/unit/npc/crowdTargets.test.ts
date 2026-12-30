// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: the most people and cars change while the simulation runs. Newcomers come a few at a time
// and out of view; only those leave who are far away, out of view and busy with nothing.
import { describe, expect, it } from "vitest";
import { LEVELS, type CrowdLevel } from "../../../src/npc/levels";
import { pedestrianPose, type Pedestrian } from "../../../src/npc/pedestrians";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { CAR_RING, PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { newSplash } from "../../../src/npc/splash";
import { carPose, type TrafficCar } from "../../../src/npc/traffic";
import { alone, type ViewOfOne } from "./alone";
import { NEAR_CARS, town } from "./fixtures";

const graph = town();
/** One spawn check. */
const CHECK = 0.25;
const view = (change: Partial<ViewOfOne> = {}): ViewOfOne => ({ x: 0, z: 0, ...change });
const START = { people: 200, cars: 8 };
const MORE = { people: 300, cars: 14 };

function crowd(change: NpcOptions = {}) {
  const npc = createNpcSimulation(graph, {
    seed: 4,
    pedestrianRing: { ...PEDESTRIAN_RING, target: START.people },
    carRing: { ...NEAR_CARS, target: START.cars },
    ...change,
  });
  const run = (checks: number, now = view()) => {
    for (let i = 0; i < checks; i++) npc.step(CHECK, alone(now));
  };
  const size = () => [npc.pedestrians.length, npc.cars.length] as const;
  return { npc, run, size };
}
type Crowd = ReturnType<typeof crowd>;

/** A full larger crowd. The town holds 263 people with a limit of 300 (crowdSimulation.test.ts). */
function grown(change: NpcOptions = {}) {
  const all = crowd(change);
  all.npc.want(MORE, true);
  all.run(1);
  expect(all.size()).toEqual([263, 14]);
  return all;
}
const awayOf = (person: Pedestrian) => {
  const { x, z } = pedestrianPose(graph.walk, person);
  return Math.hypot(x, z);
};
const carAway = (car: TrafficCar) => {
  const { x, z } = carPose(graph, car);
  return Math.hypot(x, z);
};

/** Many simulated seconds: longer than the usual limit on a busy machine with coverage. */
const LONG = { timeout: 60_000 };

describe("REQ-091 more people and cars", LONG, () => {
  it("come at most four people and one car at a time, until the streets hold no more", () => {
    const { npc, run, size } = crowd();
    run(1);
    expect(size()).toEqual([176, 8]);
    npc.want(MORE, true);
    let [people, cars] = size();
    const steps = { people: 0, cars: 0 };
    for (let i = 0; i < 80; i++) {
      run(1);
      const [morePeople, moreCars] = size();
      steps.people = Math.max(steps.people, morePeople - people);
      steps.cars = Math.max(steps.cars, moreCars - cars);
      [people, cars] = [morePeople, moreCars];
    }
    expect(steps).toEqual({ people: 4, cars: 1 });
    expect(people).toBeGreaterThan(250);
    expect(cars).toBe(14);
  });

  it("come out of view and not close to the player", () => {
    const { npc, run } = crowd();
    // The camera sees everything east of the player.
    const east = view({ canSee: (x) => x > 0 });
    run(1, east);
    const known = new Set([...npc.pedestrians, ...npc.cars].map(({ id }) => id));
    npc.want(MORE, true);
    let came = 0;
    for (let i = 0; i < 40; i++) {
      npc.step(CHECK, alone(east));
      for (const one of [...npc.pedestrians, ...npc.cars]) {
        if (known.has(one.id)) continue;
        known.add(one.id);
        came++;
        const { x, z } = "lane" in one ? carPose(graph, one) : pedestrianPose(graph.walk, one);
        // They have moved for one check since they came: a car at most 3.5 m.
        expect(x).toBeLessThan(3.6);
        expect(Math.hypot(x, z)).toBeGreaterThan(56);
      }
    }
    expect(came).toBeGreaterThan(30);
  });

  it("fill the ring at once after a jump, as at the start", () => {
    const { npc, run, size } = crowd();
    run(1);
    npc.want(MORE, true);
    run(1, view({ x: 400 }));
    expect(size()[0]).toBeGreaterThan(200);
  });

  it("do not come while the computer has no time, but the numbers of the start stay", () => {
    const { npc, run, size } = crowd();
    run(1);
    npc.want(MORE, false);
    run(20);
    expect(size()).toEqual([176, 8]);
    for (const { id } of npc.cars.slice(0, 3)) npc.removeCar(id);
    run(12);
    expect(size()[1]).toBe(8);
    // In another place, the streets fill up to the numbers of the start, too.
    run(1, view({ x: 400 }));
    expect(size()[0]).toBeGreaterThan(130);
    expect(size()[0]).toBeLessThan(177);
  });

  it("leaves nobody out who is there already when the computer has no more time", () => {
    const { npc, run, size } = grown();
    npc.want(MORE, false);
    run(20);
    expect(size()).toEqual([263, 14]);
  });

  it("starts the same people and cars when nobody asks for others", () => {
    const places = (ask: boolean) => {
      const { npc, run } = crowd();
      if (ask) npc.want(START, true);
      run(40);
      return JSON.stringify([npc.pedestrians.map(({ id, t }) => [id, t]), npc.cars]);
    };
    expect(places(true)).toBe(places(false));
  });
});

describe("REQ-091 the levels of low quality on a quiet street", LONG, () => {
  const [first, second, third] = LEVELS.low as readonly [CrowdLevel, CrowdLevel, CrowdLevel];

  it.each([
    // At the edge of the town.
    { x: 642, room: 82, people: [82, 124, 163] },
    { x: 578, room: 117, people: [117, 178, 234] },
  ])("each brings more people to a street with room for $room, and takes them away", (street) => {
    const { npc, run, size } = crowd({
      pedestrianRing: { ...PEDESTRIAN_RING, target: first.people },
      carRing: { ...CAR_RING, target: first.cars },
    });
    const here = view({ x: street.x });
    /** The most people in 30 s with this level, and how many are there at the end. */
    const after = (level: CrowdLevel, grows: boolean) => {
      npc.want(level, grows);
      let most = 0;
      for (let i = 0; i < 120; i++) {
        run(1, here);
        most = Math.max(most, size()[0]);
      }
      return { most, last: size()[0] };
    };
    const [few, more, full] = street.people as [number, number, number];
    expect(after(first, true).most).toBe(few);
    expect(after(second, true).most).toBe(more);
    expect(after(third, true).most).toBe(full);
    // One level down is not back to the start.
    const { last } = after(second, false);
    expect(last).toBeLessThanOrEqual(more);
    expect(last).toBeGreaterThan(few);
  });
});

describe("REQ-091 fewer people and cars", LONG, () => {
  /** Steps until nobody leaves any more, and says who left and where they were. */
  function thin({ npc, run }: Crowd, now = view(), stays?: (id: number) => boolean) {
    npc.want(START, false, stays);
    const left: { away: number; car: boolean; id: number }[] = [];
    let most = { people: 0, cars: 0 };
    for (let i = 0; i < 160; i++) {
      const before = {
        people: npc.pedestrians.map((one) => ({ one, id: one.id, away: awayOf(one) })),
        cars: npc.cars.map((one) => ({ one, id: one.id, away: carAway(one) })),
      };
      run(1, now);
      const gone = {
        people: before.people.filter(({ one }) => !npc.pedestrians.includes(one)),
        cars: before.cars.filter(({ id }) => !npc.cars.some((car) => car.id === id)),
      };
      most = {
        people: Math.max(most.people, gone.people.length),
        cars: Math.max(most.cars, gone.cars.length),
      };
      left.push(...gone.people.map(({ id, away }) => ({ id, away, car: false })));
      left.push(...gone.cars.map(({ id, away }) => ({ id, away, car: true })));
    }
    return { left, most };
  }

  it("leave a few at a time, only from far away, until the lower numbers are reached", () => {
    const all = grown();
    const { left, most } = thin(all);
    expect(all.size()).toEqual([176, 8]);
    expect(most).toEqual({ people: 3, cars: 1 });
    // Beyond 200 m everybody goes anyway.
    expect(Math.min(...left.map(({ away }) => away))).toBeGreaterThan(115);
    expect(left.filter(({ away }) => away < 195).length).toBeGreaterThan(40);
  });

  it("do not leave in view, nor just after they were in view", () => {
    // Nobody drives out of this ring in 7 s: the old rule is not the matter here.
    const all = grown({ carRing: { ...NEAR_CARS, despawn: 300, target: START.cars } });
    all.npc.want(START, false);
    all.run(20, view({ canSee: () => true }));
    expect(all.size()).toEqual([263, 14]);
    // Eight checks are the two seconds that a look back takes.
    all.run(8);
    expect(all.size()).toEqual([263, 14]);
    all.run(1);
    expect(all.size()).toEqual([260, 13]);
  });

  it("leave the farthest first, a group together", () => {
    const { npc, run } = grown();
    npc.want(START, false);
    run(8);
    const before = [...npc.pedestrians];
    run(1);
    const gone = before.filter((one) => !npc.pedestrians.includes(one));
    expect(gone).toHaveLength(3);
    for (const { mate } of npc.pedestrians) if (mate) expect(npc.pedestrians).toContain(mate);
    // Two or three who are together leave together: nobody is left of a group.
    for (let i = 0; i < 60; i++) {
      const groups = npc.pedestrians.filter(({ mate }) => mate).map((one) => [one, one.mate]);
      run(1);
      for (const [one, first] of groups)
        if (awayOf(first as Pedestrian) < 195 && awayOf(one as Pedestrian) < 195)
          expect(npc.pedestrians.includes(one as Pedestrian)).toBe(
            npc.pedestrians.includes(first as Pedestrian),
          );
    }
  });

  it("stop leaving as soon as there is time for them again", () => {
    const { npc, run, size } = grown();
    npc.want(START, false);
    run(12);
    const [people] = size();
    expect(people).toBeLessThan(263);
    npc.want(MORE, true);
    run(1);
    expect(size()[0]).toBeGreaterThan(people);
  });

  it("nobody leaves later on only because the streets get quieter", () => {
    const { npc, run } = grown();
    npc.want(START, false);
    run(160);
    // The crowd has its size. From now on only the old rule holds: farther than 200 m.
    const before = new Map(npc.pedestrians.map((one) => [one, awayOf(one)]));
    run(40);
    for (const [one, away] of before) if (away < 180) expect(npc.pedestrians).toContain(one);
  });

  it("everybody stays who is protected", () => {
    const all = grown();
    const { left } = thin(all, view(), () => true);
    expect(left.every(({ away }) => away > 190)).toBe(true);
  });

  const deals: Record<string, (person: Pedestrian) => void> = {
    "runs away": (one) => (one.fleeing = 1000),
    "looks at a crash": (one) => (one.looking = 1000),
    "greets the player": (one) => (one.greeting = 1000),
    "scolds the player": (one) => (one.scolding = 1000),
    "waits at a crossing": (one) => (one.waited = 1000),
    "says something": (one) => (one.shouting = 1000),
    "has paint on their clothes": (one) => (one.splash = newSplash("paint", 0xff0000, 0, 0)),
  };
  it.each(Object.entries(deals))("somebody stays who %s", (_, deal) => {
    const all = grown();
    const [kept] = [...all.npc.pedestrians]
      .filter((one) => !one.mate && awayOf(one) > 130 && awayOf(one) < 170)
      .sort((a, b) => awayOf(b) - awayOf(a));
    if (!kept) throw new Error("nobody is far away");
    // They stand, so that they do not walk out of the ring.
    kept.speed = 0;
    all.npc.want(START, false);
    for (let i = 0; i < 40; i++) {
      deal(kept);
      all.run(1);
    }
    expect(all.npc.pedestrians).toContain(kept);
    // Without it, the same person would have left.
    const same = grown();
    const free = same.npc.pedestrians.find(({ id }) => id === kept.id) as Pedestrian;
    free.speed = 0;
    same.npc.want(START, false);
    same.run(40);
    expect(same.npc.pedestrians).not.toContain(free);
  });

  /** Holds one car 150 m from the player for 10 s, and says whether it is still there. */
  function holdsCar(hold: Partial<TrafficCar>, stays?: (id: number) => boolean) {
    const { npc, run } = grown();
    // The streets are 1,200 m long, 100 m apart, and pass the player at 0 m at their middle.
    const car = npc.cars.find(({ lane }) => {
      const { xs, zs } = graph.lanes[lane] as (typeof graph.lanes)[number];
      return Math.min(Math.abs(xs[0] as number), Math.abs(zs[0] as number)) < 60;
    }) as TrafficCar;
    npc.want(START, false, stays && ((id) => id === car.id && stays(id)));
    for (let i = 0; i < 40; i++) {
      // Whoever leaves the ring by the old rule is not the matter here.
      Object.assign(car, { s: 450, speed: 0, ...hold });
      expect(carAway(car)).toBeGreaterThan(140);
      expect(carAway(car)).toBeLessThan(180);
      run(1);
      if (!npc.cars.some(({ id }) => id === car.id)) return false;
    }
    return true;
  }
  const holds: Record<string, Partial<TrafficCar>> = {
    "was hit": { stalled: 1000 },
    "holds a junction": { reserved: 0 },
    "passes something": { pass: { width: 1, until: 1e9 } },
    honks: { honking: 1000 },
  };
  it.each(Object.entries(holds))("a car stays that %s", (_, hold) => {
    expect(holdsCar(hold)).toBe(true);
  });

  it("a car stays that is protected, and one that nobody needs leaves", () => {
    expect(holdsCar({}, () => true)).toBe(true);
    expect(holdsCar({})).toBe(false);
  });
});
