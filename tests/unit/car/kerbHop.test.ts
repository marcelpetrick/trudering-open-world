// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-056: the buggy jumps over kerbs.
import { describe, expect, it } from "vitest";
import { createBuggyModel } from "../../../src/car/buggy";
import { kerbKick } from "../../../src/car/model";
import { redHatchback, buggy } from "../../../src/car/spec";

const DT = 1 / 60;
const level = [0, 0, 0, 0];

describe("kerbKick", () => {
  const spec = { kerbHop: 60 };
  const fast = 40 / 3.6;

  it("lifts the body by the step under its wheels, and not above 2.4 m/s", () => {
    // Two wheels climb 5 cm: 2 cm of play and the slope allowance do not count.
    const free = 0.25 * fast * DT + 0.02;
    expect(kerbKick(level, [0, 0, 0.1, 0.1], fast, DT, spec)).toBeCloseTo(
      (60 * 2 * (0.1 - free)) / 4,
      9,
    );
    expect(kerbKick(level, [0.4, 0.4, 0.4, 0.4], fast, DT, spec)).toBe(2.4);
  });

  it("does nothing on a slope, down a kerb, at a standstill and for the red car", () => {
    const slope = 0.25 * fast * DT;
    expect(kerbKick(level, [slope, slope, slope, slope], fast, DT, spec)).toBe(0);
    expect(kerbKick([0.1, 0.1, 0.1, 0.1], level, fast, DT, spec)).toBe(0);
    expect(kerbKick(level, [0, 0, 0.1, 0.1], 0, DT, spec)).toBe(0);
    expect(kerbKick(level, [0, 0, 0.1, 0.1], fast, DT, redHatchback)).toBe(0);
  });

  it("grows with the speed up to 30 km/h", () => {
    const at = (kmh: number) => kerbKick(level, [0, 0, 0.09, 0.09], kmh / 3.6, 0.0001, spec);
    expect(at(15)).toBeCloseTo(at(30) / 2, 2);
    expect(at(60)).toBeCloseTo(at(30), 1);
  });
});

describe("the buggy at a kerb", () => {
  const kerb = (_x: number, z: number) => (z > 2 ? 0.12 : 0);
  /** Drives over the kerb and returns the highest body and the highest wheel above the ground. */
  function jump(kmh: number) {
    const model = createBuggyModel();
    const speed = kmh / 3.6;
    let z = 0;
    let [body, wheel] = [0, 0];
    for (let i = 0; z < 12; i++) {
      model.place({ x: 0, z, heading: 0, speed, steerAngle: 0 }, kerb, i === 0 ? 0 : DT);
      body = Math.max(body, model.root.position.y + model.body.position.y - 0.5);
      for (const { steering } of model.wheels) {
        const at = z + steering.position.z;
        const hub = model.root.position.y + steering.position.y - buggy.wheelRadius;
        wheel = Math.max(wheel, hub - kerb(0, at));
      }
      z += speed * DT;
    }
    return { body, wheel };
  }

  it("leaves the ground at 50 km/h and only rolls up at walking speed", () => {
    const [slow, fast] = [jump(6), jump(50)];
    expect(slow.wheel).toBeLessThan(0.01);
    expect(fast.wheel).toBeGreaterThan(0.03);
    expect(fast.body).toBeGreaterThan(slow.body + 0.08);
    // It is a hop, not a flight.
    expect(fast.body).toBeLessThan(0.6);
  });
});
