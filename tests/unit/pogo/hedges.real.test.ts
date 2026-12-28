// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088, CR-08 on the shipped map: the pogo stick finds each hedge by its outline in the car grid. When
// that outline changes and hedges.ts does not know it, this test fails.
import { expect, it } from "vitest";
import { createHedgeCrusher } from "../../../src/pogo/hedges";
import { mountPogo } from "../../../src/pogo/physics";
import { barrierPieces, pointOn } from "../../../src/street/barriers";
import { loadRealWorld } from "../police/realWorld";

it("crushes every hedge of the shipped map once, where it lands", () => {
  const { street, breakables } = loadRealWorld();
  let told = 0;
  const land = createHedgeCrusher({
    street,
    grid: () => breakables.grid,
    breaks: (obstacle, contact, car, earlier, vehicle) =>
      breakables.strike(obstacle, contact, { ...car, ...vehicle }, earlier),
    harm: () => (told += 1),
  });
  const hedges = barrierPieces({ hedges: street.hedges, fences: [] }).filter(
    ({ halfWidth }) => halfWidth !== undefined,
  );
  expect(hedges.length).toBeGreaterThan(1000);
  const held = hedges.filter((hedge) => {
    const [x, z] = pointOn(hedge, hedge.length / 2);
    const down = mountPogo({ x, z, heading: 0, vx: 0, vz: 0 }, { ...still, heightAt: () => 0 });
    const before = told;
    // The second landing finds the opening.
    for (let i = 0; i < 2; i++) land({ ...down, vy: -3, airborne: true }, down);
    return told !== before + 1;
  });
  expect(held).toEqual([]);
}, 60_000);

const still = { resolve: (x: number, z: number) => ({ x, z }) };
