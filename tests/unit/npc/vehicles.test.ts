// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: traffic and people around a buggy and a tank instead of the red car (A-58).
import { Mesh, PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { createNpcLayer, type NpcCrash, type WreckFx } from "../../../src/npc";
import { POLICE_VARIANT } from "../../../src/cars/carShapes";
import type { Box } from "../../../src/cars/collision";
import {
  PERSON_RADIUS,
  createPedestrian,
  fleeRange,
  pedestrianPose,
  stepPedestrians,
  type Pedestrian,
} from "../../../src/npc/pedestrians";
import { MAX_WRECKS } from "../../../src/cars/pileup";
import { FLAT_HEIGHT, pressed } from "../../../src/cars/press";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { ONE, alone, picture } from "./alone";
import { NEAR_CARS, graphOf, town } from "./fixtures";

const DT = 1 / 30;
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });

function gap(pose: { x: number; z: number }, box: Box) {
  const fx = Math.sin(box.heading);
  const fz = Math.cos(box.heading);
  const along = Math.abs((pose.x - box.x) * fx + (pose.z - box.z) * fz) - box.halfLength;
  const side = Math.abs((pose.x - box.x) * fz - (pose.z - box.z) * fx) - box.halfWidth;
  const outside = Math.hypot(Math.max(along, 0), Math.max(side, 0));
  return (outside > 0 ? outside : Math.max(along, side)) - PERSON_RADIUS;
}

/** The tank drives east along the path of the people; the smallest gap to anyone. */
function driveTank(kmh: number, people: Pedestrian[], reverse = false) {
  let smallest = Infinity;
  /** Least distance from its line while it passes: the jump alone clears the tank. */
  let beside = Infinity;
  const speed = kmh / 3.6;
  const fled = new Set<number>();
  const size = { halfLength: tank.length / 2, halfWidth: tank.width / 2 };
  for (let step = 1; step * DT <= 90 / speed; step++) {
    const pose = {
      x: speed * step * DT,
      z: 0,
      heading: reverse ? -Math.PI / 2 : Math.PI / 2,
      speed: reverse ? -speed : speed,
    };
    stepPedestrians(walk, people, DT, {
      random: () => 0.9,
      insideFootprint: () => false,
      cars: [],
      pushers: [],
      boxes: [{ ...pose, ...size }],
      playerCars: [{ ...pose, ...size }],
      onEvent: ({ id }) => fled.add(id),
    });
    for (const someone of people) {
      const here = pedestrianPose(walk, someone);
      smallest = Math.min(smallest, gap(here, { ...pose, ...size }));
      if (Math.abs(here.x - pose.x) <= size.halfLength + PERSON_RADIUS)
        beside = Math.min(beside, Math.abs(here.z));
    }
  }
  return { smallest, beside, fled: fled.size };
}

describe("people and the tank (REQ-031)", () => {
  it.each([
    [10, false],
    [60, false],
    [25, true],
  ])("jump clear of the wide and long hull at %i km/h (reverse: %s)", (kmh, reverse) => {
    const people = [0, 1, -1, 2.2, -2.4].map((side, i) =>
      // They walk towards it.
      createPedestrian(i + 1, 0, 100 - (45 + 11 * i), false, 1.3, side, 7),
    );
    const { smallest, beside, fled } = driveTank(kmh, people, reverse);
    expect(fled).toBe(5);
    expect(smallest).toBeGreaterThan(0);
    expect(beside).toBeGreaterThan(tank.width / 2 + PERSON_RADIUS);
  });

  it("are warned as much earlier as the hull is longer", () => {
    const longer = (tank.length - redHatchback.length) / 2;
    expect(fleeRange(60 / 3.6, tank.length / 2)).toBeCloseTo(fleeRange(60 / 3.6) + longer, 9);
  });

  it("stand outside the box of the vehicle that the player drives", () => {
    const at = (vehicle?: VehicleSpec) => {
      const npc = createNpcSimulation(town(), {
        seed: 4,
        carRing: { min: 0, max: 1, despawn: 200, target: 0 },
      });
      npc.step(DT, alone({ x: 0, z: 0 }));
      const [first] = npc.states().pedestrians;
      if (!first) throw new Error("nobody");
      for (const person of npc.pedestrians) person.speed = 0;
      // Parked 3.2 m along: beside the red car's bumper, under the front of the tank.
      const car = { x: first.x, z: first.z - 3.2, heading: 0, speed: 0 };
      for (let i = 0; i < 12; i++)
        npc.step(DT, alone({ x: 0, z: 0, car, ...(vehicle && { vehicle }) }));
      const now = npc.states().pedestrians.find(({ id }) => id === first.id);
      return Math.hypot((now?.x ?? 0) - first.x, (now?.z ?? 0) - first.z);
    };
    expect(at()).toBeLessThan(0.2);
    expect(at(buggy)).toBeLessThan(0.2);
    expect(at(tank)).toBeGreaterThan(0.8);
  });
});

