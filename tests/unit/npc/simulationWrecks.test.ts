// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039: thrown traffic cars in the simulation: they leave the lane, fly, block and free the
// lane, knock other cars away, and people keep clear of them.
import { describe, expect, it, vi } from "vitest";
import { CAR_LENGTH } from "../../../src/car/spec";
import { circleOutOfBox } from "../../../src/cars/collision";
import { FLIGHT_STEP, type Body, type PostHit } from "../../../src/cars/flight";
import { PERSON_RADIUS, pedestrianPose } from "../../../src/npc/pedestrians";
import type { WreckEvent } from "../../../src/cars/pileup";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { carPose, halfLength, type TrafficCar } from "../../../src/npc/traffic";
import { ONE, alone, type ViewOfOne } from "./alone";
import { graphOf, hitOf, lane, straight } from "./fixtures";

const DT = FLIGHT_STEP;
const none = { min: 0, max: 1, despawn: 200, target: 0 };
const cars = (target: number) => ({ min: 20, max: 150, despawn: 400, target });
const seen = () => true;
const unseen = () => false;

/** A lane north (towards -z) into a red light at z = -100, then 10 m of junction. */
function redLight(walk?: { xz: number[]; e: number[] }) {
  return graphOf(
    [
      lane(
        [
          [0, 0],
          [0, -100],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [0, -100],
          [0, -110],
        ],
        50,
        [],
        { j: 0 },
      ),
    ],
    walk,
  );
}

function settle(options: NpcOptions, graph = redLight(), view: ViewOfOne = { x: 0, z: 30 }) {
  const npc = createNpcSimulation(graph, { trafficLightState: () => "red", ...options });
  for (let t = 0; t < 30 / DT; t++) npc.step(DT, alone({ ...view, canSee: seen }));
  return { npc, graph };
}

/** The player's car beside a traffic car on its east side, driving west at kmh into it. */
function beside(pose: { x: number; z: number }, kmh: number, overlap = 0.15) {
  return {
    x: pose.x + 0.9 + CAR_LENGTH / 2 - overlap,
    z: pose.z,
    heading: -Math.PI / 2,
    speed: kmh / 3.6,
  };
}

function ram(npc: ReturnType<typeof createNpcSimulation>, player: ReturnType<typeof beside>) {
  const contact = npc.collideCar(player);
  if (!contact.hit) throw new Error("no hit");
  const hit = hitOf(contact, player);
  return { contact, thrown: npc.throwCar(contact.hit, contact.hitSpeed, hit, true, ONE) };
}

