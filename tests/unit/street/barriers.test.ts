// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a car opens a fence or hedge only where it hits it.
import { describe, expect, it } from "vitest";
import {
  barrierPieces,
  cutStretch,
  openingAt,
  pointOn,
  spareBoxes,
  stretchRing,
  type BarrierPiece,
} from "../../../src/street/barriers";

const line = (length: number): BarrierPiece => ({
  kind: "fence",
  a: [0, 0],
  b: [length, 0],
  length,
  height: 1,
  seed: 0,
  line: 0,
  halfWidth: 0.025,
});
/** The middle of the car 2.05 m before the line at x, driving at `degrees` to it (90 is square). */
const carAt = (x: number, degrees = 90) => {
  const angle = (degrees * Math.PI) / 180;
  return { x, z: -2.05, heading: Math.PI / 2 - angle };
};
const size = ([from, to]: readonly [number, number]) => to - from;

describe("barrierPieces", () => {
  it("gives every mapped line its own number by its place, to the centimetre", () => {
    const seed = (x: number, z: number) =>
      barrierPieces({
        hedges: [],
        fences: [
          {
            p: [
              [x, z],
              [x + 9, z],
              [x + 9, z + 9],
            ],
            h: 1,
          },
        ],
      }).map((piece) => piece.seed);
    const [one, two] = seed(12.34, -56.78);
    expect(one).toBe(two);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(1);
    expect(seed(12.3401, -56.7799)).toEqual([one, one]);
    expect(seed(12.35, -56.78)).not.toEqual([one, one]);
    expect(seed(12.34, -56.79)).not.toEqual([one, one]);
  });

  it("lists the hedges, then the fences, without repeated points; low ones stop no car", () => {
    const pieces = barrierPieces({
      hedges: [
        {
          p: [
            [0, 0],
            [3, 4],
            [3, 4],
            [3, 5],
          ],
          h: 1.2,
        },
      ],
      fences: [
        {
          p: [
            [0, 0],
            [2, 0],
          ],
          h: 0.2,
        },
        {
          p: [
            [0, 0],
            [2, 0],
          ],
          h: 0.19,
        },
        {
          p: [
            [0, 0],
            [0.009, 0],
          ],
          h: 1,
        },
      ],
    });
    // A line at the origin has the seed 0; the pieces of one line share theirs.
    expect(pieces).toEqual([
      {
        kind: "hedge",
        a: [0, 0],
        b: [3, 4],
        length: 5,
        height: 1.2,
        seed: 0,
        line: 0,
        halfWidth: 0.4,
      },
      {
        kind: "hedge",
        a: [3, 4],
        b: [3, 5],
        length: 1,
        height: 1.2,
        seed: 0,
        line: 0,
        halfWidth: 0.4,
      },
      {
        kind: "fence",
        a: [0, 0],
        b: [2, 0],
        length: 2,
        height: 0.2,
        seed: 0,
        line: 1,
        halfWidth: 0.025,
      },
      {
        kind: "fence",
        a: [0, 0],
        b: [2, 0],
        length: 2,
        height: 0.19,
        seed: 0,
        line: 2,
        halfWidth: undefined,
      },
      {
        kind: "fence",
        a: [0, 0],
        b: [0.009, 0],
        length: 0.009,
        height: 1,
        seed: 0,
        line: 3,
        halfWidth: undefined,
      },
    ]);
  });

  it("reserves one box per possible cut, up to 1000", () => {
    expect(spareBoxes([line(2.4), line(10), line(7.4)])).toBe(6);
    expect(spareBoxes([line(1e6)])).toBe(1000);
  });
});

