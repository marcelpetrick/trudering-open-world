// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, A-410: who is done goes off the road with their vehicle.
import { describe, expect, it, vi } from "vitest";
import { roadsideOf } from "../../../../src/modes/cityRace/roadside";

const CAR = { length: 4, width: 1.8 };
/** A street along z, 3 m to each side of x = 0. */
const onStreet = (x: number) => Math.abs(x) < 3;

describe("the place beside the road", () => {
  it("is the nearest one where the whole vehicle is off the street, with its direction", () => {
    const place = roadsideOf({ x: 1, z: 50, heading: 0 }, CAR, { onStreet, isFree: () => true });
    // 1 + 4 - 0.9 > 3, and 2 m to the side are too few.
    expect(place).toEqual({ x: 5, z: 50, heading: 0 });
  });

  it("follows the direction of the vehicle", () => {
    const across = (_x: number, z: number) => Math.abs(z) < 3;
    const heading = Math.PI / 2;
    const place = roadsideOf({ x: 7, z: -1, heading }, CAR, {
      onStreet: across,
      isFree: () => true,
    });
    expect(place?.x).toBeCloseTo(7, 9);
    expect(place?.z).toBeCloseTo(-5, 9);
    expect(place?.heading).toBe(heading);
  });

  it("is free: a wall sends it to the other side or farther along", () => {
    const isFree = vi.fn(({ x, z }: { x: number; z: number }) => x < 0 && z >= 6);
    const place = roadsideOf({ x: 0, z: 0, heading: 0 }, CAR, { onStreet, isFree });
    expect(place).toEqual({ x: -4, z: 6, heading: 0 });
  });

  it("is nowhere when nothing is free, and then the vehicle stays", () => {
    const pose = { x: 0, z: 0, heading: 0 };
    expect(roadsideOf(pose, CAR, { onStreet, isFree: () => false })).toBeUndefined();
    expect(roadsideOf(pose, CAR, { onStreet: () => true, isFree: () => true })).toBeUndefined();
  });
});
