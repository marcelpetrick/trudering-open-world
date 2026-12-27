// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: what stops a balloon: the ground, houses, plants, and every fence, hedge, lamp and
// sign that stands.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import type { TreeRecord } from "../../../src/trees/instances";
import { line, yardOf } from "./fixtures";

const R = 0.25;
type Solids = ReturnType<typeof yardOf>["solids"];
/** The contact as plain numbers, to the millimetre; undefined when the ball is free. */
function touched(solids: Solids, x: number, y: number, z: number, radius = R) {
  const depth = solids.touch(x, y, z, radius);
  if (depth === 0) return undefined;
  const { on, nx, ny, nz } = solids.contact;
  const [a, b, c, d] = [depth, nx, ny, nz].map((value) => Math.round(value * 1000) / 1000 + 0);
  return { on, depth: a, normal: [b, c, d] };
}
const tree = (x: number, z: number, height = 12): TreeRecord => ({
  ...{ x, z, height, kind: 0, variant: 0 },
});

describe("the ground, the houses and the plants", () => {
  it("tells the ground from a wall and a roof", () => {
    const { solids } = yardOf({ houses: [{ x0: 10, x1: 20, z0: -5, z1: 5, top: 6 }] });
    expect(touched(solids, 0, 1, 0)).toBeUndefined();
    expect(touched(solids, 0, 0.15, 0)).toEqual({ on: "ground", depth: 0.1, normal: [0, 1, 0] });
    expect(touched(solids, 9.85, 3, 0)).toEqual({ on: "house", depth: 0.1, normal: [-1, 0, 0] });
    expect(touched(solids, 15, 6.2, 0)).toEqual({ on: "house", depth: 0.05, normal: [0, 1, 0] });
  });

  it("knows a crown and a bush, also in front of a house", () => {
    const { solids } = yardOf({
      houses: [{ x0: 10, x1: 20, z0: -30, z1: 30, top: 6 }],
      trees: [tree(0, 0)],
      bushes: [{ kind: "bush", x: 0, z: 20, height: 1.4 }],
    });
    const at = (x: number, y: number, z: number) => touched(solids, x, y, z)?.on;
    // The trunk is at least as thick as for the walker.
    expect(at(0.5, 1.5, 0)).toBe("plant");
    expect(at(0, 1.4, 20)).toBe("plant");
    expect(at(9.8, 3, 0)).toBe("house");
    expect(at(5, 1.5, 0)).toBeUndefined();
  });

  it("flies on through the place of a felled tree, and finds the wall behind its old crown", () => {
    const wall = { x0: 0.6, x1: 9, z0: -5, z1: 5, top: 6 };
    const { solids, now } = yardOf({ houses: [wall], trees: [tree(0, 0), tree(0, 0.4)] });
    // Between the trunk and the wall, nearer to the trunk.
    const spot = [0.42, 1.5, 0] as const;
    expect(touched(solids, ...spot)?.on).toBe("plant");
    // The other trunk still stands.
    now.grid = createCarCollisionGrid([], [{ x: 0, z: 0.4, radius: 0.3 }]);
    expect(touched(solids, ...spot)?.on).toBe("house");
    expect(touched(solids, 0, 1.5, 0.75)?.on).toBe("plant");
    now.grid = createCarCollisionGrid([]);
    expect(touched(solids, ...spot)).toEqual({ on: "house", depth: 0.07, normal: [-1, 0, 0] });
    expect(touched(solids, 0, 1.5, 0.75)).toBeUndefined();
    expect(touched(solids, 0, 0.2, 0.45)?.on).toBe("ground");
  });
});

