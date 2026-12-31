// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-102: the ponds and the tracks that the car grid does not know.
import { expect, it } from "vitest";
import { isDry, isOffTracks, PONDS, RAILWAY } from "../../../src/game/keepOff";

it("a round thing beside a pond is dry when it also misses the corners of the squares of water", () => {
  const [x, z, radius] = PONDS[0] as (typeof PONDS)[number];
  expect(isDry(x - radius - 1.72, z, 1)).toBe(true);
  expect(isDry(x - radius - Math.SQRT1_2 - 0.99, z, 1)).toBe(false);
});

it("nobody is on the tracks beside their strip and past its end", () => {
  type Knot = [x: number, z: number, reach: number];
  const [[ax, az, first], [bx, bz, last]] = RAILWAY[0]?.slice(-2) as [Knot, Knot];
  const long = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / long, (bz - az) / long];
  const past = (metres: number) => isOffTracks(bx + ux * metres, bz + uz * metres, 1);
  expect([past(last + 0.99), past(last + 1.01)]).toEqual([false, true]);
  // Half way the strip is as wide as the mean of both ends.
  const middle = (aside: number) =>
    isOffTracks((ax + bx) / 2 - uz * aside, (az + bz) / 2 + ux * aside, 1);
  const reach = (first + last) / 2;
  expect([0, reach + 0.99, reach + 1.01].map(middle)).toEqual([false, false, true]);
  expect(isOffTracks(0, 0, 100)).toBe(true);
});

it("the strips hold the outer tracks of OpenStreetMap, and end a few metres beside them", () => {
  // The northern and the southern track of each strip, at some of their bends.
  const north = [
    [523, -625],
    [201, -723],
    [-134, -812],
    [-2414, -1496],
    [-2034, -1388],
    [-1737, -1279],
  ] as const;
  const south = [
    [132, -722],
    [-68, -776],
    [-395, -860],
    [-1961, -1319],
    [-1612, -1218],
  ] as const;
  const off = (dz: number) => (at: readonly [number, number]) => isOffTracks(at[0], at[1] + dz, 0);
  expect([...north, ...south].filter(off(0))).toEqual([]);
  expect(north.filter((at) => !off(-14)(at))).toEqual([]);
  expect(south.filter((at) => !off(14)(at))).toEqual([]);
});
