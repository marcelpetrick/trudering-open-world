// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061 on the shipped map: up to four police cars chase a player who drives. They never touch each
// other, and a player can still get away from all of them.
import { expect, it } from "vitest";
import { POLICE } from "../../../src/police/rules";
import { pursuit } from "./pursuit";
import { loadRealWorld } from "./realWorld";

const world = loadRealWorld();

it.each([
  { kmh: 60, caught: 0 },
  { kmh: 140, caught: 1 },
])(
  "four police cars leave a player at $kmh km/h a way out, and never touch each other (REQ-061)",
  ({ kmh, caught }) => {
    const chases = [0, 1].map((seed) => pursuit(world, seed, kmh / 3.6, POLICE.cars));
    expect(chases.filter((chase) => chase.caught)).toHaveLength(caught);
    for (const chase of chases) {
      expect(chase.touched).toBe(0);
      expect(chase.seconds).toBeGreaterThan(30);
      // A chase of more than a minute had all four cars.
      if (chase.seconds > 60) expect(chase.came).toBe(POLICE.cars.length);
    }
  },
  120_000,
);