describe("a forest", () => {
  /** Rows of trees in a square, and which of them a touch has built. */
  function forest(side: number, apart: number) {
    const asked: string[] = [];
    let count = false;
    const groundAt = (x: number, z: number) => {
      // A ball never stands at a foot here, so only a tree that is built asks there.
      if (count && x % 5 === 0 && z % 5 === 0) asked.push(`${x},${z}`);
      return 0;
    };
    const trees = Array.from({ length: side * side }, (_, i) =>
      tree((i % side) * apart, Math.floor(i / side) * apart),
    );
    const { solids } = yardOf({ trees, groundAt });
    // High above the crowns: the solids of the airplane build their trees now.
    for (let x = 0; x < side * apart; x += 50)
      for (let z = 0; z < side * apart; z += 50) solids.touch(x, 90, z, R);
    count = true;
    const built = (x: number, z: number) => {
      asked.length = 0;
      expect(touched(solids, x + 0.4, 1.5, z)?.on).toBe("plant");
      return new Set(asked);
    };
    return { built, trees };
  }

  it("builds only the trees whose crown can reach the ball, once", () => {
    const { built } = forest(50, 5);
    const first = built(125, 125);
    expect(first).toContain("125,125");
    // At most 0.8 of their 12 m, the trunk and the ball away.
    expect(first.size).toBeLessThan(20);
    expect(built(125, 125)).toEqual(new Set());
  });

  it("keeps 256 trees, and lets the oldest go for a new one", () => {
    // So far apart that a ball is near one tree only.
    const { built, trees } = forest(17, 50);
    for (const { x, z } of trees.slice(0, 256)) expect(built(x, z).size).toBe(1);
    expect(built(0, 0).size).toBe(0);
    const { x = NaN, z = NaN } = trees[256] ?? {};
    expect(built(x, z).size).toBe(1);
    expect(built(50, 0).size).toBe(0);
    expect(built(0, 0).size).toBe(1);
  });

  it("knows each plant up to the end of its widest branch", () => {
    for (const height of [0.4, 1.4, 12]) {
      for (const kind of height > 2 ? [0, 1, 2] : (["bush"] as const)) {
        const plant = { ...tree(0.3, 0.7, height), kind } as TreeRecord;
        const { solids } = yardOf(kind === "bush" ? { bushes: [plant] } : { trees: [plant] });
        const seen = new Set<string | undefined>();
        for (let angle = 0; angle < 6; angle += 0.5)
          for (let way = 0.05; way < height + 0.6; way += height / 40)
            for (let up = 0.3; up < height + 0.2; up += height / 12) {
              const [x, z] = [0.3 + way * Math.cos(angle), 0.7 + way * Math.sin(angle)];
              seen.add(touched(solids, x, up, z)?.on);
            }
        // There is no house: a plant that was left out would look like one.
        expect(seen).not.toContain("house");
        expect(seen).toContain("plant");
      }
    }
  });
});

describe("what stands in the street", () => {
  const fence = line([-10, 5], [10, 5], 1.2);
  const hedge = line([-10, 9], [10, 9], 1.6);

  it("feels the sides, the top and the edge of a fence and a hedge", () => {
    const { solids } = yardOf({ street: { fences: [fence], hedges: [hedge] } });
    const side = { on: "barrier", depth: 0.125, normal: [0, 0, -1] };
    expect(touched(solids, 0, 0.8, 4.85)).toEqual(side);
    expect(touched(solids, 0, 0.8, 5.15)).toEqual({ ...side, normal: [0, 0, 1] });
    expect(touched(solids, 0, 0.8, 8.45)).toEqual({ ...side, depth: 0.1 });
    expect(touched(solids, 3, 1.4, 5)).toEqual({ on: "barrier", depth: 0.05, normal: [0, 1, 0] });
    // Beside and above the edge at once.
    const edge = touched(solids, 0, 1.3, 4.875);
    expect(edge).toEqual({ on: "barrier", depth: 0.109, normal: [0, 0.707, -0.707] });
    // Around the end, and over the top.
    expect(touched(solids, 10.2, 0.8, 5)).toEqual({ ...side, depth: 0.05, normal: [1, 0, 0] });
    expect(touched(solids, 10.3, 0.8, 5)).toBeUndefined();
    expect(touched(solids, 0, 1.5, 5)).toBeUndefined();
  });

  it("gets out of a hedge on the shortest way", () => {
    const { solids } = yardOf({ street: { hedges: [hedge] } });
    expect(touched(solids, 0, 0.8, 8.9)).toEqual({
      ...{ on: "barrier", depth: 0.55, normal: [0, 0, -1] },
    });
    expect(touched(solids, 0, 1.5, 9)).toEqual({ on: "barrier", depth: 0.35, normal: [0, 1, 0] });
  });

  it("measures the height of a fence from the ground there", () => {
    const { solids } = yardOf({ street: { fences: [fence] }, groundAt: () => 40 });
    expect(touched(solids, 0, 41.4, 5)?.normal).toEqual([0, 1, 0]);
    expect(touched(solids, 0, 41.5, 5)).toBeUndefined();
  });

  it("flies through the opening that a car has torn", () => {
    const { solids, breakables } = yardOf({ street: { fences: [fence] } });
    const item = [...breakables.grid.cells.values()].flat()[0] as object;
    const contact = { kind: "fence", point: [0, 4.975], normal: [0, -1], impactSpeed: 15 } as const;
    const car = { x: 0, z: 3, heading: 0, speed: 15, mass: 1300, width: 1.8 };
    expect(breakables.strike(item, contact, car)?.kind).toBe("fence");
    expect(touched(solids, 0, 0.8, 5)).toBeUndefined();
    expect(touched(solids, 4, 0.8, 5)?.on).toBe("barrier");
  });

  it("feels a bench and a bin, but leaves the parked cars and the ramps to others", () => {
    const { solids, breakables } = yardOf({
      street: { benches: [[0, 0]], bins: [[4, 0]], parkedCars: [[8, 0, 0]] },
    });
    const ring = [
      [-2, 10],
      [2, 10],
      [2, 14],
      [-2, 14],
    ] as const;
    breakables.addSolid(ring, { top: 0.8, open: () => true });
    expect(touched(solids, 0, 1, 0)?.on).toBe("thing");
    expect(touched(solids, 4.4, 0.5, 0)).toEqual({ on: "thing", depth: 0.05, normal: [1, 0, 0] });
    expect(touched(solids, 8, 1, 0)).toBeUndefined();
    expect(touched(solids, 0, 0.5, 12)).toBeUndefined();
  });
});

