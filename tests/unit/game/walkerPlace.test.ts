// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066, REQ-068, REQ-080: the walker meets every car where it is now, and is put somewhere whole.
import { describe, expect, it, vi } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { createBodies, type BodySources, type OwnVehicle } from "../../../src/game/bodies";
import { createCollider } from "../../../src/game/collision";
import { distanceToCar } from "../../../src/game/mode";
import { RADIUS, blendWalker, spawnWalker, stepWalker } from "../../../src/game/walker";
import { createWalkerWorld, standWalker } from "../../../src/game/walkerPlace";
import type { PicnicState } from "../../../src/picnic/state";
import { NOTHING } from "./nothing";

const site = { x: 0, z: 0, yaw: 0, ground: () => 0 };
const picnic: PicnicState = { phase: "sitting", tick: 0, site, pourOnPack: 0 };
const box = { x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 1 };
const FAR: OwnVehicle = { car: { x: 90, z: 0, heading: 0, speed: 0 }, spec: redHatchback };

function setup(first: OwnVehicle = FAR, things: Partial<BodySources> = {}) {
  const now = { vehicle: first };
  const vehicle = () => now.vehicle;
  const observe = vi.fn();
  const world = createWalkerWorld({
    collider: createCollider([], []),
    contains: (x) => x < 100,
    heightAt: (x) => x / 10,
    ...{ vehicle, observe },
    bodiesNow: createBodies({ ...NOTHING, vehicle, ...things }),
  });
  /** Walks from x = -5 along z = 0 towards +x for 10 s. */
  const walk = () => {
    let walker = spawnWalker(-5, 0, Math.PI / 2, world);
    for (let step = 0; step < 600; step++)
      walker = stepWalker(walker, { forward: 1, strafe: 0, run: false }, Math.PI / 2, world);
    return walker.x;
  };
  return { world, now, observe, walk };
}

describe("the world of the walker", () => {
  it("reads the vehicle of the player as it is now: its place and its size", () => {
    const { walk, now, world } = setup({ ...FAR, car: { ...FAR.car, x: 0 } });
    expect(walk()).toBeCloseTo(-redHatchback.width / 2 - RADIUS, 2);
    // It drives away: nothing stands there any more, without a word to the walker.
    now.vehicle = FAR;
    expect(walk()).toBeGreaterThan(5);
    // It comes back as a tank.
    now.vehicle = { spec: tank, car: { ...FAR.car, x: 0 } };
    expect(walk()).toBeCloseTo(-tank.width / 2 - RADIUS, 2);
    // Another vehicle at the same place.
    now.vehicle = { ...now.vehicle, spec: redHatchback };
    const { x, z } = world.resolve(-1.5, 0, -1.4, 0);
    expect(distanceToCar({ x, z }, now.vehicle.car, redHatchback)).toBeGreaterThan(RADIUS);
    expect(x).toBe(-1.4);
  });

  it.each([
    ["traffic", { traffic: () => [{ ...box, speed: 0 }] }],
    ["a wreck", { wrecks: () => [{ ...box, speed: 0, low: true }] }],
    ["a parked car", { parked: () => [box] }],
    ["the police", { police: () => [{ ...box, speed: 0 }] }],
  ] as const)("is stopped by %s", (_name, things) => {
    expect(setup(FAR, things).walk()).toBeCloseTo(-1 - RADIUS, 9);
  });

  it("is not stopped by people, the own blanket or a car in the air", () => {
    const people = () => [{ x: 0, z: 0 }];
    const wrecks = () => [{ ...box, speed: 0, low: false }];
    expect(setup(FAR, { people, wrecks, picnic: () => picnic }).walk()).toBeGreaterThan(5);
  });

  it("ends at the edge of the area, has the height of the ground and reports contacts", () => {
    const { world, observe } = setup({ ...FAR, car: { ...FAR.car, x: 0 } });
    expect(world.resolve(99.9, 0, 100.1, 0)).toEqual({ x: 99.9, z: 0 });
    expect(world.heightAt(30, 0)).toBe(3);
    expect(observe).not.toHaveBeenCalled();
    world.resolve(-1.3, 0, -1.1, 0);
    expect(observe).toHaveBeenCalledWith("blocked", expect.closeTo(12, 9));
  });
});

describe("a walker who is put somewhere", () => {
  const { world } = setup();
  const before = spawnWalker(50, 50, 0, world);

  it("stands on the ground there, and is drawn there at once", () => {
    const frame = blendWalker(before, before, 0);
    const walker = standWalker({ x: 10, z: 20 }, 1.5, world, frame);
    expect(walker).toEqual(spawnWalker(10, 20, 1.5, world));
    expect(frame).toMatchObject({ x: 10, y: 1, z: 20, heading: 1.5 });
  });

  it("hangs at a height under the parachute, over its ground", () => {
    const frame = blendWalker(before, before, 0);
    expect(standWalker({ x: 10, z: 20 }, 0, world, frame, 30)).toMatchObject({ y: 30, speed: 0 });
    expect(frame).toMatchObject({ x: 10, y: 30 });
    expect(frame.figureY).toBeCloseTo(1, 1);
  });
});
