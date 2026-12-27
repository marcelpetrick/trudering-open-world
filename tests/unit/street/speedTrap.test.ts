// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-022: when a speed camera flashes.
import { describe, expect, it } from "vitest";
import {
  createSpeedTrapWatch,
  FLASH_MS,
  flashOpacity,
  hasFixedCameras,
  MAX_TICK_DISTANCE,
  REARM_DISTANCE,
} from "../../../src/street/speedTrap";

// A camera at the origin that measures traffic driving toward +x on a 7.5 m wide gate.
const trap = { x: 0, z: 0, heading: 0, limit: 50, reach: 3.75, camera: [0, 4.05] as const };
const kmh = (value: number) => value / 3.6;

describe("speed trap", () => {
  it("fires when the car crosses the gate above the limit", () => {
    const watch = createSpeedTrapWatch([trap]);
    expect(watch.observe({ x: -0.2, z: 1 }, { x: 0.1, z: 1 }, kmh(50.4))).toEqual({
      index: 0,
      kmh: 50,
      limit: 50,
    });
  });

  it("stays dark at exactly the limit and below it", () => {
    const watch = createSpeedTrapWatch([trap]);
    expect(watch.observe({ x: -0.2, z: 0 }, { x: 0.1, z: 0 }, kmh(50))).toBeNull();
    expect(watch.observe({ x: -0.2, z: 0 }, { x: 0, z: 0 }, kmh(49.9))).toBeNull();
  });

  it("ignores the gate's sides and moves that do not cross it", () => {
    const watch = createSpeedTrapWatch([trap]);
    expect(watch.observe({ x: -0.2, z: 3.8 }, { x: 0.1, z: 3.8 }, kmh(80))).toBeNull();
    expect(watch.observe({ x: -0.2, z: -3.8 }, { x: 0.1, z: -3.8 }, kmh(80))).toBeNull();
    expect(watch.observe({ x: -2, z: 0 }, { x: -1, z: 0 }, kmh(80))).toBeNull();
    expect(watch.observe({ x: 1, z: 0 }, { x: 2, z: 0 }, kmh(80))).toBeNull();
  });

  it("fires once per pass and re-arms after the car has left", () => {
    const watch = createSpeedTrapWatch([trap]);
    const cross = (now = 0) => watch.observe({ x: -0.2, z: 0 }, { x: 0.1, z: 0 }, kmh(60), now);
    expect(cross()?.kmh).toBe(60);
    expect(cross()).toBeNull();
    watch.observe({ x: REARM_DISTANCE, z: 0 }, { x: REARM_DISTANCE, z: 0 }, 0);
    expect(cross()).toBeNull();
    watch.observe({ x: REARM_DISTANCE + 0.1, z: 0 }, { x: REARM_DISTANCE + 0.1, z: 0 }, 0);
    expect(cross(3000)?.kmh).toBe(60);
  });

  it("catches every pass at 55 m/s in 60 Hz steps", () => {
    const watch = createSpeedTrapWatch([trap]);
    const step = 55 / 60;
    const hits = [];
    for (let x = -10; x < 10; x += step) {
      const hit = watch.observe({ x, z: 0.5 }, { x: x + step, z: 0.5 }, 55);
      if (hit) hits.push(hit.kmh);
    }
    expect(hits).toEqual([198]);
  });

  it("ignores a jump longer than one tick can drive, such as a respawn", () => {
    const watch = createSpeedTrapWatch([trap]);
    const jump = (length: number) =>
      watch.observe({ x: -length / 2, z: 0 }, { x: length / 2, z: 0 }, kmh(80));
    expect(jump(20.2)).toBeNull();
    expect(jump(19.8)?.kmh).toBe(80);
    expect(MAX_TICK_DISTANCE).toBe(20);
  });

  it("measures a rotated gate and reverse speed as its size", () => {
    const north = { ...trap, heading: -Math.PI / 2 };
    const watch = createSpeedTrapWatch([trap, north]);
    expect(watch.observe({ x: 1, z: 0.2 }, { x: 1, z: -0.1 }, -kmh(72))?.index).toBe(1);
  });

  it("compares the unrounded speed and rounds only the shown value", () => {
    const watch = createSpeedTrapWatch([trap]);
    expect(watch.observe({ x: -0.2, z: 0 }, { x: 0.1, z: 0 }, kmh(50.1))).toEqual({
      index: 0,
      kmh: 50,
      limit: 50,
    });
  });

  it("measures the speed at the gate when the car accelerates or brakes through the threshold", () => {
    const crossing = (lead: number, before: number, after: number) =>
      createSpeedTrapWatch([trap]).observe(
        { x: -lead, z: 0 },
        { x: 0.4 - lead, z: 0 },
        kmh(before),
        0,
        kmh(after),
      );
    expect(crossing(0.1, 51, 49)?.kmh).toBe(51);
    expect(crossing(0.3, 51, 49)).toBeNull();
    expect(crossing(0.1, 49, 51)).toBeNull();
    expect(crossing(0.3, 49, 51)?.kmh).toBe(51);
  });

  it("measures the side offset where a diagonal tick crosses the gate", () => {
    // Crossing at z = 3.77 (outside the 3.75 m gate), ending at z = 3.75 (inside it).
    expect(
      createSpeedTrapWatch([trap]).observe({ x: -1, z: 3.79 }, { x: 1, z: 3.75 }, kmh(80)),
    ).toBeNull();
    // Crossing at z = 3.74 (inside), ending at z = 3.76 (outside).
    expect(
      createSpeedTrapWatch([trap]).observe({ x: -1, z: 3.72 }, { x: 1, z: 3.76 }, kmh(80))?.kmh,
    ).toBe(80);
  });

  it("flashes red for 400 ms, fading out", () => {
    expect(FLASH_MS).toBe(400);
    expect([-1, 0, 200, 400].map((ms) => flashOpacity(ms))).toEqual([0, 0.6, 0.3, 0]);
    expect(flashOpacity(399)).toBeCloseTo(0.0015, 9);
  });

  it("measures passes within 10 m in either direction and waits 3 s after a flash", () => {
    const watch = createSpeedTrapWatch([{ ...trap, reach: 10 }]);
    const pass = (z: number, now: number) =>
      watch.observe({ x: 0.2, z }, { x: -0.1, z }, kmh(120), now);
    const leave = (now: number) => watch.observe({ x: -31, z: 0 }, { x: -31, z: 0 }, 0, now);
    expect(pass(10.1, 0)).toBeNull();
    expect(pass(9.9, 0)?.kmh).toBe(120);
    leave(1000);
    expect(pass(9.9, 2999)).toBeNull();
    expect(pass(9.9, 3000)?.kmh).toBe(120);
  });
});

it("keeps the fixed cameras for the scenes of the tests alone (REQ-022, REQ-094)", () => {
  expect(hasFixedCameras("scene-test", "?scene=1&npc=1")).toBe(true);
  // The game itself, and the build of the tests without a scene.
  expect(hasFixedCameras("production", "?scene=1")).toBe(false);
  expect(hasFixedCameras("scene-test", "?teleport")).toBe(false);
});
