// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-078: traffic cars honk for a reason, wait as long as their driver is patient, and never make a
// concert; as the simulation reports it, and with drivers alone for the limits.
import { describe, expect, it } from "vitest";
import {
  HONK_PERIOD,
  MOST_AT_ONCE,
  MOST_PER_MINUTE,
  SLEEPER_SECONDS,
  STREET,
  createHorns,
  type Honk,
  type PlayerInTraffic,
} from "../../../src/npc/horns";
import { MANNERS, temperOf, type Temper } from "../../../src/npc/hornRules";
import {
  createNpcSimulation,
  type HonkEvent,
  type NpcEvent,
  type NpcOptions,
} from "../../../src/npc/simulation";
import type { LightState, Obstacle, TrafficCar, ViewAhead } from "../../../src/npc/traffic";
import { ONE, alone, type ViewOfOne } from "./alone";
import { graphOf, lane } from "./fixtures";

const DT = 1 / 30;
/** The number of a driver of this temper; the seed is 1 everywhere here. */
function idOf(temper: Temper, from = 1): number {
  let id = from;
  while (temperOf(1, id) !== temper) id++;
  return id;
}

/** 200 m north at x = 1.5, a junction of 10 m with a light before it, 200 m on, and the way back. */
const crossroads = () => {
  const north = (from: number, to: number) => [[1.5, -from] as const, [1.5, -to] as const];
  const back = [[-1.5, -410] as const, [-1.5, 0] as const];
  return graphOf([
    lane(north(0, 200), 50, [1], { to: 0 }),
    lane(north(200, 210), 50, [2], { j: 0 }),
    lane(north(210, 410), 50, [], { to: 1 }),
    lane(back, 50, [], { to: 2 }),
  ]);
};

/** One traffic car with a driver of this temper, `gap` m behind the player's car at `z`. */
function behind(z: number, gap = 2, temper: Temper = "normal", options: NpcOptions = {}) {
  const shouts: NpcEvent[] = [];
  const heard: HonkEvent[] = [];
  const npc = createNpcSimulation(crossroads(), {
    seed: 1,
    carRing: { min: 5, max: 300, despawn: 500, target: 1 },
    pedestrianRing: { min: 20, max: 100, despawn: 200, target: 0 },
    onHonk: (event) => heard.push(event),
    onShout: (event) => shouts.push(event),
    ...options,
  });
  npc.step(DT, alone({ x: 1.5, z }));
  const [car] = npc.cars;
  if (!car) throw new Error("no car");
  const place = { id: idOf(temper), variant: 0, lane: 0, speed: 0, route: [1, 2] };
  Object.assign(car, { ...place, s: -z - 2.05 - 1.95 - gap });
  const run = (seconds: number, view: Partial<ViewOfOne> | ((t: number) => Partial<ViewOfOne>)) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      const given = typeof view === "function" ? view(i * DT) : view;
      npc.step(DT, alone({ x: 1.5, z, ...given }));
    }
  };
  const honks = () => npc.events.filter(({ kind }) => kind === "honk");
  return { npc, car, run, honks, heard, shouts };
}
const parked = (z: number, change: object = {}) => ({
  car: { x: 1.5, z, heading: Math.PI, speed: 0, ...change },
});