describe("thrown traffic cars in the simulation (REQ-039)", () => {
  it("a side hit at 100 km/h throws the car off its lane: it flies west as a wreck", () => {
    const events: WreckEvent[] = [];
    const { npc, graph } = settle({
      carRing: cars(1),
      pedestrianRing: none,
      onWreck: (e) => events.push(e),
    });
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    const pose = carPose(graph, car);
    const { contact, thrown } = ram(npc, beside(pose, 100));
    expect(contact.hit?.id).toBe(car.id);
    expect(contact.hitSpeed).toBe(0);
    // The red car (1250 kg) loses 1.15 times the share of the mass of the hit car (REQ-068).
    const { mass } = npc.wrecks[0]?.body as Body;
    expect(thrown?.closing).toBeCloseTo(contact.impact, 9);
    expect(thrown?.kick[0]).toBeCloseTo((1.15 * contact.impact * mass) / (1250 + mass), 6);
    expect(npc.cars).toEqual([]);
    expect(events.map(({ kind, id }) => [kind, id])).toEqual([["thrown", car.id]]);
    let wreck = npc.states().wrecks[0];
    expect(wreck).toMatchObject({ id: car.id, resting: false, face: "wheels" });
    for (let t = 0; t < 1 / DT; t++) npc.step(DT, alone({ x: 0, z: 30, canSee: seen }));
    wreck = npc.states().wrecks[0];
    expect(pose.x - (wreck?.x ?? 0)).toBeGreaterThan(8);
    expect(wreck?.peak).toBeGreaterThan(0.3);
    expect(wreck?.thrown).toBeGreaterThan(8);
    expect(npc.events.find(({ kind }) => kind === "look")).toBeUndefined();
  });

  it("keeps the traffic car moving with its own speed when it is thrown", () => {
    const npc = createNpcSimulation(straight(), { carRing: cars(1), pedestrianRing: none });
    npc.step(DT, alone({ x: 0, z: -100 }));
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    const speed = car.speed;
    expect(speed).toBeGreaterThan(5);
    const { contact, thrown } = ram(npc, beside(carPose(straight(), car), 20));
    expect(contact.hitSpeed).toBe(speed);
    expect(thrown).toBeDefined();
    // Northwards (-z) at its lane speed, less what the rub along its side takes (0.35 of the push),
    // and westwards with the push.
    const { vx, vz } = npc.wrecks[0]?.body as Body;
    expect(vx).toBeLessThan(-2);
    expect(vz).toBeCloseTo(-speed - 0.35 * vx, 6);
  });

  it("blocks the lane while it lies there and frees it once it is gone out of view", () => {
    const graph = straight();
    const npc = createNpcSimulation(graph, { carRing: cars(2), pedestrianRing: none });
    npc.step(DT, alone({ x: 0, z: 30 }));
    const [first, second] = [...npc.cars].sort((a, b) => b.s - a.s) as [TrafficCar, TrafficCar];
    // A gentle shove: the wreck stays on the lane, and the next car stops behind it.
    ram(npc, beside(carPose(graph, first), 8));
    for (let t = 0; t < 20 / DT; t++) npc.step(DT, alone({ x: 0, z: 30, canSee: seen }));
    expect(npc.states().wrecks[0]?.resting).toBe(true);
    expect(second.speed).toBeLessThan(0.1);
    expect(second.state).toBe("wait");
    const wreck = npc.states().wrecks[0];
    expect(carPose(graph, second).z - (wreck?.z ?? 0)).toBeLessThan(15);
    for (let t = 0; t < 1.2 / DT; t++) npc.step(DT, alone({ x: 0, z: 30, canSee: unseen }));
    expect(npc.states().wrecks).toEqual([]);
    for (let t = 0; t < 3 / DT; t++) npc.step(DT, alone({ x: 0, z: 30, canSee: unseen }));
    expect(npc.cars).toContain(second);
    expect(second.speed).toBeGreaterThan(2);
  });

  it("a thrown car knocks the car ahead of it away: a chain hit", () => {
    const events: WreckEvent[] = [];
    const { npc, graph } = settle({
      carRing: cars(2),
      pedestrianRing: none,
      onWreck: (e) => events.push(e),
    });
    const [front, rear] = [...npc.cars].sort((a, b) => b.s - a.s) as [TrafficCar, TrafficCar];
    const pose = carPose(graph, rear);
    // From behind (from +z) at 70 km/h, driving north.
    const player = {
      x: pose.x,
      z: pose.z + halfLength(rear) + CAR_LENGTH / 2 - 0.15,
      heading: Math.PI,
      speed: 70 / 3.6,
    };
    const contact = npc.collideCar(player);
    if (!contact.hit) throw new Error("no hit");
    npc.throwCar(contact.hit, 0, hitOf(contact, player), true, ONE);
    for (let t = 0; t < 2 / DT; t++) npc.step(DT, alone({ x: 0, z: 30, canSee: seen }));
    expect(events.filter(({ kind }) => kind === "thrown").map(({ id }) => id)).toEqual([
      rear.id,
      front.id,
    ]);
    // Both left the traffic (an empty ring fills again with new cars).
    expect(npc.cars.filter(({ id }) => id === front.id || id === rear.id)).toEqual([]);
    expect(npc.states().wrecks).toHaveLength(2);
  });

  it("people jump from a flying car's path and are never touched", () => {
    // A path 7 m east of the lane, beside the stop line.
    const graph = redLight({ xz: [70, -850, 70, -1150], e: [0, 1, 0] });
    const shouts = vi.fn();
    const { npc } = settle(
      {
        carRing: cars(1),
        pedestrianRing: { min: 0, max: 200, despawn: 400, target: 6 },
        onShout: shouts,
      },
      graph,
    );
    expect(npc.pedestrians.length).toBeGreaterThan(2);
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    // From the west side (-x) at 80 km/h: it flies east, over the path, where somebody walks.
    const pose = carPose(graph, car);
    const [person] = npc.pedestrians;
    if (!person) throw new Error("no person");
    const along = -85 - pose.z;
    person.t = person.forward ? along : 30 - along;
    const player = {
      x: pose.x - 0.9 - CAR_LENGTH / 2 + 0.15,
      z: pose.z,
      heading: Math.PI / 2,
      speed: 80 / 3.6,
    };
    const contact = npc.collideCar(player);
    if (!contact.hit) throw new Error("no hit");
    npc.throwCar(contact.hit, 0, hitOf(contact, player), true, ONE);
    let touched = 0;
    for (let t = 0; t < 3 / DT; t++) {
      npc.step(DT, alone({ x: 0, z: 30, canSee: seen }));
      const boxes = npc.wreckBoxes().filter(({ low }) => low);
      for (const person of npc.pedestrians) {
        const at = pedestrianPose(graph.walk, person);
        for (const box of boxes) if (circleOutOfBox(at.x, at.z, PERSON_RADIUS, box)) touched += 1;
      }
    }
    expect(touched).toBe(0);
    expect(npc.events.some(({ kind }) => kind === "flee")).toBe(true);
    expect(shouts).toHaveBeenCalled();
  });

  it("frees the walker and reports a hit on a wreck, which the player can push again", () => {
    const { npc, graph } = settle({ carRing: cars(1), pedestrianRing: none });
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    const pose = carPose(graph, car);
    ram(npc, beside(pose, 10));
    for (let t = 0; t < 1 / DT; t++) npc.step(DT, alone({ x: 0, z: 30, canSee: seen }));
    const [box] = npc.wreckBoxes();
    if (!box) throw new Error("no wreck");
    // Low enough to stop a walker (src/game/bodies.ts).
    expect(box.low).toBe(true);
    const player = beside(box, 30);
    const again = npc.collideCar(player);
    expect(again.hit).toBeUndefined();
    expect(again.wreck?.id).toBe(car.id);
    const wreck = again.wreck as NonNullable<typeof again.wreck>;
    expect(npc.pushWreck(wreck, hitOf(again, player), true, ONE).closing).toBeCloseTo(30 / 3.6, 5);
  });

  it("asks the wall callback for each step of a moving wreck", () => {
    const wall = vi.fn(() => undefined);
    const { npc, graph } = settle({
      carRing: cars(1),
      pedestrianRing: none,
      wall,
      groundAt: () => 2,
    });
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    ram(npc, beside(carPose(graph, car), 40));
    npc.step(DT, alone({ x: 0, z: 30 }));
    expect(wall).toHaveBeenCalledTimes(1);
    expect(npc.states().wrecks[0]?.y).toBeGreaterThan(2);
  });

  it("lets a moving wreck knock a post in its way (REQ-041)", () => {
    // A post just west of the wreck in every step; it stands, so the wreck stops at it.
    const wall = vi.fn((_from: unknown, to: { x: number; z: number }) => ({
      x: to.x,
      z: to.z,
      normal: [1, 0] as const,
      post: [to.x - 1, to.z] as const,
    }));
    const knock = vi.fn(() => "none" as const);
    const { npc, graph } = settle({ carRing: cars(1), pedestrianRing: none, wall, knock });
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    ram(npc, beside(carPose(graph, car), 40));
    const speed = -(npc.wrecks[0]?.body.vx ?? NaN);
    npc.step(DT, alone({ x: 0, z: 30 }));
    expect(knock).toHaveBeenCalledTimes(1);
    const [[hit]] = knock.mock.calls as unknown as [[PostHit]];
    expect(hit.normal).toEqual([1, 0]);
    expect(hit.travel[0]).toBeCloseTo(-1, 2);
    expect(hit.speed).toBeGreaterThan(4);
    expect(hit.speed).toBeLessThanOrEqual(speed);
  });

  it("gives the same flight for the same input", () => {
    const fly = () => {
      const { npc, graph } = settle({ carRing: cars(1), pedestrianRing: none, seed: 9 });
      ram(npc, beside(carPose(graph, npc.cars[0] as TrafficCar), 110));
      for (let t = 0; t < 4 / DT; t++) npc.step(DT, alone({ x: 0, z: 30, canSee: seen }));
      return npc.states().wrecks;
    };
    expect(fly()).toEqual(fly());
  });
});
