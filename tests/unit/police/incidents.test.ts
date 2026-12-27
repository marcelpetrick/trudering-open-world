// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: which hit on a police car calls more of them, and when such a car is done for.
import { describe, expect, it } from "vitest";
import { createIncidents } from "../../../src/police/incidents";
import { POLICE, steps } from "../../../src/police/rules";

const RAM = 7;
/** Counts the steps on. */
const pass = (incidents: ReturnType<typeof createIncidents>, seconds: number) => {
  for (let i = 0; i < steps(seconds); i++) incidents.step();
};

describe("the incidents of a chase (REQ-061)", () => {
  it("keeps the agreed numbers", () => {
    expect(POLICE).toMatchObject({ ramClosing: 4, ramOwn: 3, ramApart: 2 });
    expect(POLICE.wreckSpeed * 3.6).toBeCloseTo(49.7, 1);
  });

  it("counts a hit at 4 m/s or more to which the player drives at 3 m/s or more", () => {
    const incidents = createIncidents();
    expect(incidents.touch(0, 3.99, 3.99)).toBe(false);
    // The police car rams the player, who only rolls.
    expect(incidents.touch(0, 12, 2.99)).toBe(false);
    expect([incidents.count, incidents.isDone(0)]).toEqual([0, false]);
    expect(incidents.touch(0, 4, 3)).toBe(true);
    expect(incidents.count).toBe(1);
  });

  it("counts a long push once, and the same car again after 2 s without contact", () => {
    const incidents = createIncidents();
    expect(incidents.touch(0, RAM, RAM)).toBe(true);
    for (let i = 0; i < steps(5); i++) {
      incidents.step();
      expect(incidents.touch(0, RAM, RAM)).toBe(false);
    }
    pass(incidents, 2 - 1 / 60);
    expect(incidents.touch(0, 1, 1)).toBe(false);
    pass(incidents, 2 - 1 / 60);
    expect(incidents.touch(0, RAM, RAM)).toBe(false);
    pass(incidents, 2);
    expect(incidents.touch(0, RAM, RAM)).toBe(true);
    expect(incidents.count).toBe(2);
  });

  it("counts a ram after a soft touch, and each car for itself", () => {
    const incidents = createIncidents();
    expect(incidents.touch(0, 1, 1)).toBe(false);
    incidents.step();
    expect(incidents.touch(0, RAM, RAM)).toBe(true);
    expect(incidents.touch(9, RAM, RAM)).toBe(true);
    expect(incidents.count).toBe(2);
  });

  it.each([
    [50, 1],
    [49, 2],
    [25, 4],
    [24, 5],
  ])("a car is done for after hits at %i km/h: %i", (kmh, hits) => {
    const incidents = createIncidents();
    let count = 0;
    while (!incidents.isDone(3)) {
      incidents.touch(3, kmh / 3.6, kmh / 3.6);
      pass(incidents, 2);
      count += 1;
    }
    expect(count).toBe(hits);
    expect(incidents.isDone(2)).toBe(false);
  });

  it("the next car in an empty place is whole, and a new chase starts from 0", () => {
    const incidents = createIncidents();
    incidents.touch(3, 14, 14);
    incidents.touch(4, 14, 14);
    incidents.clear(3);
    expect([incidents.isDone(3), incidents.isDone(4), incidents.count]).toEqual([false, true, 2]);
    // It counts at once: this is another car.
    expect(incidents.touch(3, RAM, RAM)).toBe(true);
    incidents.reset();
    expect([incidents.isDone(4), incidents.count]).toEqual([false, 0]);
    expect(incidents.touch(4, RAM, RAM)).toBe(true);
  });
});