describe("a line with open gates (CR-09)", () => {
  type Line = Parameters<typeof barrierPieces>[0]["fences"][number];
  const open = (gates: Line["gates"], more: Partial<Line> = {}) =>
    barrierPieces({
      hedges: [],
      fences: [
        {
          p: [
            [0, 0],
            [10, 0],
            [10, 10],
          ],
          h: 1.4,
          look: "bars",
          ...more,
          ...(gates && { gates }),
        },
      ],
    });
  const clean = (value: number) => +value.toFixed(6) + 0;
  const ends = (pieces: readonly BarrierPiece[]) =>
    pieces.map(({ a, b }) => [...a, ...b].map(clean));

  it("is the same line without a gate and with an empty list", () => {
    expect(open([])).toEqual(open(undefined));
    expect(ends(open([]))).toEqual([
      [0, 0, 10, 0],
      [10, 0, 10, 10],
    ]);
  });

  it("leaves a gap, and what stands keeps the seed, the line and the look", () => {
    const pieces = open([[5, 3, 0]]);
    expect(ends(pieces)).toEqual([
      [0, 0, 3.5, 0],
      [6.5, 0, 10, 0],
      [10, 0, 10, 10],
    ]);
    const [whole] = open([]) as [BarrierPiece];
    for (const piece of pieces) {
      const { seed, line, look, height, halfWidth, kind } = whole;
      expect(piece).toMatchObject({ seed, line, look, height, halfWidth, kind });
      expect(piece.length).toBeCloseTo(
        Math.hypot(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1]),
      );
    }
  });

  it("hangs one leaf up to 2.5 m, at 90 degrees, on the side of the record", () => {
    // Walking along the line to the east, the north (-z) is on the left.
    expect(ends(open([[5, 2, 1]]))[3]).toEqual([4, 0, 4, -2]);
    expect(ends(open([[5, 2.5, -1]]))[3]).toEqual([3.75, 0, 3.75, 2.5]);
    const leaf = open([[5, 2, 1]])[3] as BarrierPiece;
    const [post] = open([[5, 2, 1]]) as [BarrierPiece];
    expect({ ...leaf, a: 0, b: 0, length: 0 }).toEqual({ ...post, a: 0, b: 0, length: 0 });
    expect(leaf.length).toBe(2);
  });

  it("hangs two leaves of half the width in a wider gate", () => {
    expect(ends(open([[5, 4, 1]])).slice(3)).toEqual([
      [3, 0, 3, -2],
      [7, 0, 7, -2],
    ]);
  });

  it("opens around a corner, with leaves that do not cross", () => {
    const pieces = ends(open([[10, 4, 1]]));
    expect(pieces.slice(0, 2)).toEqual([
      [0, 0, 8, 0],
      [10, 2, 10, 10],
    ]);
    // Both stand square to the straight way from post to post.
    const half = clean(Math.SQRT2);
    expect(pieces.slice(2)).toEqual([
      [8, 0, clean(8 + Math.SQRT2), -half],
      [10, 2, clean(10 + Math.SQRT2), clean(2 - Math.SQRT2)],
    ]);
  });

  it("lets a rest under 0.5 m go, and hangs the leaf on the part that stands", () => {
    // 0.4 m would stand before the gate.
    expect(ends(open([[1.4, 2, 1]]))).toEqual([
      [2.4, 0, 10, 0],
      [10, 0, 10, 10],
      [2.4, 0, 2.4, -2],
    ]);
    // Between two gates 0.3 m would stand; the order in the record does not matter.
    const two = [
      [5.3, 2, 0],
      [3, 2, 0],
    ] as const;
    expect(ends(open(two))).toEqual([
      [0, 0, 2, 0],
      [6.3, 0, 10, 0],
      [10, 0, 10, 10],
    ]);
  });

  it("opens only up to the end of the line, also from a gate beyond it", () => {
    expect(ends(open([[20, 3, -1]]))).toEqual([
      [0, 0, 10, 0],
      [10, 0, 10, 8.5],
      // It runs south there, so the right side is the west. The other post is no part of this line:
      // one leaf closes the whole gate.
      [10, 8.5, 7, 8.5],
    ]);
    expect(ends(open([[-0.5, 3, 0]]))[0]).toEqual([1, 0, 10, 0]);
    // A gate as long as the line leaves nothing, not even a leaf.
    expect(open([[10, 30, 1]])).toEqual([]);
    // Far behind the end nothing opens and no leaf hangs.
    expect(ends(open([[40, 3, 1]]))).toEqual(ends(open([])));
  });

  it("keeps a mapped line that is shorter than a rest, and a hedge opens too", () => {
    const p = [
      [0, 0],
      [0.3, 0],
    ] as const;
    expect(barrierPieces({ hedges: [{ p, h: 1 }], fences: [] })).toHaveLength(1);
    const hedge = {
      p: [
        [0, 0],
        [9, 0],
      ] as const,
      h: 1,
      gates: [[4, 2, 0]] as const,
    };
    expect(ends(barrierPieces({ hedges: [hedge], fences: [] }))).toEqual([
      [0, 0, 3, 0],
      [5, 0, 9, 0],
    ]);
  });
});

