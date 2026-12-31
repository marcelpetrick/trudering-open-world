// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, REQ-105: the table of the city race, and where the two cars wait. The proof on the map is in
// tests/unit/race/cityCourse.real.test.ts.
import { describe, expect, it } from "vitest";
import { redHatchback } from "../../../../src/car/spec";
import { CITY_COURSE, gridOf, type CourseGate } from "../../../../src/modes/cityRace/course";
import { GARAGE } from "../../../../src/modes/cityRace/garagePlace";
import { LONGEST_WAY } from "../../../../src/modes/cityRace/race";

const { gates, id, laps } = CITY_COURSE;

describe("the course", () => {
  it("has a start and five checkpoints, for three laps", () => {
    expect([id, laps, gates.length]).toEqual(["city", 3, 6]);
    expect(gates[0]).toMatchObject({ x: 43, z: -466.3, road: 6 });
    expect((gates[0] as CourseGate).heading).toBeCloseTo(-0.5952, 4);
  });

  it("has room in each arch for a car that slides sideways beside another one, with 1 m round both", () => {
    const { length, width } = redHatchback;
    for (const gate of gates) {
      expect(gate.width).toBe(9.5);
      expect(gate.width).toBeGreaterThan(length + width + 3);
    }
  });

  it("has its gates so far apart that one step never crosses two", () => {
    for (const [index, a] of gates.entries())
      for (const b of gates.slice(index + 1))
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(LONGEST_WAY + a.width + b.width);
  });
});

describe("the grid", () => {
  it("has red and blue side by side at the places of the design, with the nose before the line", () => {
    const [red, blue, ...others] = gridOf(CITY_COURSE, redHatchback.length);
    expect(others).toEqual([]);
    expect(red?.x).toBeCloseTo(46.3, 1);
    expect(red?.z).toBeCloseTo(-468.4, 1);
    expect(blue?.x).toBeCloseTo(43.7, 1);
    expect(blue?.z).toBeCloseTo(-470.1, 1);
    expect([red?.heading, blue?.heading]).toEqual([gates[0]?.heading, gates[0]?.heading]);
  });

  it("goes back with the length of the car", () => {
    const course = { ...CITY_COURSE, gates: [{ x: 10, z: 20, heading: 0, width: 9, road: 6 }] };
    expect(gridOf(course, 4)).toEqual([
      { x: 11.55, z: 16.5, heading: 0 },
      { x: 8.45, z: 16.5, heading: 0 },
    ]);
  });
});

it("puts the garage where the design has it", () => {
  expect(GARAGE).toMatchObject({ x: -61.7, z: -350.1, length: 11, width: 6.2, forecourt: 12 });
  expect((GARAGE.heading * 180) / Math.PI).toBeCloseTo(59.7);
});
