// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the houses and trees around the player are ready before the airplane takes off.
import type { BufferGeometry } from "three";
import { describe, expect, it, vi } from "vitest";
import { plantShape } from "../../../src/trees/instances";
import { house, PLANE_RADIUS, solidsOf } from "./fixtures";

/** A row of houses along x, 20 m apart, each its own cell. */
const row = () => [0, 20, 40, 200].map((x) => house({ x0: x, x1: x + 8, z0: 0, z1: 8, top: 9 }));
/** Which houses of the row stop a ball at their west wall: these are sorted. */
const ready = (solids: ReturnType<typeof solidsOf>) =>
  [0, 20, 40, 200].filter((x) => solids.touch(x - 0.5, 5, 4, PLANE_RADIUS) > 0);

describe("REQ-057 the solids are sorted ahead of the take-off", () => {
  it("sorts one house cell per frame, the nearest first, and none far away", () => {
    const solids = solidsOf({ houses: row() });
    const seen = [ready(solids)];
    for (let frame = 0; frame < 5; frame++) {
      solids.warmUp(0, 0);
      seen.push(ready(solids));
    }
    expect(seen).toEqual([[], [0], [0, 20], [0, 20, 40], [0, 20, 40], [0, 20, 40]]);
  });

  it("sorts everything near at once when V comes before that", () => {
    const solids = solidsOf({ houses: row() });
    solids.prepare(0, 0);
    expect(ready(solids)).toEqual([0, 20, 40]);
  });

  it("then grows the nine patches of plants around, one per frame", () => {
    const groundAt = vi.fn(() => 0);
    const plants = [-64, 0, 64, 128].map((x) => ({ x: x + 5, z: 5, height: 9, kind: 1 }) as const);
    const houses: BufferGeometry[] = [];
    const solids = solidsOf({ houses, plants, groundAt });
    const grown = [];
    for (let frame = 0; frame < 12; frame++) {
      solids.warmUp(10, 10);
      grown.push(groundAt.mock.calls.length);
    }
    // One plant in each patch of the middle row; the fourth plant is out of reach.
    expect(grown).toEqual([0, 0, 0, 1, 2, 3, 3, 3, 3, 3, 3, 3]);
  });
});

describe("REQ-059 a felled tree", () => {
  it("is gone for the airplane and the cameras, and its neighbour stays", () => {
    const at = (x: number) => ({ x, z: 4, height: 9, kind: 1, variant: 1 }) as const;
    // Both signs: a patch begins at 0.
    const solids = solidsOf({ plants: [at(-20), at(20), at(32)] });
    solids.fell(-20, 4);
    expect(solids.touch(20, 1, 4, 0.35)).toBeGreaterThan(0);
    solids.fell(20, 4);
    // There is no tree at this place.
    solids.fell(21, 4);
    expect([-20, 20, 32].map((x) => solids.touch(x, 1, 4, 0.35) > 0)).toEqual([false, false, true]);
    expect(solids.treeTop(20, 4)).toBe(-Infinity);
  });
});

describe("REQ-061 the walls for a camera that turns round a vehicle", () => {
  it("are the houses and the ground, and no leaves", () => {
    const tree = { x: 20, z: 4, height: 9, kind: 1, variant: 1 } as const;
    const solids = solidsOf({ houses: row().slice(0, 1), plants: [tree] });
    solids.prepare(0, 0);
    expect(solids.touch(20, 1, 4, 0.35)).toBeGreaterThan(0);
    expect(solids.wall(20, 1, 4, 0.35)).toBe(0);
    expect(solids.wall(-0.2, 5, 4, 0.35)).toBeCloseTo(0.15, 6);
    expect(solids.wall(-3, 0.1, 4, 0.35)).toBeCloseTo(0.25, 6);
  });

  it("ask for one height of the ground while the camera is high over it (REQ-061)", () => {
    const groundAt = vi.fn((x: number) => x);
    const solids = solidsOf({ groundAt });
    expect(solids.wall(1, 3.1, 0, 0.35)).toBe(0);
    expect(groundAt).toHaveBeenCalledOnce();
    // On a slope of 45° the ground is nearer beside it than below.
    expect(solids.wall(1, 1.4, 0, 0.35)).toBeGreaterThan(0);
    expect(solids.wall(1, 1.6, 0, 0.35)).toBe(0);
  });

  it("are the houses round the last place that was prepared", () => {
    const solids = solidsOf({ houses: row() });
    const walls = () => [solids.wall(-0.2, 5, 4, 0.35), solids.wall(199.8, 5, 4, 0.35)];
    expect(walls()).toEqual([0, 0]);
    solids.prepare(0, 0);
    expect(walls()).toEqual([expect.closeTo(0.15, 6), 0]);
    solids.prepare(200, 0);
    expect(walls()).toEqual([0, expect.closeTo(0.15, 6)]);
    solids.prepare(0, 0);
    expect(walls()).toEqual([expect.closeTo(0.15, 6), 0]);
  });
});

describe("REQ-057 the tip of a tree", () => {
  it("pushes a plane out along the trunk, wherever it comes down on it", () => {
    const tree = { x: 0, z: 0, height: 9, kind: 1, variant: 1 } as const;
    const { yaw, lean } = plantShape(tree);
    const axis = [
      Math.sin(yaw) * Math.sin(lean),
      Math.cos(lean),
      Math.cos(yaw) * Math.sin(lean),
    ] as const;
    const solids = solidsOf({ plants: [tree] });
    solids.prepare(0, 0);
    // Some of these places are on the axis to the last bit, so no side is nearer there.
    for (let i = 1; i < 500; i++) {
      const above = (i / 500) * PLANE_RADIUS;
      const [x, y, z] = axis.map((share) => share * (tree.height + above)) as [
        number,
        number,
        number,
      ];
      expect(solids.touch(x, y, z, PLANE_RADIUS)).toBeCloseTo(PLANE_RADIUS - above, 9);
      const { nx, ny, nz } = solids.contact;
      expect(Math.hypot(nx - axis[0], ny - axis[1], nz - axis[2])).toBeLessThan(1e-9);
    }
  });
});
