// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-093, REQ-068, REQ-088: the bicycle runs into a traffic car: the car stays, its driver gets out
// from 5 km/h, the police hear nothing, and the rider gets away again.
import { describe, expect, it, vi } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import type { CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { bodyHeading } from "../../../src/cars/flight";
import { redHatchback } from "../../../src/car/spec";
import { createNpcLayer } from "../../../src/npc";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { ONE, picture } from "./alone";
import { straight } from "./fixtures";
import { overhead } from "./crashWorld";

const DT = 1 / 60;
const graph = straight(1500);

/** One traffic car, and the bicycle with its front wheel just in its rear end. */
function street() {
  const onCrash = vi.fn();
  const layer = createNpcLayer(graph, {
    ...{ heightAt: () => 0, onCrash },
    carRing: { min: 20, max: 150, despawn: 3000, target: 1 },
    pedestrianRing: { min: 0, max: 1, despawn: 2, target: 0 },
  });
  const camera = overhead(0, 0);
  const update = (seconds = DT) => {
    picture(layer, seconds, { x: 0, z: 30 }, camera);
  };
  update();
  const [car] = layer.simulation.cars;
  if (!car) throw new Error("no car");
  car.speed = 0;
  const bump = vi.spyOn(layer.simulation, "bump");
  const { x, z, heading } = carPose(graph, car);
  const gap = halfLength(car) + bicycle.length / 2 - 0.02;
  const at = {
    ...{ x: x - gap * Math.sin(heading), z: z - gap * Math.cos(heading), heading, steerAngle: 0 },
  };
  const touch = (kmh: number, spec = bicycle) =>
    layer.collideCar<CarState>({ ...at, speed: kmh / 3.6 }, spec, ONE);
  return { layer, car, onCrash, bump, touch, update, at };
}

describe("the soft touch of the bicycle", () => {
  it.each([
    [4.9, false],
    [5, true],
    [10, true],
    [22, true],
  ])("at %d km/h moves no car, and its driver gets out: %s", (kmh, gets) => {
    const { layer, car, onCrash, touch } = street();
    expect(Math.abs(touch(kmh).speed)).toBeLessThan(kmh / 3.6 / 2);
    expect(layer.simulation.cars).toEqual([car]);
    expect(layer.simulation.wrecks).toEqual([]);
    expect(car.speed).toBe(0);
    expect(layer.simulation.aftermath.crashOf(car.id) !== undefined).toBe(gets);
    // Nothing for the damage and the police.
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("is one crash as long as the rider presses on, and never pushes the car away", () => {
    const { layer, car, bump, touch, update } = street();
    touch(10);
    for (let i = 0; i < 120; i++) {
      update();
      touch(10);
    }
    expect(bump).toHaveBeenCalledOnce();
    expect(bump.mock.calls[0]?.[0]).toBe(car);
    expect(bump.mock.calls[0]?.[2]).toBeCloseTo(10 / 3.6, 6);
    expect(layer.simulation.wrecks).toEqual([]);
    // More than a second without a contact: the next one counts again.
    for (let i = 0; i < 70; i++) update();
    touch(10);
    expect(bump).toHaveBeenCalledTimes(2);
  });

  it("leaves a wreck where it lies", () => {
    const { layer, touch, update, bump } = street();
    touch(40, redHatchback);
    const [wreck] = layer.simulation.wrecks;
    if (!wreck) throw new Error("no wreck");
    for (let i = 0; i < 300; i++) update();
    const { x, z, halfLength: half } = wreck.body;
    const before = { x, z };
    const gap = half + bicycle.length / 2 - 0.05;
    const heading = bodyHeading(wreck.body);
    const start = { x: x - gap * Math.sin(heading), z: z - gap * Math.cos(heading) };
    const stopped = layer.collideCar({ ...start, heading, speed: 6 }, bicycle, ONE);
    expect(stopped.speed).toBeLessThan(6);
    expect({ x: wreck.body.x, z: wreck.body.z }).toEqual(before);
    expect(bump).not.toHaveBeenCalled();
  });

  it("lets the rider roll back within 3 s", () => {
    const { layer, at, update } = street();
    let session = newCarSession(at);
    session = { ...session, car: { ...session.car, speed: 3 } };
    const input = { throttle: -1, steer: 0, brake: false, handbrake: false };
    for (let i = 0; i < 180; i++) {
      const grid = { cells: new Map(), cellSize: 12 } as unknown as Parameters<
        typeof stepCarSession
      >[2];
      session = stepCarSession(session, input, grid, { spawn: at, spec: bicycle }).session;
      session = { ...session, car: layer.collideCar(session.car, bicycle, ONE) };
      update();
    }
    expect(Math.hypot(session.car.x - at.x, session.car.z - at.z)).toBeGreaterThan(1);
  });
});
