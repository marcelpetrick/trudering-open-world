// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: after a crash the driver gets out, and the car drives on or waits for the tow truck.
import { describe, expect, it, vi } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { MAX_BATTERED, createAftermath, type Around } from "../../../src/npc/aftermath";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { circleOutOfBox } from "../../../src/cars/collision";
import { DRIVER_LINES, DRIVER_RADIUS } from "../../../src/npc/drivers";
import { FLIGHT_STEP, createBody } from "../../../src/cars/flight";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { carPose, halfLength, type TrafficCar } from "../../../src/npc/traffic";
import { createPileup, type Wreck } from "../../../src/cars/pileup";
import { FLAT_HEIGHT, newPress } from "../../../src/cars/press";
import { ONE, alone, type ViewOfOne } from "./alone";
import { hitAt, straight, walkGraph } from "./fixtures";

const none = { min: 0, max: 1, despawn: 200, target: 0 };
const view: ViewOfOne = { x: 0, z: 30, canSee: () => true };

/** One car on a straight lane to the north, driving. */
function oneCar(options: Partial<NpcOptions> = {}, target = 1, max = 150) {
  const graph = straight(1500);
  const npc = createNpcSimulation(graph, {
    carRing: { min: 20, max, despawn: 3000, target },
    pedestrianRing: none,
    ...options,
  });
  npc.step(FLIGHT_STEP, alone(view));
  const [car] = npc.cars;
  if (!car) throw new Error("no car");
  const run = (seconds: number, now = view) => {
    for (let t = 0; t < seconds - 1e-9; t += FLIGHT_STEP) npc.step(FLIGHT_STEP, alone(now));
  };
  /** Something hits it at the middle of its rear end, or in its left side. */
  const hit = (kmh: number, side = false) => {
    const target = npc.cars.find(({ id }) => id === car.id) ?? car;
    const { x, z } = carPose(graph, target);
    const [point, normal] = side
      ? ([
          [x - 0.9, z],
          [-1, 0],
        ] as const)
      : ([
          [x, z + halfLength(target)],
          [0, 1],
        ] as const);
    npc.throwCar(target, 0, hitAt(point, normal, kmh), true, ONE);
  };
  return { graph, npc, car, id: car.id, run, hit };
}

const kinds = (npc: ReturnType<typeof oneCar>["npc"]) => npc.events.map(({ kind }) => kind);