describe("REQ-078 traffic cars honk at a player who holds them up", () => {
  it("an event names the reason, the pattern and the type of the car", () => {
    const { car, run, honks, heard } = behind(-100);
    run(3, parked(-100, { speed: 1 }));
    const [first] = honks();
    expect(first).toMatchObject({ kind: "honk", id: car.id, reason: "blocked", pattern: "tap" });
    expect(first).toMatchObject({ variant: car.variant, seconds: 0.12 });
    expect(heard).toEqual([first]);
  });

  it.each(["patient", "normal", "impatient"] as const)(
    "a %s driver waits, honks longer each time, shouts once and gives up",
    (temper) => {
      const { run, honks, shouts } = behind(-100, 2, temper);
      const { wait, pause, ladder } = MANNERS[temper];
      const view = parked(-100, { speed: 1 });
      run(wait - 0.1, view);
      expect(honks()).toEqual([]);
      run(0.2, view);
      expect(honks()).toHaveLength(1);
      run((ladder.length - 1) * (pause + 0.1), view);
      expect(honks().map(({ pattern }) => pattern)).toEqual(ladder);
      const times = honks().map(({ time }) => time);
      times.slice(1).forEach((time, i) => {
        expect(time - (times[i] ?? 0)).toBeCloseTo(pause, 0);
      });
      expect(shouts).toEqual([]);
      run(60, view);
      expect(honks()).toHaveLength(ladder.length);
      expect(shouts.map(({ kind }) => kind)).toEqual(["complain"]);
    },
  );

  it("at the one of two players who holds them up, in both orders of the list (REQ-104)", () => {
    for (const turned of [false, true]) {
      const { npc, honks } = behind(-100);
      const far = { who: { id: 0 }, x: 900, z: 900, ...parked(900, { x: 900 }) };
      const near = { who: { id: 1 }, x: 1.5, z: -100, ...parked(-100, { speed: 1 }) };
      const players = turned ? [near, far] : [far, near];
      for (let i = 0; i < 3 / DT; i++) npc.step(DT, { players });
      expect(honks()).toMatchObject([{ reason: "blocked", pattern: "tap" }]);
    }
  });

  it("begins again with a tap after the player has let it go", () => {
    const { run, honks } = behind(-100);
    run(12, parked(-100, { speed: 1 }));
    expect(honks().map(({ pattern }) => pattern)).toEqual(["tap", "normal"]);
    run(1, { car: undefined });
    run(20, parked(-150, { speed: 1 }));
    expect(honks()[2]).toMatchObject({ pattern: "tap" });
  });

  it("not at a player who waits at a red light, but at one who stays there at green", () => {
    let light: LightState = "red";
    const { run, honks } = behind(-197, 2, "normal", { trafficLightState: () => light });
    run(10, parked(-197));
    light = "amber";
    run(3, parked(-197));
    expect(honks()).toEqual([]);
    light = "green";
    run(MANNERS.normal.green - 0.1, parked(-197));
    expect(honks()).toEqual([]);
    run(0.2, parked(-197));
    expect(honks()).toMatchObject([{ reason: "green", pattern: "tap" }]);
  });

  it("at a player who stands far before a red light", () => {
    // From the bumper of the player to the line: 11.95 m and 12.95 m.
    for (const [z, count] of [
      [-186, 0],
      [-185, 1],
    ] as const) {
      const { run, honks } = behind(z, 2, "normal", { trafficLightState: () => "red" });
      run(2.5, parked(z));
      expect(honks()).toHaveLength(count);
    }
  });

  it("not at a player who drives off, and only up to 8 m behind them", () => {
    const at = (gap: number, speed: number) => {
      const { car, run, honks } = behind(-100, gap);
      run(2.5, () => {
        Object.assign(car, { speed: 0, s: 100 - 4 - gap });
        return parked(-100, { speed });
      });
      return honks().length;
    };
    expect([at(2, 1.5), at(2, 1.6)]).toEqual([1, 0]);
    expect([at(7.9, 0), at(8.1, 0)]).toEqual([1, 0]);
  });

  it("not at a walker who crosses, but at one who stands on the lane", () => {
    const { run, honks } = behind(-100);
    run(6, (t) => ({ walker: { x: 1.5 + Math.sin(2 * t), z: -100 } }));
    expect(honks()).toEqual([]);
    run(3, { walker: { x: 1.5, z: -100 } });
    expect(honks()).toMatchObject([{ reason: "blocked" }]);
  });

  it("at the walker who stands closer than their parked car", () => {
    const { run, honks } = behind(-100, 20);
    run(12, { ...parked(-100), walker: { x: 1.5, z: -90 } });
    expect(honks()[0]).toMatchObject({ reason: "blocked" });
  });

  it("at the walker, never at a police car", () => {
    const { run, honks } = behind(-100);
    const police = {
      x: 1.5,
      z: -100,
      heading: Math.PI,
      halfLength: 2.05,
      halfWidth: 0.9,
      speed: 0,
    };
    run(20, { police: [police] });
    expect(honks()).toEqual([]);
  });
});