describe("stretches", () => {
  it("gives points and the outline along the piece", () => {
    const piece = { ...line(5), b: [3, 4] as const };
    expect(pointOn(piece, 2.5)).toEqual([1.5, 2]);
    const ring = stretchRing(piece, [0, 5], 0.5);
    expect(ring.flat().map((value) => +value.toFixed(9))).toEqual([
      0.4, -0.3, 3.4, 3.7, 2.6, 4.3, -0.4, 0.3,
    ]);
  });

  it("opens 2.6 m around the middle of the car on a square hit", () => {
    const [from, to] = openingAt(line(100), [0, 100], [50, 0], carAt(50), 1.8);
    expect(from).toBeCloseTo(48.7, 9);
    expect(to).toBeCloseTo(51.3, 9);
  });

  it("follows the middle of the car when a corner touches first, and holds the contact", () => {
    // The left front corner touches at 50.9; the middle of the car crosses the line at 50.
    const [from, to] = openingAt(line(100), [0, 100], [50.9, 0], carAt(50), 1.8);
    expect(from).toBeCloseTo(48.7, 9);
    expect(to).toBeCloseTo(51.3, 9);
    // A middle that is far away cannot pull the opening off the contact point.
    const far = openingAt(line(100), [0, 100], [50, 0], carAt(20), 1.8);
    expect(far[0]).toBeCloseTo(47.8, 9);
    expect(far[1]).toBeCloseTo(50.4, 9);
  });

  it("opens wider on a slanting hit, at most 3.5 m, also along the line", () => {
    const at = (degrees: number) =>
      size(openingAt(line(100), [0, 100], [50, 0], carAt(50, degrees), 1.8));
    expect(at(60)).toBeCloseTo(1.8 / Math.sin(Math.PI / 3) + 0.8, 9);
    expect(at(-60)).toBeCloseTo(at(60), 9);
    expect(at(20)).toBe(3.5);
    expect(at(0)).toBe(3.5);
    // A narrow vehicle still opens 2 m.
    expect(size(openingAt(line(100), [0, 100], [50, 0], carAt(50), 0.8))).toBe(2);
  });

  it("opens the width of the tank and 0.8 m, also on a slanting hit (REQ-058)", () => {
    const at = (degrees: number) =>
      size(openingAt(line(100), [0, 100], [50, 0], carAt(50, degrees), 3.7));
    expect(at(90)).toBeCloseTo(4.5, 9);
    expect(at(20)).toBeCloseTo(4.5, 9);
  });

  it("stays on the stretch that was hit", () => {
    expect(openingAt(line(100), [10, 100], [10, 0], carAt(10), 1.8)).toEqual([10, 12.6]);
    const end = openingAt(line(100), [0, 90], [90, 0], carAt(90), 1.8);
    expect([+end[0].toFixed(9), end[1]]).toEqual([87.4, 90]);
    expect(openingAt(line(1), [0, 1], [0.5, 0], carAt(0.5), 1.8)).toEqual([0, 1]);
  });

  it("leaves the rests on both sides, but no stump under 0.5 m", () => {
    expect(cutStretch([0, 10], [4, 7])).toEqual([
      [0, 4],
      [7, 10],
    ]);
    expect(cutStretch([0, 10], [0.5, 9.5])).toEqual([
      [0, 0.5],
      [9.5, 10],
    ]);
    expect(cutStretch([0, 10], [0.49, 9])).toEqual([[9, 10]]);
    expect(cutStretch([0, 10], [6, 9.51])).toEqual([[0, 6]]);
    expect(cutStretch([0, 3], [0, 3])).toEqual([]);
  });
});
