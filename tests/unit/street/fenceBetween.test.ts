// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-087: a fence or hedge between two places, as the map has it and as it stands now.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { createRng } from "../../../src/rng";
import { createBreakables, type Break } from "../../../src/street/breakables";
import { createFenceBetween } from "../../../src/street/fenceBetween";
import { emptyStreetLife, type BarrierRecord } from "../../../src/street/furniture";

type Barrier = Pick<Break, "barrier">;
/** A line along z at x = 0, from z = -30 to z = 30. */
const line = (change: Partial<BarrierRecord> = {}): BarrierRecord => ({
  p: [
    [0, -30],
    [0, 30],
  ],
  h: 1,
  ...change,
});
const between = (fences: BarrierRecord[], hedges: BarrierRecord[] = [], breaks: Barrier[] = []) =>
  createFenceBetween({ fences, hedges }, () => breaks);

describe("a fence between two places (REQ-087)", () => {
  it.each([
    ["across it", [-1, 0, 1, 0], true],
    ["across it the other way", [1, 5, -1, -5], true],
    ["just inside its end", [-1, 29.9, 1, 29.9], true],
    ["just past its end", [-1, 30.1, 1, 30.1], false],
    ["just past its start", [-1, -30.1, 1, -30.1], false],
    ["up to it", [-1, 0, -0.01, 0], false],
    ["away from it", [0.01, 0, 1, 0], false],
    ["along it", [0.5, -20, 0.5, 20], false],
    ["nowhere", [0, 0, 0, 0], false],
    ["over many cells", [-200, 10, 200, 12], true],
    ["far away", [500, 0, 502, 0], false],
  ] as const)("%s", (_, [ax, az, bx, bz], expected) => {
    for (const which of ["built", "standing"] as const) {
      expect(between([line()])(ax, az, bx, bz, which)).toBe(expected);
      expect(between([], [line()])(ax, az, bx, bz, which)).toBe(expected);
    }
  });

  it("leaves out the hedges when only a fence counts (CR-09)", () => {
    const hedged = between(
      [line()],
      [
        line({
          p: [
            [9, -30],
            [9, 30],
          ],
        }),
      ],
    );
    const across = (x: number, only?: "fence") => hedged(x - 1, 0, x + 1, 0, "standing", only);
    expect([across(0), across(9)]).toEqual([true, true]);
    expect([across(0, "fence"), across(9, "fence")]).toEqual([true, false]);
  });

  it("finds each piece of a line with a corner", () => {
    const bent = between([
      line({
        p: [
          [0, 0],
          [0, 40],
          [40, 40],
        ],
      }),
    ]);
    expect(bent(-1, 20, 1, 20, "built")).toBe(true);
    expect(bent(20, 39, 20, 41, "built")).toBe(true);
    expect(bent(20, 20, 21, 20, "built")).toBe(false);
  });

  it("leaves out what is too low to stop a car, and the opening of a gate", () => {
    expect(between([line({ h: 0.19 })])(-1, 0, 1, 0, "built")).toBe(false);
    expect(between([line({ h: 0.2 })])(-1, 0, 1, 0, "built")).toBe(true);
    // 3 m wide, in the middle of the line at z = 0, without leaves.
    const gate = between([line({ gates: [[30, 3, 0]] })]);
    expect([1.4, 1.6].map((z) => gate(-1, z, 1, z, "built"))).toEqual([false, true]);
  });

  it("knows the openings that were torn, also one after the other", () => {
    const breaks: Barrier[] = [];
    const fenced = between(
      [line()],
      [
        line({
          p: [
            [9, 0],
            [9, 5],
          ],
        }),
      ],
      breaks,
    );
    expect(fenced(-1, 0, 1, 0, "standing")).toBe(true);
    // The hedge is piece 0, so the fence is piece 1. A break of a tree has no barrier.
    const torn = (standing: (readonly [number, number])[]): Barrier => ({
      barrier: { ref: 1, from: [0, 0], to: [0, 0], standing },
    });
    breaks.push(
      {},
      torn([
        [0, 29],
        [32, 60],
      ]),
    );
    const across = (z: number) => fenced(-1, z, 1, z, "standing");
    expect([-1.1, 0, 1.9, 2.1, 20].map(across)).toEqual([true, false, false, true, true]);
    breaks.push(torn([[0, 29]]));
    expect([-1.1, 20].map(across)).toEqual([true, false]);
    expect(fenced(-1, 20, 1, 20, "built")).toBe(true);
    expect(fenced(8, 2, 10, 2, "standing")).toBe(true);
  });

  it("answers for every way like a look at each single piece (REQ-073)", () => {
    const random = createRng(23);
    const range = (from: number, to: number) => random.range(from, to);
    const place = (reach: number) => [range(-reach, reach), range(-reach, reach)] as const;
    const lines = Array.from({ length: 80 }, () => {
      const [x, z] = place(60);
      return line({
        p: [[x, z], ...[1, 2].map(() => [x + range(-9, 9), z + range(-9, 9)])] as never,
      });
    });
    const [hedges, fences] = [lines.slice(0, 30), lines.slice(30)];
    // Two pieces for each line, the hedges first. Every fifth piece has an opening in its middle.
    const pieces = lines.flatMap(({ p }, i) =>
      [0, 1].map((at) => ({ a: p[at], b: p[at + 1], hedge: i < 30, ref: 2 * i + at })),
    ) as { a: [number, number]; b: [number, number]; hedge: boolean; ref: number }[];
    const long = ({ a, b }: (typeof pieces)[number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const isTorn = ({ ref }: { ref: number }) => ref % 5 === 0;
    const breaks = pieces.filter(isTorn).map((piece): Barrier => {
      const [ref, length] = [piece.ref, long(piece)];
      const standing = [
        [0, length / 3],
        [length / 2, length],
      ] as const;
      return { barrier: { ref, from: [0, 0], to: [0, 0], standing } };
    });
    const asked = between(fences, hedges, breaks);
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
      const [ax, az] = place(70);
      // Steps of a person within a cell, ways over some cells, and nowhere at all.
      const far = [0, 0.03, 1, 20, 60][random.int(5)] as number;
      const [bx, bz] = [ax + range(-far, far), az + range(-far, far)];
      for (const which of ["built", "standing"] as const)
        for (const only of [undefined, "fence"] as const) {
          const expected = pieces.some((piece) => {
            const { a, b, hedge } = piece;
            if (only && hedge) return false;
            /** On which side of the line from p to q a place is. */
            const side = (p: readonly number[], q: readonly number[], x: number, z: number) =>
              ((q[0] as number) - (p[0] as number)) * (z - (p[1] as number)) -
              ((q[1] as number) - (p[1] as number)) * (x - (p[0] as number));
            const [from, to] = [side(a, b, ax, az), side(a, b, bx, bz)];
            const way = [[ax, az] as const, [bx, bz] as const] as const;
            const [start, end] = [side(...way, ...a), side(...way, ...b)];
            if (from * to >= 0 || start * end >= 0) return false;
            const share = start / (start - end);
            return which === "built" || !isTorn(piece) || share <= 1 / 3 || share >= 1 / 2;
          });
          expect(asked(ax, az, bx, bz, which, only)).toBe(expected);
          if (expected) hits += 1;
        }
    }
    expect(hits).toBeGreaterThan(1000);
  });

  it("follows a car that drives through a fence (breakables.ts)", () => {
    const street = { ...emptyStreetLife(), fences: [line()] };
    const grid = createCarCollisionGrid([], [], 25);
    const field = createBreakables({ grid, street, trees: [], groundAt: () => 0 });
    const fenced = createFenceBetween(street, () => field.breaks);
    expect(fenced(-1, 0, 1, 0, "standing")).toBe(true);
    const [item] = [...field.grid.cells.values()].flat();
    if (!item) throw new Error("no fence");
    const contact = { kind: "fence", point: [0, 0], normal: [-1, 0], impactSpeed: 20 } as const;
    const car = { x: -2, z: 0, heading: Math.PI / 2, speed: 20, mass: 1250, width: 1.8 };
    expect(field.strike(item, contact, car)?.barrier).toBeDefined();
    expect(fenced(-1, 0, 1, 0, "standing")).toBe(false);
    expect(fenced(-1, 10, 1, 10, "standing")).toBe(true);
    expect(fenced(-1, 0, 1, 0, "built")).toBe(true);
  });
});