describe("posts", () => {
  const street = {
    lamps: [[0, 0, 0]],
    signs: [[20, 0, 0, "274-50"]],
    signals: [
      { x: 40, z: 0, heading: 0, kind: "car", group: 0 },
      { x: 60, z: 0, heading: 0, kind: "ped", group: 0 },
    ],
    bollards: [[80, 0]],
  } as const;
  const posts = () => yardOf({ street: street as never });

  it("feels the pole of each up to its top", () => {
    const { solids } = posts();
    for (const [x, top, radius] of [
      [0, 6.5, 0.07],
      [20, 2.8, 0.04],
      [60, 2.9, 0.075],
      [80, 0.9, 0.08],
    ] as const) {
      const depth = Math.round((R - 0.2) * 1000) / 1000;
      expect(touched(solids, x - radius - 0.2, 0.6, 0), `${x}`).toEqual({
        ...{ on: "thing", depth, normal: [-1, 0, 0] },
      });
      expect(touched(solids, x, top + 0.2, 0)?.normal, `${x}`).toEqual([0, 1, 0]);
      expect(touched(solids, x, top + 0.3, 0), `${x}`).toBeUndefined();
    }
    // The contrast board of the big signal is higher than its pole.
    expect(touched(solids, 39.725, 0.6, 0)?.normal).toEqual([-1, 0, 0]);
    expect(touched(solids, 40.19, 4.2, 0)?.normal).toEqual([0, 1, 0]);
    expect(touched(solids, 40.19, 4.3, 0)).toBeUndefined();
  });

  it("feels the plate of a sign and the heads of a signal and a lamp", () => {
    const { solids } = posts();
    // The plate faces +x and is 0.6 m wide from 2.2 m up.
    expect(touched(solids, 20.2, 2.5, 0.28)).toEqual({
      ...{ on: "thing", depth: 0.1, normal: [1, 0, 0] },
    });
    expect(touched(solids, 20.2, 1.7, 0.28)).toBeUndefined();
    expect(touched(solids, 40.5, 3.25, 0.3)?.on).toBe("thing");
    expect(touched(solids, 60.45, 2.45, 0.1)?.on).toBe("thing");
    // From below and from above the head of the lamp, 1.35 m from the pole.
    expect(touched(solids, 1.35, 6.1, 0)?.normal).toEqual([0, -1, 0]);
    expect(touched(solids, 1.35, 6.6, 0)?.normal).toEqual([0, 1, 0]);
    expect(touched(solids, 1.35, 5.9, 0)).toBeUndefined();
  });

  it("leans with a bent post, and lets the ball pass where a post has broken", () => {
    const { solids, posts: field } = posts();
    field.hit(0, 20, [0, 1], [0, 1]);
    for (let step = 0; step < 600; step++) field.step(1 / 60);
    // At 3 m it leans 3 m · tan 20° = 1.09 m to the side.
    expect(touched(solids, 0, 3, 0)).toBeUndefined();
    expect(touched(solids, 0, 3, 1.09)?.on).toBe("thing");
    field.hit(0, 90, [0, 1], [0, 1]);
    expect(touched(solids, 0, 3, 1.09)).toBeUndefined();
    expect(touched(solids, 0, 0.6, 0.2)).toBeUndefined();
  });
});