function above() {
  const view = new PerspectiveCamera(60, 1, 0.1, 2000);
  view.position.set(0, 600, 0.01);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld();
  return view;
}

/** A layer with traffic, and a vehicle that drives head-on into car `index` at `kmh`. */
function ram(vehicle: VehicleSpec = redHatchback, kmh: number, index = 0, maxWrecks = MAX_WRECKS) {
  const crashes: NpcCrash[] = [];
  const fx: WreckFx[] = [];
  const layer = createNpcLayer(town(), {
    heightAt: () => 0,
    ...{ seed: 4, carRing: NEAR_CARS, maxWrecks },
    onCrash: (crash) => crashes.push(crash),
    onWreck: (event) => fx.push(event),
  });
  picture(layer, 1 / 60, { x: 0, z: 0 }, above());
  const box = layer.simulation.carBoxes()[index];
  const target = layer.simulation.cars[index];
  if (!box || !target) throw new Error("no car");
  target.speed = 0;
  const reach = vehicle.length / 2 + box.halfLength - 0.05;
  const car = {
    x: box.x + reach * Math.sin(box.heading),
    z: box.z + reach * Math.cos(box.heading),
    heading: box.heading + Math.PI,
    speed: kmh / 3.6,
  };
  return { layer, crashes, fx, car, id: target.id, after: layer.collideCar(car, vehicle, ONE) };
}

