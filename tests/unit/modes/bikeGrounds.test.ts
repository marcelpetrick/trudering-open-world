// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: no bicycle stands where a race, a ramp or the tank garage needs the ground.
import { describe, expect, it } from "vitest";
import { GARAGE } from "../../../src/city/garage/site";
import { bikeGrounds } from "../../../src/modes/bikeGrounds";
import { CITY_COURSE } from "../../../src/modes/cityRace/course";
import { TRACKS } from "../../../src/race/tracks";
import { WIDEST } from "../../../src/street/bikes";

const isKept = (grounds: ReturnType<typeof bikeGrounds>, x: number, z: number) =>
  grounds.some((ground) => Math.hypot(ground.x - x, ground.z - z) < ground.radius);

describe("REQ-101 the ground that bicycles leave free", () => {
  const grounds = bikeGrounds([]);

  it("is that of the gates, of the arches with their posts, and of the garage", () => {
    for (const { gates } of TRACKS)
      for (const { x, z } of gates) expect(isKept(grounds, x + 9, z + 9)).toBe(true);
    for (const { x, z, heading, width } of CITY_COURSE.gates) {
      const post = width / 2 + 1;
      expect(isKept(grounds, x + post * Math.cos(heading), z - post * Math.sin(heading))).toBe(
        true,
      );
    }
    expect(isKept(grounds, GARAGE.x, GARAGE.z)).toBe(true);
    expect(isKept(grounds, 1000, 1000)).toBe(false);
  });

  it("is also the way from gate to gate where no street leads", () => {
    const halfway = (id: string) => {
      const [from, to] = TRACKS.find((track) => track.id === id)?.gates ?? [];
      if (!from || !to) throw new Error("no gates");
      return isKept(grounds, (from.x + to.x) / 2, (from.z + to.z) / 2);
    };
    expect([halfway("field"), halfway("short")]).toEqual([true, false]);
  });

  it("is also the way to a ramp and behind it", () => {
    const ramp = bikeGrounds([{ x: 2000, z: 0, heading: Math.PI / 2, length: 8 }]);
    const along = [-41, 0, 60, 80].map((metres) => isKept(ramp, 2000 + metres, 4));
    expect(along).toEqual([true, true, true, false]);
    expect(isKept(ramp, 2000, 7)).toBe(false);
  });

  it("reaches nowhere farther than the rule looks", () => {
    expect(Math.max(...grounds.map(({ radius }) => radius))).toBeLessThanOrEqual(WIDEST);
  });
});