describe("REQ-078 traffic cars honk at a danger", () => {
  /** The car drives at 10 m/s; the player's car is `gap` m ahead of its bumper and drives too. */
  function driving(gap: number, temper: Temper = "normal") {
    const scene = behind(-100, gap, temper);
    Object.assign(scene.car, { speed: 10, s: 60 });
    const bumper = () => -(scene.car.s + 1.95);
    return { ...scene, bumper };
  }

  it("the player brakes hard in front, but not when they brake gently", () => {
    const reasons = (deceleration: number) => {
      const { run, honks } = driving(8);
      let [z, speed] = [-60 - 1.95 - 8 - 2.05, 10];
      run(0.2, () => parked((z -= speed * DT), { speed }));
      run(0.6, () => {
        speed = Math.max(0, speed - deceleration * DT);
        return parked((z -= speed * DT), { speed });
      });
      return honks().map(({ reason }) => reason);
    };
    expect(reasons(9)).toEqual(["braking"]);
    expect(reasons(3)).toEqual([]);
  });

  it("the player cuts in close ahead, but not when they were there before", () => {
    const reasons = (from: number) => {
      const { run, honks } = driving(5);
      let z = -60 - 1.95 - 5 - 2.05;
      run(1.2, (t) => {
        const x = Math.max(1.5, from - 4 * Math.max(0, t - 0.4));
        return parked((z -= 10 * DT), { x, speed: 10 });
      });
      return honks().map(({ reason }) => reason);
    };
    expect(reasons(4.5)).toEqual(["cutIn"]);
    expect(reasons(1.5)).toEqual([]);
  });

  it("the player comes towards it on its lane, but not on their own", () => {
    const reasons = (x: number) => {
      const { run, honks } = driving(5);
      let z = -60 - 60;
      run(1.5, () => parked((z += 12 * DT), { x, heading: 0, speed: 12 }));
      return honks().map(({ reason, pattern }) => [reason, pattern]);
    };
    expect(reasons(1.5)).toEqual([["oncoming", "long"]]);
    expect(reasons(-1.5)).toEqual([]);
  });

  it("the player nearly hits it from the side, at once when that is over", () => {
    const { run, honks, car } = driving(5);
    const z = -(car.s + 6);
    let x = 12;
    run(0.4, () => parked(z, { x: (x -= 15 * DT), heading: -Math.PI / 2, speed: 15 }));
    expect(honks()).toEqual([]);
    run(0.3, () => parked(z, { x, heading: -Math.PI / 2, speed: 0 }));
    expect(honks()).toMatchObject([{ reason: "nearMiss", pattern: "normal" }]);
  });

  it("the player touches it; a car that they throw off its lane does not honk", () => {
    const { npc, car, run, honks } = behind(-100, 2, "impatient");
    const touching = { x: 1.5, z: -car.s + 3.9, heading: Math.PI, speed: 0.5 };
    expect(npc.collideCar(touching).hit).toBe(car);
    run(DT, { car: touching });
    expect(honks()).toMatchObject([{ reason: "touched", pattern: "long" }]);
    expect(npc.states().cars[0]).toMatchObject({ flash: 1 });
    expect(npc.carAt(car.id)).toMatchObject({ x: 1.5, z: -car.s });
    npc.collideCar(touching);
    const hit = { point: [1.5, -car.s + 2], normal: [0, 1], mass: 1200, vx: 0, vz: -9 } as const;
    npc.throwCar(car, 0, hit, true, ONE);
    expect(npc.carAt(car.id)).toBeUndefined();
    run(20, { car: touching });
    // The next car may come and honk, but not this one.
    expect(honks().filter(({ id }) => id === car.id)).toHaveLength(1);
  });

  it("nothing of it when the player is put on the lane from somewhere else", () => {
    const { run, honks, bumper } = driving(5);
    run(0.5, parked(-300, { x: 200, speed: 12 }));
    run(DT, () => parked(bumper() - 6, { speed: 10 }));
    run(DT, () => parked(bumper() - 6, { speed: 10 }));
    expect(honks()).toEqual([]);
  });

  it("nothing of it when the player is put on the lane from beside it", () => {
    // The driver has seen them there, 8 m from the lane: a real move would be a cut in.
    const { run, honks, bumper } = driving(5);
    run(0.5, () => parked(bumper() - 6, { x: 9.5, speed: 10 }));
    run(DT, () => parked(bumper() - 6, { speed: 10 }));
    run(DT, () => parked(bumper() - 6, { speed: 10 }));
    expect(honks()).toEqual([]);
  });

  it("nothing of it when the car itself comes back to its lane behind the player", () => {
    const { car, run, honks } = driving(5);
    let z = -60 - 1.95 - 5 - 2.05;
    run(0.2, () => parked((z -= 10 * DT), { x: 5, speed: 10 }));
    Object.assign(car, { shift: -3 });
    run(1.2, () => parked((z -= 10 * DT), { speed: 10 }));
    expect(honks()).toEqual([]);
  });
});