describe("traffic cars and the mass of the vehicle", () => {
  it("throws the car by the masses: a light buggy loses more speed than the red car (REQ-068)", () => {
    const red = ram(undefined, 50);
    expect(ram(redHatchback, 50).after).toEqual(red.after);
    expect(red.crashes).toHaveLength(1);
    // The mass of the hit car counts, and a hit bounces by 0.15 (REQ-068).
    const hit = red.layer.simulation.wrecks[0]?.body.mass ?? 0;
    const lost = (mass: number) => (1.15 * hit) / (mass + hit);
    expect(red.after.speed).toBeCloseTo((50 / 3.6) * (1 - lost(redHatchback.mass)), 6);
    const light = ram(buggy, 50);
    expect(light.after.speed).toBeCloseTo((50 / 3.6) * (1 - lost(buggy.mass)), 6);
    expect(light.after.speed).toBeLessThan(red.after.speed);
    expect(light.layer.simulation.wrecks[0]?.press).toBeUndefined();
    const speed = (layer: typeof red.layer) => layer.simulation.states().wrecks[0]?.speed ?? 0;
    expect(speed(light.layer)).toBeCloseTo(
      ((1.15 * buggy.mass) / (buggy.mass + hit)) * (50 / 3.6),
      6,
    );
    expect(speed(light.layer)).toBeLessThan(speed(red.layer));
  });

  it("the tank rolls over a traffic car: it goes on in place and presses the car flat", () => {
    const { layer, crashes, fx, car, id, after } = ram(tank, 50);
    expect([after.x, after.z]).toEqual([car.x, car.z]);
    expect(after.speed).toBeGreaterThan(0.97 * car.speed);
    expect(after.speed).toBeLessThan(car.speed);
    expect(crashes).toEqual([expect.objectContaining({ id, kind: "car" })]);
    expect(crashes[0]?.impactSpeed).toBeCloseTo(50 / 3.6, 6);
    // Its windows break (the hit of the effects).
    expect(fx.map(({ kind }) => kind)).toContain("hit");
    expect(layer.simulation.cars.some((other) => other.id === id)).toBe(false);
    // Once under the hull it is no obstacle for the tank, but one for the others until it is flat.
    expect(layer.collideCar(after, tank, ONE)).toBe(after);
    const [flat] = layer.simulation.wreckBoxes();
    const red = { ...after, x: flat?.x ?? 0, z: flat?.z ?? 0 };
    expect(layer.collideCar(red, redHatchback, ONE)).not.toEqual(red);
    picture(layer, 1 / 60, { x: 0, z: 0 }, above());
    const mesh = layer.object3d.children.find(({ name }) => name === "NPC wreck") as Mesh;
    const highest = () => {
      const points = mesh.geometry.getAttribute("position");
      return Math.max(...Array.from({ length: points.count }, (_, i) => points.getY(i)));
    };
    const whole = highest();
    expect(whole).toBeGreaterThan(1.3);
    // It lies where it was hit while the tank drives over it, first the end that faces the tank.
    const height = () => layer.simulation.wreckBoxes()[0]?.height ?? 0;
    const [heights, reach] = [[height()], 9];
    let hull = after;
    for (let way = 0; way < 2 * reach; way += (car.speed * 1) / 60) {
      hull = {
        ...hull,
        x: hull.x + (Math.sin(hull.heading) * car.speed) / 60,
        z: hull.z + (Math.cos(hull.heading) * car.speed) / 60,
      };
      hull = layer.collideCar(hull, tank, ONE);
      picture(layer, 1 / 60, { x: 0, z: 0 }, above());
      heights.push(height());
    }
    expect(heights.every((now, i) => i === 0 || now <= (heights[i - 1] as number))).toBe(true);
    expect(height()).toBeLessThan(FLAT_HEIGHT);
    const [under] = layer.simulation.wreckBoxes();
    const over = { ...red, x: under?.x ?? 0, z: under?.z ?? 0 };
    expect(layer.collideCar(over, redHatchback, ONE)).toBe(over);
    expect(highest()).toBeLessThan(FLAT_HEIGHT + 0.03);
    expect(mesh.scale.toArray()).toEqual([1, 1, 1]);
    expect(mesh.position.y).toBeCloseTo(0, 2);
    // It was not pushed along in front of the tank.
    expect(layer.simulation.states().wrecks[0]?.thrown).toBeLessThan(1);
  });

  it("a car is whole until its driver is out (REQ-082)", () => {
    const { layer, car } = ram(tank, 20);
    const [wreck] = layer.simulation.wrecks;
    if (!wreck?.press) throw new Error("no pressed car");
    // The tank already stands in the middle of the car, but the driver still sits in it.
    const on = { ...car, x: wreck.body.x, z: wreck.body.z };
    layer.collideCar(on, tank, ONE);
    expect(layer.simulation.aftermath.drivers).toEqual([]);
    expect([wreck.press.version, pressed(wreck.press)]).toEqual([0, 0]);
    picture(layer, 1 / 60, { x: 0, z: 0 }, above());
    expect(layer.simulation.aftermath.drivers).toHaveLength(1);
    layer.collideCar(on, tank, ONE);
    expect(pressed(wreck.press)).toBeGreaterThan(0.5);
  });

  it("a tank that flies over a car under it does not press it (REQ-082)", () => {
    const { layer, car } = ram(tank, 20);
    picture(layer, 1 / 60, { x: 0, z: 0 }, above());
    const [wreck] = layer.simulation.wrecks;
    if (!wreck?.press) throw new Error("no pressed car");
    const on = { ...car, x: wreck.body.x, z: wreck.body.z };
    layer.collideCar({ ...on, flight: { above: 3 } }, tank, ONE);
    expect(wreck.press.version).toBe(0);
    layer.collideCar({ ...on, flight: { above: 0.5 } }, tank, ONE);
    expect(wreck.press.version).toBe(1);
  });

  it("a slow tank rolls over a car too, without a crash", () => {
    const { layer, crashes, after, car } = ram(tank, 3);
    expect(crashes).toEqual([]);
    expect(after.speed).toBeGreaterThan(0.97 * car.speed);
    expect(layer.simulation.wrecks[0]?.press).toBeDefined();
    expect(layer.simulation.wrecks).toHaveLength(1);
  });

  it("rolls over thrown cars, also when the pile-up is full", () => {
    const { layer, car, id } = ram(undefined, 20, 0, 3);
    for (let i = 0; i < 90; i++) picture(layer, 1 / 60, { x: 0, z: 0 }, above());
    const [wreck] = layer.simulation.wreckBoxes();
    if (!wreck) throw new Error("no wreck");
    const onIt = { ...car, x: wreck.x, z: wreck.z };
    expect(layer.collideCar(onIt, tank, ONE).speed).toBeGreaterThan(0.97 * car.speed);
    expect(layer.simulation.wrecks.map((item) => item.id)).toEqual([id]);
    // More cars than the pile-up holds: no wreck in view goes (REQ-088), the tank never stops, and
    // the car too many stands still on its lane.
    // No two of them side by side, so that the tank hits one at a time.
    const boxes = layer.simulation.carBoxes();
    const single = layer.simulation.cars.filter((_, i) =>
      boxes.every((other, k) => {
        const here = boxes[i] ?? other;
        return k === i || Math.hypot(other.x - here.x, other.z - here.z) > 15;
      }),
    );
    const ids = [id, ...single.slice(0, 3).map((item) => item.id)];
    for (const next of ids.slice(1)) {
      const index = layer.simulation.cars.findIndex((item) => item.id === next);
      const box = layer.simulation.carBoxes()[index];
      if (!box) throw new Error("no car");
      const over = { x: box.x, z: box.z, heading: 0, speed: 10 };
      expect(layer.collideCar(over, tank, ONE).speed).toBeGreaterThan(9.5);
    }
    expect(layer.simulation.wrecks.map((item) => item.id)).toEqual(ids.slice(0, 3));
    const last = layer.simulation.cars.find((item) => item.id === ids[3]);
    expect(last).toMatchObject({ speed: 0, stalled: 3 });
  });

  it("a police car under the tank becomes a wreck: its driver gets out, then it is pressed (REQ-082)", () => {
    const layer = createNpcLayer(town(), {
      ...{ heightAt: () => 0, seed: 4 },
      carRing: { min: 0, max: 1, despawn: 200, target: 0 },
    });
    picture(layer, 1 / 60, { x: 0, z: 0 }, above());
    const police = { x: 40, z: 60, heading: 0.4, speed: 5 };
    layer.overrun([police, { ...police, x: 60 }]);
    const [first, second] = layer.simulation.wrecks;
    // They have numbers that no car of the traffic has.
    expect([first?.id, second?.id]).toEqual([-1, -2]);
    expect([first?.variant, first?.paint]).toEqual([POLICE_VARIANT, 0xb9bdc1]);
    const hull = { x: 40, z: 60, heading: 0, speed: 5 };
    for (let i = 0; i < 10; i++) {
      layer.collideCar(hull, tank, ONE);
      picture(layer, 1 / 60, { x: 0, z: 0 }, above());
    }
    expect(layer.simulation.aftermath.drivers.map(({ id }) => id)).toContain(-1);
    expect(first?.press && pressed(first.press)).toBeGreaterThan(0.5);
    expect(second?.press).toBeUndefined();
    // Nothing disappears in view, so the last ones are over the limit: ask for room before (REQ-088).
    for (let i = 2; i < MAX_WRECKS; i++) {
      expect(layer.simulation.wreckRoom()).toBe(true);
      layer.overrun([police]);
    }
    expect(layer.simulation.wreckRoom()).toBe(false);
    layer.overrun([police]);
    expect(layer.simulation.wrecks.map(({ id }) => id)).toEqual(
      Array.from({ length: MAX_WRECKS + 1 }, (_, i) => -1 - i),
    );
  });

  it("tells people of a crash with a tank as of any other", () => {
    const { layer } = ram(tank, 50);
    const alarm = vi.spyOn(layer.simulation, "alarm");
    const [box] = layer.simulation.carBoxes();
    if (!box) throw new Error("no car");
    layer.collideCar({ x: box.x, z: box.z, heading: 0, speed: 10 }, tank, ONE);
    expect(alarm).toHaveBeenCalledTimes(1);
    expect(layer.collideCar({ x: 9999, z: 9999, heading: 0, speed: 10 }, tank, ONE).speed).toBe(10);
  });
});
