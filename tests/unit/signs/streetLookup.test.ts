// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-016: the name of the nearest street within 25 m, for the HUD.
import { describe, expect, it } from "vitest";
import { createStreetLookup, createStreetTicker } from "../../../src/signs/streetLookup";

const streets = [
  {
    name: "Turnerstraße",
    points: [
      [-100, 0],
      [100, 0],
    ] as [number, number][],
  },
  {
    name: "Weißdornweg",
    points: [
      [30, 10],
      [30, 200],
      [-500, 200],
    ] as [number, number][],
  },
  {
    name: "Punkt",
    points: [
      [-60, -60],
      [-60, -60],
    ] as [number, number][],
  },
];

describe("nearest street lookup", () => {
  const nearest = createStreetLookup(streets);

  it("returns the name of the closest named segment", () => {
    expect(nearest(0, 3)).toBe("Turnerstraße");
    expect(nearest(27, 12)).toBe("Weißdornweg");
    expect(nearest(-200, 190)).toBe("Weißdornweg");
  });

  it("includes the 25 m boundary and returns null beyond it", () => {
    expect(nearest(0, -25)).toBe("Turnerstraße");
    expect(nearest(0, -25.001)).toBeNull();
    expect(nearest(125, 0)).toBe("Turnerstraße");
    expect(nearest(125.001, 0)).toBeNull();
    expect(nearest(0, 3, 2)).toBeNull();
  });

  it("measures to a segment of one repeated point", () => {
    expect(nearest(-60, -40)).toBe("Punkt");
    expect(nearest(-60, -31, 40)).toBe("Punkt");
    expect(nearest(-60, -29, 40)).toBe("Turnerstraße");
  });

  it("keeps the first listed street where two are equally near", () => {
    const junction = createStreetLookup([
      {
        name: "Erste",
        points: [
          [0, 0],
          [0, 50],
        ],
      },
      // Zweite also lies in the grid cells west of the junction, which are searched first.
      {
        name: "Zweite",
        points: [
          [-50, 0],
          [0, 0],
        ],
      },
    ]);
    expect(junction(0, 0)).toBe("Erste");
    expect(junction(3, -3)).toBe("Erste");
    expect(junction(-1, 0.5)).toBe("Zweite");
  });

  it("returns null without streets", () => {
    expect(createStreetLookup([])(0, 0)).toBeNull();
  });
});

describe("street name ticker", () => {
  it("looks up at most once per interval", () => {
    const calls: number[][] = [];
    const tick = createStreetTicker((x, z) => {
      calls.push([x, z]);
      return x > 0 ? "Ost" : "West";
    }, 250);
    expect(tick(1, 0, 1000)).toBe("Ost");
    expect(tick(-1, 0, 1249)).toBe("Ost");
    expect(tick(-1, 0, 1250)).toBe("West");
    expect(calls).toEqual([
      [1, 0],
      [-1, 0],
    ]);
  });
});
