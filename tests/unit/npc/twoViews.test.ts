// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: one layer of traffic and people for two players and two views: who crashed, who presses, and
// what each camera sees between two steps.
import { InstancedMesh, Matrix4, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { FLIGHT_STEP } from "../../../src/cars/flight";
import { createNpcLayer, type NpcLayerOptions, type NpcView } from "../../../src/npc";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { graphOf, lane, town } from "./fixtures";

const STEP = 1 / 60;
const [RED, BLUE] = [{ id: 0 }, { id: 1 }];
const ORDERS = [
  [RED, BLUE],
  [BLUE, RED],
];
const viewOf = (order: readonly { id: number }[], x = 0, z = 0): NpcView => ({
  players: order.map((who) => ({ who, x, z })),
});

/** A camera high above a place. */
function above(x = 0, z = 0) {
  const camera = new PerspectiveCamera(60, 1, 0.1, 2000);
  camera.position.set(x, 300, z + 0.01);
  camera.lookAt(x, 0, z);
  camera.updateMatrixWorld();
  return camera;
}

/** One long lane to the north with one car. */
function oneCar(options: Partial<NpcLayerOptions> = {}) {
  const points = [
    [0, 0],
    [0, -900],
  ] as const;
  const graph = graphOf([lane(points, 30, [], { to: 0 })], { xz: [], e: [] });
  const layer = createNpcLayer(graph, {
    ...{ heightAt: () => 0, seed: 3 },
    carRing: { min: 0, max: 300, despawn: 3000, target: 1 },
    ...options,
  });
  layer.step(STEP, viewOf([RED, BLUE], 0, -100), [above(0, -100)]);
  const [car] = layer.simulation.cars;
  if (!car) throw new Error("no car");
  return { layer, car, pose: () => carPose(graph, car) };
}

/** The vehicle of a player that touches the rear end of a car. */
function behind(
  { x, z, heading }: { x: number; z: number; heading: number },
  half: number,
  speed: number,
) {
  const reach = half + redHatchback.length / 2 - 0.05;
  return { x: x - reach * Math.sin(heading), z: z - reach * Math.cos(heading), heading, speed };
}

describe("REQ-104 a crash with the traffic", () => {
  it.each(ORDERS)("names who drove, and is one for each of them (first %o)", (first, second) => {
    const onCrash = vi.fn<NonNullable<NpcLayerOptions["onCrash"]>>();
    const { layer, car, pose } = oneCar({ onCrash });
    car.speed = 0;
    layer.collideCar(behind(pose(), halfLength(car), 9), redHatchback, first);
    expect(onCrash.mock.calls.map(([{ who, id }]) => [who.id, id])).toEqual([[first.id, car.id]]);
    // The other one runs into the same car in the same second: their own first contact.
    const [wreck] = layer.simulation.wrecks;
    if (!wreck) throw new Error("no wreck");
    const [box] = layer.simulation.wreckBoxes();
    if (!box) throw new Error("no box");
    const hit = () => layer.collideCar(behind(box, box.halfLength, 9), redHatchback, second);
    hit();
    hit();
    expect(onCrash.mock.calls.map(([{ who }]) => who.id)).toEqual([first.id, second.id]);
  });

  it("is only a push after one player alone has pressed long enough", () => {
    const pushed = (players: readonly { id: number }[]) => {
      const { layer, car, pose } = oneCar();
      for (let t = 0; t < 0.4; t += FLIGHT_STEP * players.length) {
        car.speed = 0;
        for (const who of players)
          layer.collideCar(behind(pose(), halfLength(car), 1), redHatchback, who);
      }
      return layer.simulation.cars.length === 0;
    };
    expect(pushed([RED])).toBe(true);
    expect(pushed([RED, BLUE])).toBe(false);
  });
});

describe("REQ-104 two views in one picture", () => {
  const instanced = ({ object3d }: ReturnType<typeof createNpcLayer>, name: string) => {
    const mesh = object3d.children.find((child) => child.name === name);
    return mesh as InstancedMesh;
  };
  const placesOf = (mesh: InstancedMesh) =>
    Array.from({ length: mesh.count }, (_, slot) => {
      const at = new Matrix4();
      mesh.getMatrixAt(slot, at);
      return new Vector3().setFromMatrixPosition(at);
    });
  const carsOf = (layer: ReturnType<typeof createNpcLayer>) =>
    ["NPC cars 0", "NPC cars 1"].flatMap((name) => placesOf(instanced(layer, name)));

  it("each draw what their own camera sees, and move nobody on", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    const [here, away] = [above(), above(5000)];
    expect(layer.begun).toBe(false);
    layer.step(STEP, viewOf([RED, BLUE]), [here, away]);
    expect(layer.begun).toBe(true);
    const before = JSON.stringify(layer.simulation.states());
    const show = (camera: PerspectiveCamera) => {
      layer.show({ camera, seconds: STEP, share: 1 });
      return [layer.stats.drawnCars, layer.stats.drawnPedestrians];
    };
    const [cars = 0, people = 0] = show(here);
    expect(cars).toBeGreaterThan(0);
    expect(people).toBe(50);
    expect(show(away)).toEqual([0, 0]);
    expect(show(here)).toEqual([cars, people]);
    expect(JSON.stringify(layer.simulation.states())).toBe(before);
  });

  it("ask once for each picture where everybody stands", () => {
    let looks = 0;
    const heightAt = () => {
      looks += 1;
      return 0.5;
    };
    const layer = createNpcLayer(town(), { heightAt, seed: 4 });
    const [red, blue] = [above(), above(10)];
    const view = viewOf([RED, BLUE]);
    layer.step(STEP, view, [red, blue]);
    const show = (camera: PerspectiveCamera, share: number) => {
      const from = looks;
      layer.show({ camera, seconds: STEP, share });
      return looks - from;
    };
    const { cars, pedestrians } = layer.simulation;
    const everybody = cars.length + pedestrians.length;
    expect(everybody).toBeGreaterThan(50);
    expect([show(red, 0.5), show(blue, 0.5)]).toEqual([everybody, 0]);
    const people = placesOf(instanced(layer, "NPC people"));
    expect(people.length).toBeGreaterThan(20);
    expect(new Set(people.map(({ y }) => y))).toEqual(new Set([0.5]));
    // The next picture: the first camera comes again, or more time has passed, or a step has come.
    expect([show(red, 0.5), show(blue, 0.5)]).toEqual([everybody, 0]);
    expect([show(blue, 0.7), show(red, 0.7)]).toEqual([everybody, 0]);
    layer.step(STEP, view, []);
    const { length } = [...layer.simulation.cars, ...layer.simulation.pedestrians];
    expect(show(above(20), 0.7)).toBe(length);
  });

  it("draw a car on its way from the step before to the last one", () => {
    const { layer, car, pose } = oneCar();
    car.speed = 10;
    const from = pose();
    const camera = above(0, from.z);
    layer.step(STEP, viewOf([RED], 0, from.z), [camera]);
    const to = pose();
    expect(from.z - to.z).toBeGreaterThan(0.1);
    const drawn = (share: number) => {
      layer.show({ camera, seconds: STEP, share });
      return carsOf(layer)[0]?.z;
    };
    expect(drawn(0)).toBeCloseTo(from.z, 3);
    expect(drawn(0.5)).toBeCloseTo((from.z + to.z) / 2, 3);
    expect(drawn(1)).toBeCloseTo(to.z, 3);
  });

  it("draw people and drivers on their way, too", () => {
    const graph = town();
    const layer = createNpcLayer(graph, { heightAt: () => 0, seed: 4 });
    const camera = above();
    for (let i = 0; i < 60; i++) layer.step(STEP, viewOf([RED]), [camera]);
    const poses = () => layer.simulation.pedestrians.map((one) => pedestrianPose(graph.walk, one));
    const before = poses();
    layer.step(STEP, viewOf([RED]), [camera]);
    const after = poses();
    layer.show({ camera, seconds: STEP, share: 0.5 });
    const people = placesOf(instanced(layer, "NPC people"));
    const middle = before.map(({ x, z }, i) => {
      const to = after[i] ?? { x, z };
      return { x: (x + to.x) / 2, z: (z + to.z) / 2 };
    });
    expect(people.length).toBeGreaterThan(50);
    for (const { x, z } of people)
      expect(Math.min(...middle.map((one) => Math.hypot(one.x - x, one.z - z)))).toBeLessThan(1e-3);
  });

  it("draw a car that was hit on its way, too", () => {
    const { layer, car, pose } = oneCar();
    car.speed = 0;
    layer.collideCar(behind(pose(), halfLength(car), 15), redHatchback, BLUE);
    const [wreck] = layer.simulation.wrecks;
    if (!wreck) throw new Error("no wreck");
    const camera = above(wreck.body.x, wreck.body.z);
    const step = () => layer.step(STEP, viewOf([RED], 0, wreck.body.z), [camera]);
    step();
    const from = wreck.body.z;
    step();
    const to = wreck.body.z;
    expect(Math.abs(to - from)).toBeGreaterThan(0.01);
    const mesh = layer.object3d.children.find(({ name }) => name === "NPC wreck");
    const drawn = (share: number) => {
      layer.show({ camera, seconds: STEP, share });
      mesh?.updateMatrix();
      return new Vector3().setFromMatrixPosition(mesh?.matrix ?? new Matrix4()).z;
    };
    const last = drawn(1);
    expect(drawn(0) - last).toBeCloseTo(from - to, 4);
    expect(drawn(0.5) - last).toBeCloseTo((from - to) / 2, 4);
  });
});