/** Drivers without a street: what each one sees is given by hand. */
function drivers(count: number, temper: Temper, apart: number, seen: (i: number) => ViewAhead) {
  const honks: (Honk & { id: number; time: number })[] = [];
  let [time, id] = [0, 0];
  const cars = Array.from({ length: count }, () => {
    id = idOf(temper, id + 1);
    return { id, variant: 0, speed: 0, shift: 0, stalled: 0, honking: 0 } as TrafficCar;
  });
  const poses = cars.map((_, i) => ({ x: i * apart, z: 0, heading: 0 }));
  const horns = createHorns({
    seed: 1,
    view: (car) => seen(cars.indexOf(car)),
    onHonk: (car, _, honk) => honks.push({ ...honk, id: car.id, time }),
    onGiveUp: () => undefined,
  });
  const body: Obstacle = { x: 0, z: 0, radius: 2, player: true, speed: 0 };
  const run = (seconds: number, player: Partial<PlayerInTraffic> = {}) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      horns.watch(DT, [{ who: ONE, body, ...player }]);
      time += DT;
      horns.step(DT, cars, poses);
    }
  };
  return { cars, poses, horns, honks, run };
}
/** Nothing ahead. */
const FREE: ViewAhead = {};
const BLOCKED: ViewAhead = {
  thing: { gap: 2, offset: 0, heading: 0, half: () => 1.3 },
};

describe("REQ-078 no concert", () => {
  it(`a car honks at most once in ${HONK_PERIOD} s, however often it is touched`, () => {
    const { cars, horns, honks, run } = drivers(1, "normal", 0, () => FREE);
    const [car] = cars;
    for (let i = 0; i < 20 / DT; i++) {
      horns.touch(car?.id ?? 0);
      run(DT);
    }
    expect(honks).toHaveLength(5);
    honks.slice(1).forEach(({ time }, i) => {
      expect(time - (honks[i]?.time ?? 0)).toBeGreaterThanOrEqual(HONK_PERIOD - 1e-9);
    });
  });

  it(`at most ${MOST_AT_ONCE} cars honk at once within ${STREET} m, but others farther away do`, () => {
    const all = (apart: number) => {
      const { cars, horns, honks, run } = drivers(3, "impatient", apart, () => FREE);
      for (const { id } of cars) horns.touch(id);
      run(DT);
      return honks.length;
    };
    expect([all(STREET / 2), all(STREET / 2 + 0.1)]).toEqual([2, 3]);
  });

  it(`at most ${MOST_PER_MINUTE} honks of impatience sound in a minute, but each danger counts`, () => {
    const { cars, horns, honks, run } = drivers(10, "impatient", 5, () => BLOCKED);
    run(60);
    expect(honks).toHaveLength(MOST_PER_MINUTE);
    horns.touch(cars[9]?.id ?? 0);
    run(DT);
    expect(honks.at(-1)).toMatchObject({ reason: "touched" });
    // A minute after the first one, the next may honk.
    run(60);
    expect(honks.filter(({ reason }) => reason === "blocked").length).toBeGreaterThan(4);
    for (const { time } of honks) {
      const minute = honks.filter((one) => one.time >= time && one.time < time + 60 - DT);
      expect(minute.filter(({ reason }) => reason === "blocked").length).toBeLessThanOrEqual(4);
    }
  });

  it("only the car behind the player is held up by them", () => {
    const one = (seen: ViewAhead, change: Partial<TrafficCar> = {}) => {
      const { cars, honks, run } = drivers(1, "normal", 0, () => seen);
      Object.assign(cars[0] as TrafficCar, change);
      run(3);
      return honks.length;
    };
    const leader = (gap: number, speed = 0) => ({ gap, car: { speed, variant: 0 } as TrafficCar });
    expect(one(BLOCKED)).toBe(1);
    expect(one(BLOCKED, { waitsFor: 5 })).toBe(0);
    expect(one(BLOCKED, { stalled: 1 })).toBe(0);
    expect(one(FREE)).toBe(0);
    // Another car stands 7.9 m or 8.1 m before the player, who queues behind it, or drives there.
    expect(one({ ...BLOCKED, leader: leader(13.9) })).toBe(0);
    expect(one({ ...BLOCKED, leader: leader(14.1) })).toBe(1);
    expect(one({ ...BLOCKED, leader: leader(13.9, 3) })).toBe(1);
  });

  it("a player whose speed nobody gives stands, and one who drives on holds up nobody", () => {
    const count = (speed: { speed?: number }) => {
      const { honks, run } = drivers(1, "normal", 0, () => BLOCKED);
      run(3, { body: { x: 0, z: 0, radius: 2, player: true, ...speed } });
      return honks.length;
    };
    expect([count({}), count({ speed: 0 }), count({ speed: 3 })]).toEqual([1, 1, 0]);
  });

  it("a frame of 0 s does not hide that the player brakes hard", () => {
    const reasons = (deceleration: number, pauses: boolean) => {
      const near: ViewAhead = { thing: { gap: 4, offset: 0, heading: 0, half: () => 1.3 } };
      const { cars, horns, honks, run } = drivers(1, "normal", 0, () => near);
      Object.assign(cars[0] as TrafficCar, { speed: 10 });
      let [z, speed] = [8, 10];
      for (let t = 0; t < 0.8; t += DT) {
        if (t > 0.2) speed -= deceleration * DT;
        z += speed * DT;
        const car = { x: 0, z, heading: 0, speed, halfLength: 2, halfWidth: 0.9 };
        run(DT, { car });
        if (pauses) horns.watch(0, [{ who: ONE, car }]);
      }
      return honks.map(({ reason }) => reason);
    };
    expect([reasons(9, false), reasons(9, true)]).toEqual([["braking"], ["braking"]]);
    expect(reasons(3, true)).toEqual([]);
  });

  it("a time without a step changes nothing, and a car that has gone is forgotten", () => {
    const { cars, horns, honks, run } = drivers(2, "normal", 5, () => BLOCKED);
    horns.watch(0, [{ who: ONE, walker: { x: 0, z: 0 } }]);
    run(1.9);
    cars.pop();
    run(0.2);
    expect(honks).toHaveLength(1);
  });
});

