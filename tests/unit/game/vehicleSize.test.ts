// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: getting in and out, the camera and the ejection fit the size of each vehicle.
import { describe, expect, it } from "vitest";
import { Box3 } from "three";
import { updateChaseCamera } from "../../../src/car/camera";
import { ejectSpot } from "../../../src/car/session";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, tank, VEHICLES } from "../../../src/car/spec";
import { createAnyVehicle } from "../car/anyVehicle";
import { createCollider } from "../../../src/game/collision";
import {
  canEnterCar,
  distanceToCar,
  ENTER_DISTANCE,
  exitPlacement,
  modeWords,
  PLANE_CLEARANCE,
  planeStart,
  walkerCollision,
} from "../../../src/game/mode";

import { launchPlane, PLANE_RADIUS } from "../../../src/plane/flight";
import { createSolids } from "../../../src/plane/solids";
import { modeText } from "../text/lines";

const parked = { x: 0, z: 0, heading: 0 };
const RADIUS = 0.35;

describe("the size of the vehicle", () => {
  it.each(VEHICLES)("$id: the player gets in within 4 m of its body", (spec) => {
    const beside = (gap: number) => ({ x: spec.width / 2 + gap, z: 0 });
    const ahead = (gap: number) => ({ x: 0, z: spec.length / 2 + gap });
    for (const place of [beside, ahead]) {
      expect(distanceToCar(place(1), parked, spec)).toBeCloseTo(1, 12);
      expect(canEnterCar(place(ENTER_DISTANCE), parked, spec)).toBe(true);
      expect(canEnterCar(place(ENTER_DISTANCE + 0.01), parked, spec)).toBe(false);
    }
  });

  it.each(VEHICLES)("$id: the player gets out just outside its body", (spec) => {
    const left = exitPlacement(parked, RADIUS, () => true, spec);
    expect(distanceToCar(left ?? parked, parked, spec)).toBeCloseTo(RADIUS + 0.2, 12);
    const behind = exitPlacement(parked, RADIUS, (x) => x === 0, spec);
    expect(behind?.z).toBeCloseTo(-(spec.length / 2 + RADIUS + 0.2), 12);
  });

  it("the driver of the bus gets out at its front door on the right (REQ-090)", () => {
    const out = (free: (x: number, z: number) => boolean) =>
      exitPlacement(parked, RADIUS, free, bus);
    const beside = bus.width / 2 + RADIUS + 0.2;
    expect(out(() => true)).toEqual({ x: -beside, z: 4.35 });
    // Beside a wall the driver takes the ways of every vehicle, the left side first.
    expect(out((x) => x > 0)).toEqual({ x: beside, z: 0.4 });
    expect(out((_x, z) => z < 0)?.z).toBeCloseTo(-(bus.length / 2 + RADIUS + 0.2), 12);
  });

  it("the walker cannot walk into the hull of the tank", () => {
    const world = createCollider([], []);
    const start = { x: tank.width / 2 + 1, z: 3 };
    const step = (size?: typeof tank) =>
      walkerCollision(world, parked, RADIUS, undefined, size)(start.x, start.z, 1.9, 3);
    expect(step(tank).x).toBeCloseTo(tank.width / 2 + RADIUS, 6);
    // The red car is shorter: nothing is there.
    expect(step().x).toBe(1.9);
  });

  it("the explosion throws the player clear of the longer hull", () => {
    const spot = (length: number) => ejectSpot(parked, () => true, { length })?.x;
    expect(spot(redHatchback.length)).toBe(3);
    expect(spot(buggy.length)).toBe(3);
    expect(spot(tank.length)).toBeCloseTo(3 + (tank.length - redHatchback.length) / 2, 12);
  });

  it("the camera of the tank is farther away, higher and slower", () => {
    const still = { ...parked, speed: 0 };
    const view = (spec: typeof tank) => updateChaseCamera(still, 10, 0, undefined, spec);
    expect(view(redHatchback).position).toEqual({ x: 0, y: 13, z: -6 });
    expect(view(tank).position).toEqual({
      x: 0,
      y: 10 + tank.camera.height,
      z: -tank.camera.distance,
    });
    expect(view(tank).lookAt.y).toBe(10 + tank.camera.target);
    const moved = { ...still, z: 1 };
    const follow = (spec: typeof tank) =>
      updateChaseCamera(moved, 10, 0.1, view(spec), spec).position.z - view(spec).position.z;
    expect(follow(tank)).toBeLessThan(0.65 * follow(redHatchback));
  });

  it.each(VEHICLES)("$id: its height is the one of its model", (spec) => {
    const model = createAnyVehicle(spec.id);
    model.place({ ...parked, speed: 0, steerAngle: 0 }, () => 0, 0);
    model.root.updateMatrixWorld(true);
    expect(new Box3().setFromObject(model.root, true).max.y).toBeCloseTo(spec.height, 1);
  });

  it.each(VEHICLES)("$id: the airplane starts clear of it (REQ-057)", (spec) => {
    const solids = createSolids({ houses: [], plants: [], groundAt: () => 0 });
    for (const heading of [0, Math.PI / 2, 2.5]) {
      const car = { x: 3, z: -2, heading };
      const { x, y, z } = launchPlane(planeStart(car, spec), heading, { solids });
      const beside = distanceToCar({ x, z }, car, spec);
      const above = y - PLANE_RADIUS - spec.height;
      expect(above >= 0 || beside >= PLANE_RADIUS).toBe(true);
    }
    // Over the red car it starts as before.
    expect(planeStart(parked, redHatchback)).toEqual({ x: 0, z: 0 });
    expect(planeStart(parked, tank).x).toBeCloseTo(tank.width / 2 + PLANE_CLEARANCE, 12);
  });

  it("the HUD names the vehicle", () => {
    expect(modeText(modeWords("car", 10))).toBe("Car · 36 km/h");
    expect(modeText(modeWords("car", 10, false, "buggy"))).toBe("Buggy · 36 km/h");
    expect(modeText(modeWords("car", -10, false, "tank"))).toBe("Tank · 36 km/h");
    expect(modeText(modeWords("car", 10, false, "bus"))).toBe("Bus · 36 km/h");
    expect(modeText(modeWords("car", 5, false, "bicycle"))).toBe("Bicycle · 18 km/h");
    expect(modeText(modeWords("walk", 0, false, "tank"))).toBe("Walk");
  });
});
