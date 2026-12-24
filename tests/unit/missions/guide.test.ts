// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the route to the next checkpoint for the minimap, at a low cost.
import { describe, expect, it, vi } from "vitest";
import { createGuide } from "../../../src/missions/guide";
import type { StreetRoute, Streets } from "../../../src/missions/streets";
import { longStreet } from "./fixtures";

/** Streets that go straight to the target, with counters for the work. */
function counted(route?: (x: number, z: number) => StreetRoute | undefined) {
  const from = vi.fn(
    route ??
      ((x: number, z: number) => ({
        metres: 100 - x,
        seconds: (100 - x) / 10,
        points: [
          { x, z },
          { x: 100, z: 0 },
        ],
      })),
  );
  const toward = vi.fn(() => ({ from }));
  return { streets: { toward } satisfies Streets, toward, from };
}

const EAST = { x: 100, z: 0 };
const WEST = { x: -100, z: 0 };

describe("the guide", () => {
  it("gives the points, the distance and the direction along the street", () => {
    const view = createGuide(longStreet()).step({ x: 0, z: 1.5 }, { x: 100, z: 4.5 });
    expect(view?.points.map(({ x, z }) => [x, Math.round(z * 10) / 10])).toEqual([
      [0, 1.5],
      [expect.closeTo(100, 6), 1.5],
      [100, 4.5],
    ]);
    expect(view?.metres).toBeCloseTo(103, 6);
    // East is +x: a quarter turn from +z, as the heading of the car.
    expect(view?.heading).toBeCloseTo(Math.PI / 2, 6);
  });

  it("points to a spot 15 m ahead on the route, past the first corner", () => {
    const corner = counted(() => ({
      metres: 109,
      seconds: 11,
      points: [
        { x: 0, z: 0 },
        { x: 0, z: 9 },
        { x: 100, z: 9 },
      ],
    }));
    // 9 m south and 6 m east.
    const view = createGuide(corner.streets).step({ x: 0, z: 0 }, EAST);
    expect(view?.heading).toBeCloseTo(Math.atan2(6, 9), 9);
  });

  it("points along the second street of a route far from the origin", () => {
    const player = { x: -50, z: 200 };
    const { streets } = counted(() => ({
      ...{ metres: 60, seconds: 6 },
      points: [player, { x: -56, z: 208 }, { x: -44, z: 224 }],
    }));
    // 10 m along the first street, then 5 of the 20 m of the second one.
    expect(createGuide(streets).step(player, EAST)?.heading).toBeCloseTo(Math.atan2(-3, 12), 9);
  });

  it("points to the target when it is nearer than that", () => {
    const { streets } = counted(() => ({
      metres: 5,
      seconds: 1,
      points: [
        { x: 0, z: 0 },
        { x: -3, z: -4 },
      ],
    }));
    expect(createGuide(streets).step({ x: 0, z: 0 }, WEST)?.heading).toBeCloseTo(
      Math.atan2(-3, -4),
      9,
    );
  });

  it("searches the network once per target and the route twice a second", () => {
    const { streets, toward, from } = counted();
    const guide = createGuide(streets);
    const first = guide.step({ x: 0, z: 0 }, EAST);
    for (let tick = 1; tick < 30; tick++) {
      expect(guide.step({ x: tick, z: 0 }, EAST)).toBe(first);
    }
    expect(from).toHaveBeenCalledTimes(1);
    expect(guide.step({ x: 30, z: 0 }, EAST)?.metres).toBe(70);
    expect(from).toHaveBeenCalledTimes(2);
    for (let tick = 31; tick < 120; tick++) guide.step({ x: tick, z: 0 }, EAST);
    expect(from).toHaveBeenCalledTimes(4);
    expect(toward).toHaveBeenCalledExactlyOnceWith(EAST);
  });

  it("drops the old route at once for a new target and keeps the pace of the searches", () => {
    const { streets, toward, from } = counted();
    const guide = createGuide(streets);
    guide.step({ x: 0, z: 0 }, EAST);
    expect(guide.step({ x: 0, z: 0 }, WEST)).toBeUndefined();
    for (let tick = 2; tick < 30; tick++) guide.step({ x: 0, z: 0 }, WEST);
    expect(from).toHaveBeenCalledTimes(1);
    expect(toward).toHaveBeenCalledTimes(1);
    expect(guide.step({ x: 0, z: 0 }, WEST)).toBeDefined();
    expect(toward).toHaveBeenLastCalledWith(WEST);
    // A target straight to the south of the old one is a new target too.
    expect(guide.step({ x: 0, z: 0 }, { ...WEST, z: 50 })).toBeUndefined();
    expect(guide.step({ x: 0, z: 0 }, WEST)).toBeUndefined();
    // An equal target in a new object is the same target.
    for (let tick = 0; tick < 30; tick++) guide.step({ x: 0, z: 0 }, { ...WEST });
    expect(toward).toHaveBeenCalledTimes(2);
  });

  it("shows nothing without a target or without a street", () => {
    const { streets, toward, from } = counted();
    const guide = createGuide(streets);
    expect(guide.step({ x: 0, z: 0 }, undefined)).toBeUndefined();
    expect(toward).not.toHaveBeenCalled();
    expect(guide.step({ x: 0, z: 0 }, EAST)).toBeDefined();
    expect(guide.step({ x: 0, z: 0 }, undefined)).toBeUndefined();
    expect(from).toHaveBeenCalledTimes(1);
    const none = counted(() => undefined);
    expect(createGuide(none.streets).step({ x: 0, z: 0 }, EAST)).toBeUndefined();
  });

  it("points north at the target itself", () => {
    const { streets } = counted((x, z) => ({ metres: 0, seconds: 0, points: [{ x, z }] }));
    expect(createGuide(streets).step({ x: 100, z: 0 }, EAST)).toEqual({
      metres: 0,
      seconds: 0,
      points: [{ x: 100, z: 0 }],
      heading: 0,
    });
  });
});
