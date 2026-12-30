// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a felled trunk on the street and a shoved parked car are in the way of the traffic.
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { boxContact, circleOutOfBox, type Box } from "../../../src/cars/collision";
import { bodyBox, createBody, type Body } from "../../../src/cars/flight";
import { PERSON_RADIUS, pedestrianPose } from "../../../src/npc/pedestrians";
import type { WreckEvent } from "../../../src/cars/pileup";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { BLOCKED_PASS_SECONDS, halfLength, type TrafficCar } from "../../../src/npc/traffic";
import { alone } from "./alone";
import { graphOf, lane, straight, town } from "./fixtures";

const DT = 1 / 30;
const nobody = { min: 20, max: 100, despawn: 200, target: 0 };
const trunk = (x: number, z: number): Box => ({
  ...{ x, z, heading: Math.PI / 2 },
  ...{ halfLength: 0.9, halfWidth: 0.4 },
});

describe("what lies on the street (REQ-059)", () => {
  it("stops the traffic, until it is cleared away", () => {
    const npc = createNpcSimulation(straight(), {
      carRing: { min: 40, max: 150, despawn: 400, target: 1 },
      pedestrianRing: nobody,
    });
    npc.step(DT, alone({ x: 0, z: -130 }));
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { s: 140, speed: 50 / 3.6 });
    const lying = [trunk(-1.8, -200), trunk(0, -200), trunk(1.8, -200)];
    npc.step(3 * BLOCKED_PASS_SECONDS + 10, alone({ x: 0, z: -130, lying }));
    expect(car.speed).toBeLessThan(0.1);
    // It stops close before it, and not in it.
    const gap = 200 - 0.4 - (car.s + halfLength(car));
    expect(gap).toBeGreaterThan(1);
    expect(gap).toBeLessThan(4);
    expect(npc.events).toEqual([]);
    npc.step(8, alone({ x: 0, z: -130, lying: [trunk(6, -200)] }));
    expect(car.s).toBeGreaterThan(200);
  });

  /** A street with a lane each way, and a thing on the right one. */
  function beside() {
    const lanes = [0, -3].map((x, id) => {
      const way = [[x, 0] as const, [x, -400] as const];
      return lane(id === 0 ? way : way.toReversed(), 50, [], { to: id });
    });
    return { graph: graphOf(lanes), view: { x: 0, z: -130, lying: [trunk(0.6, -200)] } };
  }

  it("is passed by the traffic when it leaves the other lane free", () => {
    const { graph, view } = beside();
    const npc = createNpcSimulation(graph, {
      carRing: { min: 40, max: 150, despawn: 400, target: 1 },
      pedestrianRing: nobody,
    });
    npc.step(DT, alone({ x: 0, z: -130 }));
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { lane: 0, s: 160, speed: 50 / 3.6 });
    npc.step(BLOCKED_PASS_SECONDS, alone(view));
    expect(car.s).toBeLessThan(200);
    npc.step(12, alone(view));
    expect(car.s).toBeGreaterThan(205);
    expect(npc.events).toMatchObject([{ kind: "pass", id: car.id }]);
  });

  /** A traffic car that stands at (0, -200), and a car that slides at it from the side. */
  function sideHit(vx: number, options: NpcOptions = {}) {
    const npc = createNpcSimulation(straight(), {
      carRing: { min: 40, max: 150, despawn: 400, target: 1 },
      pedestrianRing: nobody,
      ...options,
    });
    npc.step(DT, alone({ x: 0, z: -130 }));
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { s: 200, speed: 0, stalled: 60, variant: 0 });
    const pose = { x: 1.9, z: -200, heading: 0 };
    const body = createBody({ ...pose, speed: 0 }, CAR_SHAPES[0], 0);
    body.vx = vx;
    const box = { ...pose, halfLength: body.halfLength, halfWidth: body.halfWidth };
    const step = (seconds = DT) =>
      npc.step(seconds, alone({ x: 0, z: -130, lying: [{ ...box, x: body.x, sliding: body }] }));
    const touches = () =>
      npc.carBoxes().some((other) => boxContact(bodyBox(body), other) !== undefined);
    return { npc, car, body, step, touches };
  }

  it("a sliding parked car stops at a traffic car and throws it off its lane", () => {
    const thrown: WreckEvent[] = [];
    const onWreck = (event: WreckEvent) => thrown.push(event);
    const { npc, car, body, step, touches } = sideHit(-6, { onWreck });
    body.x = 1.7;
    expect(touches()).toBe(true);
    step();
    // The traffic car takes over most of the speed, as in a chain hit of the pile-up.
    expect(npc.cars).toEqual([]);
    expect(npc.wrecks.map(({ id }) => id)).toEqual([car.id]);
    expect(npc.wrecks[0]?.body.vx).toBeLessThan(-3);
    expect(body.vx).toBeGreaterThan(-3);
    expect(boxContact(bodyBox(body), bodyBox(npc.wrecks[0]?.body as Body))).toBeUndefined();
    expect(thrown[0]).toMatchObject({
      ...{ kind: "thrown", id: car.id },
      dent: [expect.closeTo(-1), 0, expect.closeTo(0)],
    });
  });

  it("only stops at it when it touches it softly, or when no more wrecks may be made", () => {
    for (const [vx, options] of [
      [-0.4, {}],
      [-6, { maxWrecks: 0 }],
    ] as const) {
      const { npc, body, step, touches } = sideHit(vx, options);
      body.x = 1.7;
      step();
      expect(npc.cars).toHaveLength(1);
      expect(npc.wrecks).toEqual([]);
      expect(touches()).toBe(false);
      expect(body.vx).toBeCloseTo(0, 9);
    }
  });

  it("does not touch the traffic when it slides past or away from it", () => {
    const past = sideHit(-6);
    past.step();
    expect(past.body).toMatchObject({ x: 1.9, vx: -6 });
    expect(past.npc.cars).toHaveLength(1);
    const away = sideHit(3);
    away.body.x = 1.7;
    away.step();
    expect(away.npc.cars).toHaveLength(1);
    expect(away.touches()).toBe(false);
    expect(away.body.vx).toBe(3);
  });

  it("is passed only once it stands", () => {
    const { graph, view } = beside();
    const passes = (vz: number) => {
      const npc = createNpcSimulation(graph, {
        carRing: { min: 40, max: 150, despawn: 400, target: 1 },
        pedestrianRing: nobody,
      });
      npc.step(DT, alone({ x: 0, z: -130 }));
      Object.assign(npc.cars[0] as TrafficCar, { lane: 0, s: 160, speed: 50 / 3.6 });
      const body = createBody({ x: 0.6, z: -200, heading: 0, speed: vz }, CAR_SHAPES[0], 0);
      const lying = view.lying.map((box) => ({ ...box, sliding: body }));
      npc.step(BLOCKED_PASS_SECONDS + 9, alone({ ...view, lying }));
      return npc.events.length;
    };
    expect(passes(0)).toBe(1);
    expect(passes(-2)).toBe(0);
  });

  it("is no obstacle for cars where it lies beside the street, but people keep out of it", () => {
    const npc = createNpcSimulation(straight(), {
      carRing: { min: 20, max: 30, despawn: 400, target: 1 },
      pedestrianRing: nobody,
    });
    const beside = { ...trunk(0, -130), offStreet: true };
    npc.step(DT, alone({ x: 0, z: -100, lying: [beside] }));
    const [car] = npc.cars;
    if (!car) throw new Error("it keeps new cars away");
    Object.assign(car, { s: 100, speed: 30 / 3.6 });
    npc.step(6, alone({ x: 0, z: -100, lying: [beside] }));
    expect(car.s).toBeGreaterThan(140);

    const graph = town();
    const crowd = createNpcSimulation(graph, { seed: 4 });
    crowd.step(DT, alone({ x: 0, z: 0 }));
    const [person] = crowd.pedestrians;
    if (!person) throw new Error("no people");
    const here = pedestrianPose(graph.walk, person);
    const onTop = { ...trunk(here.x + 0.2, here.z), offStreet: true };
    crowd.step(0.3, alone({ x: 0, z: 0, lying: [onTop] }));
    const { x, z } = pedestrianPose(graph.walk, person);
    expect(circleOutOfBox(x, z, PERSON_RADIUS, onTop)).toBeUndefined();
  });

  it.each([4, 12, 25, 40])("never slides over somebody at %i m/s, also when it turns", (speed) => {
    const graph = town();
    for (const [aside, turn] of [
      [0, 0],
      [0.6, 0.7],
      [-0.8, -0.9],
      [0.3, Math.PI / 2],
    ] as const) {
      const npc = createNpcSimulation(graph, {
        seed: 4,
        carRing: nobody,
        pedestrianRing: { min: 20, max: 100, despawn: 200, target: 1 },
      });
      npc.step(DT, alone({ x: 0, z: 0 }));
      const [person] = npc.pedestrians;
      if (!person) throw new Error("no people");
      const here = pedestrianPose(graph.walk, person);
      // The car comes from 6 m away and slides past on both sides of them.
      const pose = { x: here.x - 6, z: here.z + aside, heading: Math.PI / 2 + turn };
      const body = createBody({ ...pose, speed: 0 }, CAR_SHAPES[0], 0);
      body.vx = speed;
      let deepest = 0;
      while (body.x < here.x + 6) {
        body.x += speed * DT;
        const box = bodyBox(body);
        npc.step(DT, alone({ x: 0, z: 0, lying: [{ ...box, sliding: body }] }));
        const { x, z } = pedestrianPose(graph.walk, person);
        const out = circleOutOfBox(x, z, PERSON_RADIUS, box);
        if (out) deepest = Math.max(deepest, Math.hypot(out.x - x, out.z - z));
      }
      expect({ aside, deepest }).toEqual({ aside, deepest: 0 });
    }
  });

  it("keeps new cars 25 m away and people out of it", () => {
    const spawned = (lying: readonly Box[]) => {
      const npc = createNpcSimulation(straight(), {
        carRing: { min: 20, max: 30, despawn: 200, target: 1 },
        pedestrianRing: nobody,
      });
      npc.step(DT, alone({ x: 0, z: -100, lying }));
      return npc.cars.length;
    };
    expect(spawned([])).toBe(1);
    expect(spawned([trunk(90, 0), trunk(0, -97.5)])).toBe(0);
    expect(spawned([trunk(26, -97.5)])).toBe(1);

    const graph = town();
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(DT, alone({ x: 0, z: 0 }));
    const [person] = npc.pedestrians;
    if (!person) throw new Error("no people");
    const here = pedestrianPose(graph.walk, person);
    const onTop = trunk(here.x + 0.2, here.z);
    npc.step(0.3, alone({ x: 0, z: 0, lying: [onTop] }));
    const moved = pedestrianPose(graph.walk, person);
    expect(circleOutOfBox(moved.x, moved.z, PERSON_RADIUS, onTop)).toBeUndefined();
  });
});
