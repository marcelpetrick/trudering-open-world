// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088, CR-08: the pogo stick crushes the part of a hedge on which it lands, and nothing else.
import { describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import type { Breaks } from "../../../src/car/breakThrough";
import type { Broken } from "../../../src/npc";
import { createHedgeCrusher } from "../../../src/pogo/hedges";
import { mountPogo, stepPogo, type PogoState } from "../../../src/pogo/physics";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife, type BarrierRecord } from "../../../src/street/furniture";

/** A line along z at this x, from z = -10 to z = 10. */
const line = (x: number, h = 1.2): BarrierRecord => ({
  p: [
    [x, -10],
    [x, 10],
  ],
  h,
});

function garden(
  hedges: BarrierRecord[],
  fences: BarrierRecord[] = [],
  trunks: { x: number; z: number; radius: number }[] = [],
) {
  const street = { ...emptyStreetLife(), hedges, fences };
  const breakables = createBreakables({
    ...{ grid: createCarCollisionGrid([], trunks), street, trees: [], groundAt: () => 0 },
  });
  const breaks = vi.fn<Breaks>((obstacle, contact, car, earlier, vehicle) =>
    breakables.strike(obstacle, contact, { ...car, ...vehicle }, earlier),
  );
  const harm = vi.fn<(broken: Omit<Broken, "who">) => void>();
  const land = createHedgeCrusher({ street, grid: () => breakables.grid, breaks, harm });
  return { breakables, breaks, harm, land };
}

/** The last step of a jump that ends at x, z. */
function landing(x: number, z: number, [vx, vz] = [0, 0], vy = -3): [PogoState, PogoState] {
  const world = { resolve: () => ({ x, z }), heightAt: () => 0 };
  const mounted = mountPogo({ x, z, heading: 0.4, vx, vz }, world);
  const air: PogoState = { ...mounted, y: 0.001, vy, airborne: true };
  const still = { forward: 0, strafe: 0, run: false, jump: false };
  const down = stepPogo(air, still, 0, world);
  expect(down.airborne).toBe(false);
  return [air, { ...down, vx, vz }];
}

describe("the pogo stick on a hedge", () => {
  it("opens the 2 m on which it lands, and tells who sees it that somebody did it on foot", () => {
    const { breakables, harm, land } = garden([line(0)]);
    land(...landing(0.3, 4));
    expect(breakables.breaks).toHaveLength(1);
    const [done] = breakables.breaks;
    expect(done).toMatchObject({ kind: "hedge", point: [0.3, 4], speed: 3 });
    expect(done?.barrier?.standing).toEqual([
      [0, 13],
      [15, 20],
    ]);
    expect(harm.mock.calls).toEqual([[{ kind: "hedge", x: 0.3, z: 4, by: "foot" }]]);
    // The way is open now: nothing is left to crush there, but beside it.
    land(...landing(0.3, 4));
    expect(breakables.breaks).toHaveLength(1);
    land(...landing(0, 8));
    expect(breakables.breaks).toHaveLength(2);
  });

  it.each([
    [
      [3, 0],
      [1, 0],
    ],
    [
      [-3, 0],
      [-1, 0],
    ],
    // Along the hedge the opening is no longer.
    [
      [0.1, 5],
      [1, 0],
    ],
  ] as const)("moving by %j the leaves fly across it: %j", (velocity, travel) => {
    const { breakables, land } = garden([line(0)]);
    land(...landing(0, 0, [...velocity]));
    const [done] = breakables.breaks;
    expect(done?.travel[0]).toBeCloseTo(travel[0], 9);
    expect(done?.travel[1]).toBeCloseTo(travel[1], 9);
    expect(done?.barrier?.standing).toEqual([
      [0, 9],
      [11, 20],
    ]);
  });

  it.each([
    ["beside it", 0.41, 0],
    ["behind its end", 0, 10.1],
    ["before its start", 0, -10.1],
  ])("breaks nothing %s", (_, x, z) => {
    const { breaks, harm, land } = garden([line(0)]);
    land(...landing(x, z));
    expect(breaks).not.toHaveBeenCalled();
    expect(harm).not.toHaveBeenCalled();
  });

  it("breaks nothing while it stands, takes off or flies", () => {
    const { breaks, land } = garden([line(0)]);
    const [air, down] = landing(0, 0);
    land(down, down);
    land(down, air);
    land(air, air);
    expect(breaks).not.toHaveBeenCalled();
  });

  it("leaves a fence alone, also one in the middle of the hedge", () => {
    const { breakables, land } = garden([line(0)], [line(0), line(5)]);
    land(...landing(5, 0));
    expect(breakables.breaks).toHaveLength(0);
    land(...landing(0, 0));
    expect(breakables.breaks.map(({ kind }) => kind)).toEqual(["hedge"]);
  });

  it("crushes nothing on a tree that stands in the gap of a hedge", () => {
    const { breakables, land } = garden([line(0)], [], [{ x: 0, z: 0.2, radius: 0.1 }]);
    land(...landing(0, 0));
    land(...landing(0, 0));
    expect(breakables.breaks.map(({ kind }) => kind)).toEqual(["hedge"]);
  });

  it("goes over a hedge that is too low to stop anything", () => {
    const { breaks, land } = garden([line(0, 0.1)]);
    land(...landing(0, 0));
    expect(breaks).not.toHaveBeenCalled();
  });

  it("crushes a hedge also from a small height", () => {
    const { breakables, land } = garden([line(0)]);
    land(...landing(0, 0, [0, 0], -0.5));
    expect(breakables.breaks).toHaveLength(1);
  });

  it("tells nobody of a hedge that holds", () => {
    const { breaks, harm, land } = garden([line(0)]);
    breaks.mockReturnValue(undefined);
    land(...landing(0, 0));
    expect(breaks).toHaveBeenCalledOnce();
    expect(harm).not.toHaveBeenCalled();
  });
});
