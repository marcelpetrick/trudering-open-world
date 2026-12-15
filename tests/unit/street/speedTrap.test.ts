// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  createSpeedTrapWatch,
  FLASH_MS,
  flashOpacity,
  MAX_TICK_DISTANCE,
  REARM_DISTANCE,
  speedMessage,
} from "../../../src/street/speedTrap";

// A camera at the origin that measures traffic driving toward +x on a 7.5 m wide gate.
const trap = { x: 0, z: 0, heading: 0, limit: 50, reach: 3.75, camera: [0, 4.05] as const };
const kmh = (value: number) => value / 3.6;

describe("speed trap", () => {
  it("fires when the car crosses the gate above the limit", () => {
    const watch = createSpeedTrapWatch([trap]);
    expect(watch.observe({ x: -0.2, z: 1 }, { x: 0.1, z: 1 }, kmh(50.4))).toEqual({
      index: 0,
      kmh: 50.4,
      limit: 50,
      message: "Speed camera! 50.4 km/h (limit 50 km/h)",
    });
  });

  it("stays dark at exactly the limit and below it", () => {
    const watch = createSpeedTrapWatch([trap]);
    expect(watch.observe({ x: -0.2, z: 0 }, { x: 0.1, z: 0 }, kmh(50))).toBeNull();
    expect(watch.observe({ x: -0.2, z: 0 }, { x: 0, z: 0 }, kmh(30))).toBeNull();
  });

  it("ignores the other direction, the gate's sides and moves that do not cross it", () => {
    const watch = createSpeedTrapWatch([trap]);
    expect(watch.observe({ x: 0.1, z: 0 }, { x: -0.2, z: 0 }, kmh(80))).toBeNull();
    expect(watch.observe({ x: -0.2, z: 3.8 }, { x: 0.1, z: 3.8 }, kmh(80))).toBeNull();
    expect(watch.observe({ x: -0.2, z: -3.8 }, { x: 0.1, z: -3.8 }, kmh(80))).toBeNull();
    expect(watch.observe({ x: -2, z: 0 }, { x: -1, z: 0 }, kmh(80))).toBeNull();
    expect(watch.observe({ x: 1, z: 0 }, { x: 2, z: 0 }, kmh(80))).toBeNull();
  });

  it("fires once per pass and re-arms after the car has left", () => {
    const watch = createSpeedTrapWatch([trap]);
    const cross = () => watch.observe({ x: -0.2, z: 0 }, { x: 0.1, z: 0 }, kmh(60));
    expect(cross()?.kmh).toBe(60);
    expect(cross()).toBeNull();
    watch.observe({ x: REARM_DISTANCE, z: 0 }, { x: REARM_DISTANCE, z: 0 }, 0);
    expect(cross()).toBeNull();
    watch.observe({ x: REARM_DISTANCE + 0.1, z: 0 }, { x: REARM_DISTANCE + 0.1, z: 0 }, 0);
    expect(cross()?.kmh).toBe(60);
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
    expect(watch.observe({ x: -0.2, z: 0 }, { x: 0.1, z: 0 }, kmh(50.04))).toEqual({
      index: 0,
      kmh: 50,
      limit: 50,
      message: "Speed camera! 50.0 km/h (limit 50 km/h)",
    });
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

  it("flashes red for 150 ms, fading out", () => {
    expect([-1, 0, 75, FLASH_MS].map((ms) => flashOpacity(ms))).toEqual([0, 0.6, 0.3, 0]);
    expect(flashOpacity(FLASH_MS - 1)).toBeCloseTo(0.004, 9);
    expect(speedMessage(63.04, 50)).toBe("Speed camera! 63.0 km/h (limit 50 km/h)");
  });
});