describe("REQ-068 after a crash of a traffic car", () => {
  it("the driver gets out and complains, and the car drives on in its lane", () => {
    const heard: number[] = [];
    // A complaint sounds like the shout of any other person.
    const { npc, id, run, hit, graph } = oneCar({ onShout: (event) => heard.push(event.id) });
    const complaint = () => npc.events.find(({ kind }) => kind === "complain");
    hit(20);
    expect(npc.cars).toEqual([]);
    expect(npc.aftermath.waits(id)).toBe(true);
    run(8);
    const [driver] = npc.states().drivers;
    expect(driver).toMatchObject({ id });
    expect(DRIVER_LINES).toContain(driver?.shout);
    // The key of its subtitle (REQ-084).
    expect(complaint()?.line).toBe(driver?.shout);
    run(3);
    expect(npc.states().drivers[0]?.shout).toBeNull();
    run(35);
    // Once at the damage, and no second time: the player is far away (REQ-088).
    expect(heard).toEqual([id]);
    expect(kinds(npc)).toContain("driveOn");
    expect(npc.states().drivers).toEqual([]);
    expect(npc.wrecks).toEqual([]);
    const back = npc.cars.find((car) => car.id === id);
    if (!back) throw new Error("it is not in the traffic");
    expect(back.speed).toBeGreaterThan(5);
    expect(npc.aftermath.waits(id)).toBe(false);
    // Its body goes with it, upright, for the picture.
    const body = npc.aftermath.battered.get(id)?.body;
    const { x, z } = carPose(graph, back);
    expect([body?.x, body?.z, body?.y]).toEqual([x, z, body?.halfHeight]);
    expect(npc.aftermath.damageOf(id)).toMatchObject({ bumpers: ["on", "hanging"] });
  });

  it("a second crash takes it out of the traffic again, with its old damage", () => {
    const { npc, id, run, hit } = oneCar();
    hit(20);
    run(40);
    expect(npc.aftermath.battered.has(id)).toBe(true);
    hit(20);
    run(FLIGHT_STEP);
    expect(npc.aftermath.battered.has(id)).toBe(false);
    expect(npc.aftermath.waits(id)).toBe(true);
    expect(npc.aftermath.damageOf(id)?.bumpers[1]).toBe("lost");
    run(8);
    expect(npc.states().drivers).toHaveLength(1);
  });

  it("a car hit too hard waits for the tow truck, which comes when nobody looks", () => {
    const { npc, id, run, hit } = oneCar();
    hit(90);
    run(60);
    expect(npc.wrecks.map((wreck) => wreck.id)).toEqual([id]);
    expect(npc.states().drivers).toMatchObject([{ id, stage: "look", shout: null }]);
    run(2, { ...view, canSee: () => false });
    expect(npc.wrecks).toEqual([]);
    run(1);
    expect(npc.states().drivers).toEqual([]);
    expect(npc.aftermath.damageOf(id)).toBeUndefined();
  });

  it("a car that finds no way out gives up, and its driver gets out again", () => {
    // Something stands round it once it stands: no move is free.
    let shut = false;
    const { npc, id, run, hit } = oneCar({
      wall: ({ x, z }) => (shut ? { x, z, normal: [0, 1] } : undefined),
    });
    hit(20, true);
    run(6);
    shut = true;
    run(90);
    expect(kinds(npc)).not.toContain("driveOn");
    expect(npc.wrecks).toHaveLength(1);
    expect(npc.states().drivers).toMatchObject([{ id, stage: "look" }]);
  });

  it("a car far from every lane stays where it is", () => {
    const { npc, id, run, hit } = oneCar();
    hit(20);
    const { body } = npc.wrecks[0] as (typeof npc.wrecks)[number];
    body.x += 300;
    run(50);
    expect(npc.wrecks).toHaveLength(1);
    expect(npc.states().drivers).toMatchObject([{ id, stage: "look" }]);
  });

  it("a hit on the way to the lane stops it, and the driver gets out again", () => {
    const { npc, id, run, hit } = oneCar();
    hit(25, true);
    for (let i = 0; i < 6000 && npc.aftermath.waits(id); i++) npc.step(FLIGHT_STEP, alone(view));
    expect(npc.states().drivers).toEqual([]);
    const [wreck] = npc.wrecks;
    if (!wreck) throw new Error("no wreck");
    const { x, z } = wreck.body;
    npc.pushWreck(wreck, hitAt([x - 1, z], [-1, 0], 20), true, ONE);
    run(FLIGHT_STEP);
    expect(npc.aftermath.waits(id)).toBe(true);
    run(5);
    expect(npc.states().drivers).toMatchObject([{ id }]);
  });

  it("it waits for whoever stands in its way", () => {
    const { npc, id, run, hit } = oneCar();
    hit(25, true);
    for (let i = 0; i < 6000 && npc.aftermath.waits(id); i++) npc.step(FLIGHT_STEP, alone(view));
    const { x, z } = npc.wrecks[0]?.body as { x: number; z: number };
    // The walker stands right in front of it and behind it stands the player's car.
    const car = { x, z: z + 5.2, heading: Math.PI, speed: 0 };
    run(5, { ...view, walker: { x, z: z - 3 }, car });
    const now = npc.wrecks[0]?.body;
    expect(Math.hypot((now?.x ?? 0) - x, (now?.z ?? 0) - z)).toBeLessThan(1);
  });

  it("the driver of a car under a tank is out at once and is not touched", () => {
    const { npc, graph, car } = oneCar();
    const { x, z } = carPose(graph, car);
    const hull = { x, z: z + 5, heading: Math.PI, speed: 5 };
    npc.crushCars(hull, tank, ONE);
    for (let t = 0; t < 3; t += FLIGHT_STEP) {
      hull.z -= 5 * FLIGHT_STEP;
      npc.crushCars(hull, tank, ONE);
      npc.step(FLIGHT_STEP, alone({ ...view, car: hull, vehicle: tank }));
      if (!npc.wrecks[0]?.press) continue;
      const [driver] = npc.states().drivers;
      if (!driver) throw new Error("the driver is still inside");
      const box = { ...hull, halfLength: tank.length / 2, halfWidth: tank.width / 2 };
      expect(circleOutOfBox(driver.x, driver.z, DRIVER_RADIUS - 0.05, box)).toBeUndefined();
    }
    expect(npc.states().wrecks[0]?.height).toBeLessThan(FLAT_HEIGHT);
  });

  /** The first of two cars on one lane stands; the tank drives over it as far as `until` (m). */
  function pressedAhead(until: number) {
    const { npc, graph, run } = oneCar({}, 2);
    const [first, second] = [...npc.cars].sort((a, b) => b.s - a.s) as [TrafficCar, TrafficCar];
    const at = carPose(graph, first);
    first.speed = 0;
    npc.crushCars({ x: at.x, z: at.z + 4, heading: Math.PI, speed: 5 }, tank, ONE);
    // The driver gets out in the next step, and the car slides on a little.
    run(1);
    const [wreck] = npc.wrecks;
    if (npc.wrecks.length !== 1 || !wreck?.press) throw new Error("not one pressed car");
    const { x, z } = wreck.body;
    for (let way = 6; way >= until; way -= 0.1)
      npc.crushCars({ x, z: z + way, heading: Math.PI, speed: 5 }, tank, ONE);
    /** How far (m) the second car has got past the pressed one, which lies in the north. */
    const past = () => wreck.body.z - carPose(graph, second).z;
    return { npc, run, past, id: wreck.id };
  }

  it("a car that a tank has pressed flat does not stop the traffic on a single lane (REQ-082)", () => {
    const flat = pressedAhead(-6);
    expect(flat.npc.states().wrecks[0]?.height).toBeLessThan(FLAT_HEIGHT);
    expect(flat.past()).toBeLessThan(-10);
    flat.run(25);
    expect(flat.npc.wrecks.map(({ id }) => id)).toEqual([flat.id]);
    expect(flat.past()).toBeGreaterThan(10);
    // Half pressed it still stands in the way.
    const half = pressedAhead(4);
    expect(half.npc.states().wrecks[0]?.height).toBeGreaterThan(1);
    half.run(25);
    expect(half.past()).toBeLessThan(0);
  });

  it("a tank that slides pushes the car along its way, not along its nose", () => {
    const { npc, graph, car } = oneCar();
    const { x, z } = carPose(graph, car);
    // The nose points along z, the tank slides along +x.
    npc.crushCars({ x, z, heading: 0, speed: 5, tyres: { slipAngle: -Math.PI / 2 } }, tank, ONE);
    const { vx, vz } = npc.wrecks[0]?.body as { vx: number; vz: number };
    expect(vx).toBeCloseTo(0.5, 9);
    expect(vz).toBeCloseTo(0, 12);
  });

  it("a tank at 2 m flies over a small car and presses a delivery van (REQ-077)", () => {
    const pressedAt = (variant: number, above: number) => {
      const { npc, graph, car } = oneCar();
      Object.assign(car, { variant });
      const { x, z } = carPose(graph, car);
      return npc.crushCars({ x, z, heading: 0, speed: 5, flight: { above } }, tank, ONE).length;
    };
    const [small, van] = [4, 6];
    expect([small, van].map((variant) => CAR_SHAPES[variant]?.height)).toEqual([1.48, 2.25]);
    expect([pressedAt(small, 2), pressedAt(van, 2)]).toEqual([0, 1]);
    expect([pressedAt(small, 1.4), pressedAt(van, 2.3)]).toEqual([1, 0]);
  });

  it("at most four damaged cars drive in the traffic", () => {
    expect(MAX_BATTERED).toBe(4);
    const { npc, run, graph } = oneCar({}, 5, 900);
    run(5);
    const ids = npc.cars.map(({ id }) => id).slice(0, 5);
    expect(ids).toHaveLength(5);
    for (const id of ids) {
      const target = npc.cars.find((car) => car.id === id);
      if (!target) throw new Error("gone");
      const { x, z } = carPose(graph, target);
      npc.throwCar(target, 0, hitAt([x, z + halfLength(target)], [0, 1], 12), true, ONE);
    }
    const sizes = new Set<number>();
    for (let i = 0; i < 60; i++) {
      run(1);
      sizes.add(npc.aftermath.battered.size);
    }
    expect(Math.max(...sizes)).toBe(4);
    // The fifth has got a driver who waits beside it, while the first ones are still there.
    expect(npc.wrecks).toHaveLength(1);
    // REQ-082: when others need a shape, the farthest are whole again, and drive on.
    const { battered } = npc.aftermath;
    const far = [...battered.values()].sort((a, b) => a.body.z - b.body.z);
    expect(far.length).toBeGreaterThan(1);
    const eye = { x: 0, z: far.at(-1)?.body.z ?? 0 };
    npc.aftermath.heal(far.length, [eye]);
    expect(battered.size).toBe(far.length);
    npc.aftermath.heal(1, [eye]);
    expect([...battered.keys()]).toEqual([far.at(-1)?.id]);
    const [healed] = far as [(typeof far)[number]];
    expect(npc.aftermath.damageOf(healed.id)).toBeUndefined();
    expect(npc.cars.some(({ id }) => id === healed.id)).toBe(true);
    // More wrecks than shapes leave less than none for them: all are whole again (REQ-088).
    const [wreck] = far as [Wreck];
    for (const id of [900, 901, 902]) (battered as Map<number, Wreck>).set(id, { ...wreck, id });
    npc.aftermath.heal(-2, [eye]);
    expect(battered.size).toBe(0);
  }, 20_000);

  it("people keep out of the way of the driver, and the car of the player is no wall", () => {
    const { npc, run, hit } = oneCar();
    hit(20);
    run(8, { ...view, vehicle: redHatchback });
    const [driver] = npc.states().drivers;
    const { x = 0, z = 0 } = driver ?? {};
    // The walker walks into them: they step aside.
    run(0.2, { ...view, walker: { x, z } });
    const [now] = npc.states().drivers;
    expect(Math.hypot((now?.x ?? 0) - x, (now?.z ?? 0) - z)).toBeGreaterThan(0.5);
  });
});

