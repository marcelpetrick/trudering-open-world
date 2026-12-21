// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { createCollider } from "../../../src/game/collision";
import {
  PICNIC_HALF_SIZE,
  picnicPoint,
  picnicSeats,
  picnicSite,
} from "../../../src/picnic/placement";

const noWalls = createCollider([], []);

it("samples height per point across a raised kerb, including each seat", () => {
  const height = (x: number, z: number) => z / 4 + (x >= 4 ? 0.15 : 0);
  const site = picnicSite({ x: 3.6, z: 2, heading: Math.PI / 2 }, height, noWalls);
  expect(site.x).toBeCloseTo(4.16);
  expect(site.z).toBeCloseTo(2);
  expect(site.yaw).toBe(Math.PI / 2);
  expect(picnicPoint(site, 0, -PICNIC_HALF_SIZE)).toEqual({
    x: expect.closeTo(3.36) as number,
    y: expect.closeTo(0.5) as number,
    z: expect.closeTo(2) as number,
  });
  const [red, white] = picnicSeats(site);
  expect(red).toEqual({
    x: expect.closeTo(4.54) as number,
    y: expect.closeTo(0.7925) as number,
    z: expect.closeTo(2.57) as number,
    heading: expect.any(Number) as number,
  });
  expect(white).toEqual({
    x: expect.closeTo(4.54) as number,
    y: expect.closeTo(0.5075) as number,
    z: expect.closeTo(1.43) as number,
    heading: expect.any(Number) as number,
  });
  expect(Math.sin(red.heading)).toBeLessThan(0);
  expect(Math.sin(white.heading)).toBeLessThan(0);
});

it("tries a clear heading beside a wall and keeps the requested spot when boxed in", () => {
  const wall = createCollider(
    [
      [
        { x: -5, z: 1 },
        { x: 5, z: 1 },
        { x: 5, z: 5 },
        { x: -5, z: 5 },
      ],
    ],
    [],
  );
  const spot = { x: 0, z: 0, heading: 0 };
  expect(picnicSite(spot, () => 0, wall).yaw).toBe(Math.PI / 2);
  const blocked = createCollider(
    [
      [
        { x: -2, z: -2 },
        { x: 2, z: -2 },
        { x: 2, z: 2 },
        { x: -2, z: 2 },
      ],
    ],
    [],
  );
  expect(picnicSite(spot, () => 0, blocked).yaw).toBe(0);
});
