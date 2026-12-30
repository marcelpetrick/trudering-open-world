// SPDX-License-Identifier: GPL-3.0-or-later
// A street with real people and traffic for the tests of its life, and what is seen and heard of it.
import { PerspectiveCamera } from "three";
import { vi } from "vitest";
import { createNpcLayer, type NpcLayerOptions } from "../../../../src/npc";
import { pedestrianPose } from "../../../../src/npc/pedestrians";
import { createLife, type LifeOptions, type LifeWorld } from "../../../../src/npc/street/life";
import type { LongPainter } from "../../../../src/npc/street/longBubbles";
import type { XZ } from "../../../../src/npc/street/nearMiss";
import { carPose, halfLength, type TrafficCar } from "../../../../src/npc/traffic";
import { fakeCanvas, fakeContext, type Call } from "../../street/fakeCanvas";
import { graphOf, hitAt, lane } from "../fixtures";
import { ONE, picture, type ViewOfOne } from "../alone";

export const DT = 1 / 30;
export const GROUND = 3;

export function longCanvas() {
  const context: LongPainter & { calls: Call[] } = {
    ...fakeContext(),
    measureText: (text: string) => ({ width: 20 * text.length }),
  };
  return fakeCanvas(context);
}

/** A lane to the north at x = 0, and a path along it at x = 6. */
export const graph = graphOf(
  [
    lane(
      [
        [0, 0],
        [0, -900],
      ],
      30,
      [],
      { to: 0 },
    ),
  ],
  { xz: [60, 0, 60, -9000], e: [0, 1, 0] },
);

export function peopleLayer(options: Partial<NpcLayerOptions> = {}) {
  return createNpcLayer(graph, {
    heightAt: () => GROUND,
    seed: 3,
    fenceBetween: () => false,
    onShout: () => undefined,
    carRing: { min: 20, max: 200, despawn: 3000, target: 1 },
    pedestrianRing: { min: 5, max: 90, despawn: 900, target: 12 },
    ...options,
  });
}

/** The camera behind the player, who looks to the north. */
export function eyeAt({ x, z }: XZ) {
  const camera = new PerspectiveCamera(70, 1, 0.1, 500);
  camera.position.set(x, GROUND + 6, z + 12);
  camera.lookAt(x, GROUND, z - 20);
  camera.updateMatrixWorld();
  return camera;
}

export function street(
  options: Partial<NpcLayerOptions> = {},
  change: Partial<Omit<LifeWorld, "speech" | "talk" | "hush" | "click"> & LifeOptions> = {},
) {
  const layer = peopleLayer(options);
  const { simulation } = layer;
  let at: XZ = { x: 0, z: -100 };
  const state = { quiet: false, drives: false };
  const world = {
    walk: graph.walk,
    heightAt: () => GROUND,
    insideFootprint: () => false,
    players: () => [
      { who: ONE, place: () => at, drives: () => state.drives, quiet: () => state.quiet },
    ],
    bodies: () => [],
    speech: { say: vi.fn(), hush: vi.fn() },
    talk: vi.fn(),
    hush: vi.fn(),
    click: vi.fn(),
    ...change,
  } satisfies LifeWorld;
  const caught: unknown[] = [];
  const guard: LifeOptions["guard"] = {
    run(work, instead) {
      try {
        return work();
      } catch (error) {
        caught.push(error);
        return instead;
      }
    },
  };
  const life = createLife(layer, world, {
    ...{ guard, seed: 1, smoke: false, canvas: longCanvas() },
    ...change,
  });
  layer.attach(life);
  const step = (view: Partial<ViewOfOne> = {}, seconds = DT, clear = 0) => {
    picture(layer, seconds, { ...at, ...view }, eyeAt(at), clear);
  };
  const run = (seconds: number, view?: Partial<ViewOfOne>) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) step(view);
  };
  step();
  const person = (id: number) => {
    const one = simulation.pedestrians.find((each) => each.id === id);
    return one && pedestrianPose(graph.walk, one);
  };
  const [car] = simulation.cars as [TrafficCar];
  return {
    ...{ layer, simulation, life, world, state, caught, step, run, person, car },
    go: (next: XZ) => (at = next),
    heard: () => life.states.heard,
    /** The player drives past at this distance beside somebody, to the north. */
    pass(id: number, beside = 1, speed = 10) {
      state.drives = true;
      const start = person(id) ?? { x: 0, z: 0 };
      const x = start.x - beside;
      for (let z = start.z + 15; z > start.z - 12; z -= speed * DT) {
        at = { x, z };
        step({ car: { x, z, heading: Math.PI, speed } });
      }
      state.drives = false;
    },
    /** Something hits the rear end of the first car, or its side. */
    hit(kmh = 20, side = false) {
      Object.assign(car, { speed: 0 });
      const pose = carPose(graph, car);
      at = { x: pose.x + 4, z: pose.z + 8 };
      const blow = side
        ? hitAt([pose.x - 0.9, pose.z], [-1, 0], kmh)
        : hitAt([pose.x, pose.z + halfLength(car)], [0, 1], kmh);
      simulation.throwCar(car, 0, blow, true, ONE);
      return pose;
    },
  };
}