describe("REQ-078 a traffic car sleeps at a green light", () => {
  const asleep = (
    change: Partial<{ gap: number; speed: number; light: LightState; line: number }>,
  ): ViewAhead => {
    const { gap = 2, speed = 0, light = "green", line = 7 } = change;
    const ahead = { speed, variant: 0 } as TrafficCar;
    return { leader: { car: ahead, gap }, line: { gap: line, light } };
  };
  const taps = (temper: Temper, seen: ViewAhead, seconds: number, change = {}) => {
    const { cars, honks, run } = drivers(1, temper, 0, () => seen);
    Object.assign(cars[0] as TrafficCar, { waitsFor: 9, ...change });
    run(seconds);
    return honks.map(({ reason, pattern }) => `${reason} ${pattern}`);
  };

  it("an impatient driver taps once", () => {
    expect(taps("impatient", asleep({}), SLEEPER_SECONDS - 0.1)).toEqual([]);
    expect(taps("impatient", asleep({}), SLEEPER_SECONDS + 0.1)).toEqual(["sleeper tap"]);
    expect(taps("impatient", asleep({}), 60)).toEqual(["sleeper tap"]);
    expect(taps("normal", asleep({}), 60)).toEqual([]);
  });

  it("the tap waits while two other cars honk, and comes once then", () => {
    const seen = (i: number) => (i === 2 ? asleep({}) : FREE);
    const { cars, horns, honks, run } = drivers(3, "impatient", 5, seen);
    Object.assign(cars[2] as TrafficCar, { waitsFor: 9 });
    run(SLEEPER_SECONDS - 0.1);
    for (const { id } of cars.slice(0, 2)) horns.touch(id);
    run(0.2);
    expect(honks.map(({ reason }) => reason)).toEqual(["touched", "touched"]);
    run(20);
    expect(honks.slice(2)).toMatchObject([{ reason: "sleeper", id: cars[2]?.id }]);
  });

  it.each([
    ["at red", asleep({ light: "red" }), {}],
    ["while the car ahead rolls", asleep({ speed: 0.6 }), {}],
    ["when it is not the next one", asleep({ gap: 8.1, line: 14 }), {}],
    ["when that car is not the first at the line", asleep({ line: 14 }), {}],
    ["while the car itself rolls", asleep({}), { speed: 1 }],
    ["when it waits for nobody", asleep({}), { waitsFor: undefined }],
    ["without a car ahead", FREE, {}],
  ] as const)("nobody honks %s", (_, seen, change) => {
    expect(taps("impatient", seen, 30, change)).toEqual([]);
  });
});
