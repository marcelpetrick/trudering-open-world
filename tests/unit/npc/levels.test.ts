// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: the steps in which the crowd and the traffic grow.
import { describe, expect, it } from "vitest";
import { PEDESTRIAN_TARGET, crowdRing, trafficRing } from "../../../src/npc/crowd";
import { LEVELS } from "../../../src/npc/levels";
import { MOST_PEOPLE } from "../../../src/npc/places";
import { MOST_CARS } from "../../../src/npc/spawn";

describe.each(["low", "high"] as const)("REQ-091 the levels of %s quality", (quality) => {
  const levels = LEVELS[quality];

  it("begin with the numbers that the game starts with", () => {
    const { people, cars } = levels[0];
    expect([people, cars]).toEqual(quality === "low" ? [100, 10] : [400, 20]);
    expect(PEDESTRIAN_TARGET[quality]).toBe(people);
    expect(crowdRing(quality, "").target).toBe(people);
    expect(trafficRing(quality, "").target).toBe(cars);
  });

  it("rise in both numbers with each step, up to the measured ones", () => {
    levels.slice(1).forEach((level, i) => {
      const below = levels[i] as typeof level;
      expect(level.people).toBeGreaterThan(below.people);
      expect(level.cars).toBeGreaterThan(below.cars);
    });
    expect(levels.at(-1)).toEqual(
      quality === "low" ? { people: 200, cars: 15 } : { people: 600, cars: 30 },
    );
  });

  it("have room in the picture", () => {
    for (const { people, cars } of levels) {
      expect(people).toBeLessThanOrEqual(MOST_PEOPLE);
      expect(cars).toBeLessThanOrEqual(MOST_CARS);
    }
  });
});
