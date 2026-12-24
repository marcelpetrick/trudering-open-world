// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061 on the shipped map: up to four police cars chase a player who drives. They never touch each
// other, and a player can still get away from all of them.
import { expect, it } from "vitest";
import { POLICE } from "../../../src/police/rules";
import { pursuit } from "./pursuit";
import { loadRealWorld } from "./realWorld";

const world = loadRealWorld();

// Over 16 chases four police cars catch 5 players at 60 km/h and 1 at 140 km/h.
it.each([
  { kmh: 60, least: 1 },
  { kmh: 140, least: 0 },
])(
  "four police cars leave a player at $kmh km/h a way out, and never touch each other (REQ-061)",
  ({ kmh, least }) => {
    const chases = [0, 1, 2, 3].map((seed) => pursuit(world, seed, kmh / 3.6, POLICE.cars));
    const caught = chases.filter((chase) => chase.caught).length;
    expect(caught).toBeGreaterThanOrEqual(least);
    expect(caught).toBeLessThanOrEqual(chases.length / 2);
    for (const chase of chases) {
      expect(chase.touched).toBe(0);
      expect(chase.seconds).toBeGreaterThan(30);
      // A chase of more than a minute had all four cars.
      if (chase.seconds > 60) expect(chase.came).toBe(POLICE.cars.length);
    }
  },
  120_000,
);