describe("REQ-068 the driver among the others", () => {
  it("counts as somebody outside, as the people do", () => {
    const { npc, run, hit } = oneCar();
    expect(npc.everybody()).toEqual([]);
    hit(20);
    run(8);
    const [driver] = npc.states().drivers;
    expect(npc.everybody()).toEqual([{ x: driver?.x, z: driver?.z }]);
    const crowd = createNpcSimulation(walkGraph(), {
      carRing: none,
      pedestrianRing: { min: 0, max: 100, despawn: 200, target: 5 },
    });
    crowd.step(FLIGHT_STEP, alone({ x: 0, z: 0 }));
    const people = crowd.states().pedestrians.map(({ x, z }) => ({ x, z }));
    expect(people.length).toBeGreaterThan(0);
    expect(crowd.everybody()).toEqual(people);
  });

  it("asks for the fences only round the hit cars and their drivers (CR-09)", () => {
    const asked: { x: number; z: number; reach: number }[] = [];
    const { npc, run, hit, car } = oneCar({
      fencesNear: (x, z, reach) => {
        asked.push({ x, z, reach });
        return [];
      },
    });
    run(1);
    expect(asked).toEqual([]);
    hit(20);
    run(8);
    const at = npc.wrecks[0]?.body;
    const [driver] = npc.states().drivers;
    expect(asked.slice(-2)).toMatchObject([{ x: at?.x }, { x: driver?.x }]);
    // A car that only stalls on its lane has a driver outside, too.
    asked.length = 0;
    const stalled = oneCar({ fencesNear: (x, z, reach) => (asked.push({ x, z, reach }), []) });
    stalled.npc.bump(stalled.car, { point: [0, 0], vx: 0, vz: 0 }, 9, ONE);
    stalled.run(0.1);
    expect(asked.at(-1)?.z).toBeCloseTo(carPose(stalled.graph, stalled.car).z, 6);
    expect(car).toBeDefined();
  });

  it("stops at the railing of a bridge and at a fence when they run from a car", () => {
    /** The shortest way from the middle of a lane to a railing on the shipped map (m). */
    const BESIDE = 3.76;
    /** How far past the line of the railing they get, to the right. */
    const farthest = (barrier?: "railing" | "fence") => {
      const rail = { x: 0, z: 0, heading: 0, halfLength: 2000, halfWidth: 0 };
      const options: Partial<NpcOptions> = {
        ...(barrier === "railing" && { railings: () => [rail] }),
        ...(barrier === "fence" && {
          fencesNear: (x, z, reach) => (circleOutOfBox(x, z, reach, rail) ? [rail] : []),
        }),
      };
      const { npc, run, hit } = oneCar(options);
      hit(20);
      const body = npc.wrecks[0]?.body;
      if (!body) throw new Error("no wreck");
      // The lane leads to the north, so its right side is +x.
      rail.x = body.x + BESIDE;
      let far = -Infinity;
      for (let t = 0; t < 14; t += FLIGHT_STEP) {
        const from = t < 6 ? 60 : Math.max(4.4, 60 - (t - 6) * 11);
        const speed = t >= 6 && from > 4.4 ? 11 : 0;
        const car = { x: body.x + 1.5, z: body.z + from, heading: Math.PI, speed };
        run(FLIGHT_STEP, { ...view, car });
        for (const { x } of npc.states().drivers) far = Math.max(far, x - rail.x);
      }
      return far;
    };
    expect(farthest()).toBeGreaterThan(0.1);
    expect(farthest("railing")).toBeCloseTo(-DRIVER_RADIUS, 9);
    expect(farthest("fence")).toBeCloseTo(-DRIVER_RADIUS, 9);
  });
});

