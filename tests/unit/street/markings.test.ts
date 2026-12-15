// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { dashPieces, groundHeight, markingGeometry, subdivide } from "../../../src/street/markings";

describe("road marking dashes", () => {
  it("keeps a solid line whole", () => {
    expect(
      dashPieces([
        [0, 0],
        [10, 0],
      ]),
    ).toEqual([
      [
        [0, 0],
        [10, 0],
      ],
    ]);
  });

  it("cuts 3 m dashes with 6 m gaps from the start, across vertices", () => {
    const line: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 20],
    ];
    expect(dashPieces(line, [3, 6])).toEqual([
      [
        [0, 0],
        [3, 0],
      ],
      [
        [4, 5],
        [4, 8],
      ],
      [
        [4, 14],
        [4, 17],
      ],
    ]);
    expect(
      dashPieces(
        [
          [0, 0],
          [2, 0],
          [2, 3],
        ],
        [3, 6],
      ),
    ).toEqual([
      [
        [0, 0],
        [2, 0],
        [2, 1],
      ],
    ]);
  });

  it("drops a dash that would be cut short at the end, and skips repeated points", () => {
    expect(
      dashPieces(
        [
          [0, 0],
          [0, 0],
          [10, 0],
        ],
        [3, 6],
      ),
    ).toEqual([
      [
        [0, 0],
        [3, 0],
      ],
    ]);
  });

  it("subdivides long segments so the strip follows the ground", () => {
    expect(
      subdivide(
        [
          [0, 0],
          [5, 0],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [5 / 3, 0],
      [10 / 3, 0],
      [5, 0],
    ]);
    expect(
      subdivide(
        [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
    expect(
      subdivide(
        [
          [0, 0],
          [0, 0],
          [1, 0],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });
});

describe("ground height", () => {
  const terrain = (x: number, z: number) => x + z;

  it("takes the drawn road surface and falls back to the terrain off the road", () => {
    const road = (x: number) => (x < 5 ? 1.5 : undefined);
    const ground = groundHeight({ terrain, road });
    expect([ground(1, 2), ground(6, 2)]).toEqual([1.5, 8]);
    expect(groundHeight({ terrain })(3, 4)).toBe(7);
  });
});

describe("marking geometry", () => {
  const flat = (x: number, z: number) => 0.5 + x * 0 + z * 0;

  it("builds one white strip per dash, lifted above the road", () => {
    const geometry = markingGeometry(
      [
        {
          w: 0.5,
          p: [
            [0, 0],
            [2, 0],
          ],
        },
      ],
      [],
      flat,
    );
    const position = geometry.getAttribute("position");
    expect(position.count).toBe(4);
    expect(Array.from(position.array)).toEqual(
      [0, 0.52, -0.25, 0, 0.52, 0.25, 2, 0.52, -0.25, 2, 0.52, 0.25].map(Math.fround),
    );
    expect(Array.from(geometry.getIndex()?.array ?? [])).toEqual([0, 1, 2, 1, 3, 2]);
    expect(Array.from(geometry.getAttribute("color").array.slice(0, 3))).toEqual(
      [0.92, 0.92, 0.9].map(Math.fround),
    );
  });

  it("drops a line that collapses to one point and keeps reversals finite", () => {
    const collapsed = markingGeometry(
      [
        {
          w: 0.12,
          p: [
            [5, 5],
            [5, 5],
          ],
        },
      ],
      [],
      flat,
    );
    expect(collapsed.getAttribute("position").count).toBe(0);
    const reversal = markingGeometry(
      [
        {
          w: 0.12,
          p: [
            [0, 0],
            [1, 0],
            [0, 0],
          ],
        },
      ],
      [],
      flat,
    );
    const positions = Array.from(reversal.getAttribute("position").array);
    expect(positions).toHaveLength(18);
    expect(positions.every(Number.isFinite)).toBe(true);
    // At the turn the strip lies across the incoming segment.
    expect(positions.slice(6, 12)).toEqual([1, 0.52, -0.06, 1, 0.52, 0.06].map(Math.fround));
  });

  it("adds dark manhole covers as hexagons", () => {
    const geometry = markingGeometry([], [[3, 4]], flat);
    expect(geometry.getAttribute("position").count).toBe(7);
    expect(geometry.getIndex()?.count).toBe(18);
    expect(geometry.getAttribute("position").getY(0)).toBeCloseTo(0.51, 6);
  });
});
