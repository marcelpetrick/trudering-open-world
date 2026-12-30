// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: how a jump looks: the wheels hang, the nose follows the path, the springs give way at the
// landing, and the camera follows calmly.
import { Mesh } from "three";
import { describe, expect, test } from "vitest";
import { updateChaseCamera } from "../../../src/car/camera";
import type { Flight } from "../../../src/car/flight";
import type { CarState } from "../../../src/car/physics";
import { buggy, redHatchback, tank } from "../../../src/car/spec";
import { createVehicleModel } from "../../../src/car/vehicles";

const STEP = 1 / 60;
const flat = () => 0;
const car = (z: number, flight?: Partial<Flight>): CarState => ({
  x: 0,
  z,
  heading: 0,
  speed: 20,
  steerAngle: 0,
  ...(flight && {
    flight: { y: 0, climb: 0, above: 0, top: 0, seconds: 0, length: 0, ...flight },
  }),
});

describe.each([redHatchback, buggy, tank])("the model of $id in a jump", ({ id }) => {
  /** Flies for `ticks` steps from 1 m with `climb` m/s, then stands on the ground again. */
  function jump(ticks: number, climb: number, after: number) {
    const model = createVehicleModel(id);
    model.place(car(0), flat, 0);
    const body = model.root.getObjectByName("body");
    if (!body) throw new Error("no body");
    const rest = body.position.y;
    const frames = [];
    for (let tick = 1; tick <= ticks + after; tick++) {
      const time = tick * STEP;
      const y = 1 + climb * time - 4.905 * time ** 2;
      const state =
        tick <= ticks ? car(tick / 3, { y, above: y, climb: climb - 9.81 * time }) : car(tick / 3);
      model.ride?.(state, flat);
      model.place(state, flat, STEP);
      frames.push({
        y: model.root.position.y,
        body: model.root.position.y + body.position.y - rest,
        pitch: 0 - body.rotation.x,
        path: y,
      });
    }
    return frames;
  }

  test("flies along its path, nose up at first and down later", () => {
    const frames = jump(50, 4, 0);
    for (const { y, path } of frames) expect(y).toBeCloseTo(path, 9);
    const { body, path } = frames[40] as (typeof frames)[number];
    expect(Math.abs(body - path)).toBeLessThan(0.05);
    expect(frames[12]?.pitch).toBeGreaterThan(0.05);
    expect(frames[49]?.pitch).toBeLessThan(-0.05);
  });

  test("the springs give way at the landing and come back", () => {
    const frames = jump(61, 4, 150);
    const landed = frames.slice(61);
    const lowest = Math.min(...landed.map(({ body }) => body));
    expect(lowest).toBeLessThan(-0.06);
    expect(lowest).toBeGreaterThan(-0.4);
    expect(landed.at(-1)?.body).toBeCloseTo(0, 1);
    expect(landed[0]?.y).toBe(0);
  });
});

test("the wheels hang below the body in the air and stand on the ground after it", () => {
  const model = createVehicleModel("hatchback");
  model.place(car(0), flat, 0);
  // The meshes beside them draw all four wheels in one call.
  const wheels = model.root.children.filter(
    (part) => part.name !== "body" && !(part instanceof Mesh),
  );
  const height = () => Math.min(...wheels.map(({ position }) => position.y));
  const rest = height();
  for (let tick = 1; tick < 40; tick++)
    model.place(car(tick / 3, { y: 2, above: 2, climb: 0 }), flat, STEP);
  expect(height()).toBeCloseTo(rest - redHatchback.air.droop, 2);
  model.place(car(20), flat, STEP);
  expect(height()).toBeCloseTo(rest, 9);
});

test("the camera rises less than the car, and looks at it", () => {
  const see = (above: number) => updateChaseCamera(car(0, { above, y: above }), above, STEP);
  expect(see(2).position.y - see(0).position.y).toBeCloseTo(1, 9);
  expect(see(2).lookAt.y - see(0).lookAt.y).toBeCloseTo(2, 9);
});

test("the tail of a car that jumps backwards goes up first, as its path does", () => {
  /** The nose above level after 12 steps of a jump from 1 m with 4 m/s upwards. */
  function nose(speed: number) {
    const model = createVehicleModel("hatchback");
    const at = (z: number, flight?: Partial<Flight>) => ({ ...car(z, flight), speed });
    model.place(at(0), flat, 0);
    for (let tick = 1; tick <= 12; tick++) {
      const time = tick * STEP;
      const y = 1 + 4 * time - 4.905 * time ** 2;
      const climb = 4 - 9.81 * time;
      model.place(at((speed * tick) / 60, { y, above: y, climb }), flat, STEP);
    }
    return 0 - (model.root.getObjectByName("body")?.rotation.x ?? NaN);
  }
  expect(nose(20)).toBeGreaterThan(0.05);
  expect(nose(-20)).toBeCloseTo(-nose(20), 9);
});