describe("REQ-068 the way of a hit car back to its lane", () => {
  /** A car that stands across the lane beside it, and its aftermath, up to the step it drives. */
  function leaving(others: readonly Wreck[] = []) {
    const shape = CAR_SHAPES[1] as (typeof CAR_SHAPES)[number];
    const body = createBody({ x: 4, z: -100, heading: Math.PI / 2, speed: 0 }, shape, 0);
    body.resting = true;
    const wreck = {
      ...{ id: 1, variant: 1, paint: 0, body },
      ...{ startX: 0, startZ: 0, unseen: 0, hitAt: 0 },
    };
    const aftermath = createAftermath(straight(), { groundAt: () => 0 }, () => false, vi.fn());
    const steps = (seconds: number, people: Around["people"] = []) => {
      const { x, z } = body;
      let joined = 0;
      for (let t = 0; t < seconds; t += FLIGHT_STEP)
        joined += aftermath.step(FLIGHT_STEP, [wreck, ...others], { boxes: [], people }).length;
      return { moved: Math.hypot(body.x - x, body.z - z), joined };
    };
    for (let i = 0; i < 6000 && aftermath.waits(1); i++) steps(FLIGHT_STEP / 2);
    return { body, steps };
  }

  it("a person right in front of it and one behind it keep it where it is", () => {
    const { body, steps } = leaving();
    const near = body.halfLength + 0.45;
    const people = [near, -near].map((d) => ({ x: body.x + d, z: body.z, radius: 0.3 }));
    expect(steps(3, people)).toEqual({ moved: 0, joined: 0 });
    expect(steps(2).moved).toBeGreaterThan(0.5);
  });

  it("a pressed car right in front of it holds it back until that is flat (REQ-082)", () => {
    /** How far it gets in 2 s with a pressed car across its way, in front and behind. */
    const moved = (flat: boolean) => {
      const shape = CAR_SHAPES[1] as (typeof CAR_SHAPES)[number];
      const near = (shape.length + shape.width) / 2 + 0.35;
      const others = [4 - near, 4 + near].map((x, i): Wreck => {
        // Their drivers look at them from the other side.
        const body = createBody({ x, z: -100, heading: i * Math.PI, speed: 0 }, shape, 0);
        body.resting = true;
        const press = newPress(1);
        if (flat) press.low.fill(0.3);
        return {
          ...{ id: 2 + i, variant: 1, paint: 0, body, press },
          ...{ startX: x, startZ: -100, unseen: 0, hitAt: 0 },
        };
      });
      return leaving(others).steps(2).moved;
    };
    expect(moved(false)).toBeLessThan(0.5);
    expect(moved(true)).toBeGreaterThan(0.5);
  });

  it("with pressed cars around it, it joins its lane or gives up, and does not try for ever (REQ-082)", () => {
    /** 400 s with a pressed car so far (m) in front, or none of that but one on both sides. */
    const tries = (places: readonly number[], flat: boolean) => {
      const world = { groundAt: () => 0 };
      const aftermath = createAftermath(straight(), world, () => false, vi.fn());
      const pileup = createPileup(world);
      const pose = { x: 4, z: -100, heading: Math.PI / 2 };
      pileup.take({ id: 1, variant: 1, paint: 0, speed: 0 }, pose);
      places.forEach((way, i) => {
        const at = { x: 4 - way, z: -100, heading: way > 0 ? 0 : Math.PI };
        pileup.take({ id: 2 + i, variant: 1, paint: 0, speed: 0 }, at);
        const other = pileup.wrecks[1 + i] as Wreck;
        other.press = newPress(1);
        if (flat) other.press.low.fill(0.3);
      });
      let [starts, joined, waited] = [0, 0, true];
      for (let t = 0; t < 400 && joined === 0; t += FLIGHT_STEP) {
        pileup.step([]);
        joined += aftermath.step(FLIGHT_STEP, pileup.wrecks, { boxes: [], people: [] }).length;
        const waits = aftermath.waits(1);
        if (waited && !waits) starts += 1;
        waited = waits;
      }
      return { starts, joined };
    };
    expect(tries([], true)).toEqual({ starts: 1, joined: 1 });
    const near = 3.52;
    for (const places of [[-3.4], [-4.5], [3.4], [4.5], [near, -near]])
      expect(tries(places, true), `flat, ${places.join(" and ")} m`).toEqual({
        starts: 1,
        joined: 1,
      });
    for (const places of [[-3.6], [near, -near]])
      expect(tries(places, false).starts, `${places.join(" and ")} m`).toBe(1);
  }, 60_000);
});
