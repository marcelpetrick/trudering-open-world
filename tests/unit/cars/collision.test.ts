// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  boxContact,
  boxGap,
  circleExits,
  circleOutOfBox,
  keepSpeed,
  travelOf,
  nearestOnBox,
  resolveCarAgainstBoxes,
  touchPoint,
} from "../../../src/cars/collision";

const box = (x: number, z: number, heading = 0) => ({ x, z, heading, halfLength: 2, halfWidth: 1 });

describe("NPC car collision", () => {
  it("measures the gap between two boxes, below 0 when they overlap", () => {
    expect(boxGap(box(0, 0), box(2.5, 0))).toBeCloseTo(0.5, 12);
    expect(boxGap(box(0, 0), box(0, -5))).toBeCloseTo(1, 12);
    expect(boxGap(box(0, 0), box(3.1, 0, Math.PI / 2))).toBeCloseTo(0.1, 12);
    expect(boxGap(box(0, 0), box(1.5, 0))).toBeCloseTo(-0.5, 12);
    expect(boxGap(box(3, 4), box(3, 4))).toBeCloseTo(-2, 12);
  });

  it("finds the smallest push between two overlapping boxes", () => {
    // Side by side along x: the overlap is 0.5 m on the x axis, pushing a to -x.
    const contact = boxContact(box(0, 0), box(1.5, 0));
    expect(contact?.depth).toBeCloseTo(0.5, 12);
    expect(contact?.nx).toBeCloseTo(-1, 12);
    expect(contact?.nz).toBeCloseTo(0, 12);
    expect(boxContact(box(0, 0), box(2.5, 0))).toBeUndefined();
    // A turned box: its long side lies along x.
    expect(boxContact(box(0, 0), box(3.1, 0, Math.PI / 2))).toBeUndefined();
    expect(boxContact(box(0, 0), box(0, 2.5, Math.PI / 2))?.nz).toBeCloseTo(-1, 12);
  });

  it("stops the player's car at a parked NPC car and reports the impact", () => {
    // The player drives north (+z) at 10 m/s into a car standing 3.5 m ahead.
    const player = { x: 0, z: 0, heading: 0, speed: 10, steerAngle: 0 };
    const result = resolveCarAgainstBoxes(player, [{ ...box(0, 3.5), speed: 0 }], 2, 1);
    expect(result.hit).toBe(0);
    expect(result.impact).toBeCloseTo(10, 12);
    // The normal points from the NPC car to the player's car.
    expect(result.normal[0]).toBeCloseTo(0, 12);
    expect(result.normal[1]).toBeCloseTo(-1, 12);
    expect(result.car.z).toBeCloseTo(-0.5 - 1e-6, 9);
    expect(result.car.speed).toBeCloseTo(-0.8, 12);
    expect(result.car.steerAngle).toBe(0);
  });

  it("finds the place where two boxes touch, on the side of the hit one (REQ-068)", () => {
    const hit = (dx: number, dz: number, heading = 0) => {
      const player = box(dx, dz, heading);
      const contact = boxContact(player, box(0, 0));
      if (!contact) throw new Error("no contact");
      return touchPoint(player, box(0, 0), contact);
    };
    // Straight from behind: the middle of the rear.
    expect(hit(0, -3.9)).toEqual([expect.closeTo(0, 9), expect.closeTo(-2, 9)]);
    // 1.2 m beside the middle the bumpers share only x = 0.2 to 1, and there it is.
    expect(hit(1.2, -3.9)).toEqual([expect.closeTo(0.6, 9), expect.closeTo(-2, 9)]);
    expect(hit(-1.2, -3.9)).toEqual([expect.closeTo(-0.6, 9), expect.closeTo(-2, 9)]);
    // Into the side near the front, by a car that drives across.
    expect(hit(-2.9, 1.5, Math.PI / 2)).toEqual([expect.closeTo(-1, 9), expect.closeTo(1.25, 9)]);
    // A corner that points at the side.
    const [x, z] = hit(1 + Math.hypot(2, 1) - 0.1, 0, Math.PI / 2 - Math.atan(0.5));
    expect(x).toBeCloseTo(1, 9);
    expect(Math.abs(z)).toBeLessThan(0.2);
    // Two boxes that only share an edge: the nearest point of the outline.
    const beside = { nx: 1, nz: 0, depth: 0 };
    expect(touchPoint(box(2.5, 0), box(0, 0), beside)).toEqual([1, 0]);
  });

  it("only slows a gentle touch to a stop and leaves free cars alone", () => {
    const slow = { x: 0, z: 0, heading: 0, speed: 1 };
    const touched = resolveCarAgainstBoxes(slow, [{ ...box(0, 3.9), speed: 0 }], 2, 1);
    expect([touched.car.speed, touched.hit]).toEqual([0, 0]);
    const away = { x: 0, z: 0, heading: Math.PI, speed: 2 };
    expect(resolveCarAgainstBoxes(away, [{ ...box(0, 3.9), speed: 0 }], 2, 1).car.speed).toBe(2);
    const free = resolveCarAgainstBoxes(slow, [{ ...box(0, 9), speed: 0 }], 2, 1);
    expect(free).toEqual({ car: slow, impact: 0, hit: -1, normal: [0, 0] });
  });

  it("counts the NPC car's own speed in the impact", () => {
    const standing = { x: 0, z: 0, heading: 0, speed: 0 };
    // An NPC car reversing into the player at 3 m/s from the north.
    const result = resolveCarAgainstBoxes(standing, [{ ...box(0, 3.9, Math.PI), speed: 3 }], 2, 1);
    expect(result.impact).toBeCloseTo(3, 12);
  });

  it("closes in with the box's own velocity when it slides sideways (REQ-039)", () => {
    const standing = { x: 0, z: 0, heading: 0, speed: 0 };
    // A thrown car facing +x slides towards the player at 6 m/s.
    const sliding = { ...box(0, 2.9, Math.PI / 2), speed: 0, vx: 0, vz: -6 };
    expect(resolveCarAgainstBoxes(standing, [sliding], 2, 1).impact).toBeCloseTo(6, 12);
    // Its heading alone would give no closing speed at all.
    const facing = { ...box(0, 2.9, Math.PI / 2), speed: 6 };
    expect(resolveCarAgainstBoxes(standing, [facing], 2, 1).impact).toBeCloseTo(0, 12);
  });

  it("judges a drifting car by its way, not by its nose (REQ-066)", () => {
    const kmh60 = 60 / 3.6;
    /** The way and the slip in degrees; the hit car stands along z. */
    const drift = (way: number, slip: number, x: number) => {
      const slipAngle = (slip * Math.PI) / 180;
      const car = { x, z: 0, heading: (way * Math.PI) / 180 + slipAngle, speed: kmh60 };
      return resolveCarAgainstBoxes(
        { ...car, tyres: { slipAngle } },
        [{ ...box(0, 0), speed: 0 }],
        2,
        1,
      );
    };
    // Along the side of the car with the nose turned 40° towards it: no hit, no loss of speed.
    const along = drift(0, 40, -2.4);
    expect([along.hit, along.car.speed]).toEqual([0, kmh60]);
    expect(along.normal[0]).toBeCloseTo(-1, 12);
    expect(along.impact).toBeCloseTo(0, 12);
    // 30° into its side with the nose turned away: a hit of 30 km/h, as without slip.
    for (const slip of [0, -40]) {
      const into = drift(30, slip, slip === 0 ? -2.2 : -2.3);
      expect(into.normal[0]).toBeCloseTo(-1, 12);
      expect(into.impact).toBeCloseTo(30 / 3.6, 12);
      expect(into.car.speed).toBeCloseTo(-0.08 * kmh60, 12);
    }
  });

  it("keeps the part of the player's speed that the push leaves (REQ-039)", () => {
    // Driving north at 20 m/s into a car ahead: the push of 13 m/s comes back along -z.
    expect(keepSpeed({ heading: 0, speed: 20 }, [0, -1], 13)).toBeCloseTo(7, 12);
    // A push across the car does not change its speed along the heading.
    expect(keepSpeed({ heading: 0, speed: 20 }, [1, 0], 13)).toBeCloseTo(20, 12);
    // Reversing at 10 m/s into a car behind: the push forwards leaves 3.5 m/s backwards.
    expect(keepSpeed({ heading: 0, speed: -10 }, [0, 1], 6.5)).toBeCloseTo(-3.5, 12);
    // Heading east (+x) into a car ahead.
    expect(keepSpeed({ heading: Math.PI / 2, speed: 10 }, [-1, 0], 4)).toBeCloseTo(6, 12);
  });

  it("takes the push along the way of a drifting car, not along its nose (REQ-059, REQ-068)", () => {
    // The nose points along z, the car slides along +x: a slip of a quarter turn.
    const sliding = { heading: 0, speed: 20, tyres: { slipAngle: -Math.PI / 2 } };
    expect(keepSpeed(sliding, [-1, 0], 13)).toBeCloseTo(7, 12);
    expect(keepSpeed(sliding, [0, -1], 13)).toBeCloseTo(20, 12);
  });

  it("knows the direction in which a car moves, also backwards and in a drift", () => {
    expect(travelOf({ heading: Math.PI / 2, speed: 3 })).toEqual([1, expect.closeTo(0, 12)]);
    expect(travelOf({ heading: 0, speed: 0 })).toEqual([0, 1]);
    const back = travelOf({ heading: Math.PI / 2, speed: -3 });
    expect(back).toEqual([-1, expect.closeTo(0, 12)]);
    const drift = travelOf({ heading: 0, speed: 3, tyres: { slipAngle: -Math.PI / 2 } });
    expect(drift).toEqual([1, expect.closeTo(0, 12)]);
  });

  it("keeps the first car as the hit one when no contact closes in", () => {
    const standing = { x: 0, z: 0, heading: 0, speed: 0 };
    const left = { ...box(1.5, 0), speed: 0 };
    const right = { ...box(-2.4, 0), speed: 0 };
    const result = resolveCarAgainstBoxes(standing, [left, right], 2, 1);
    expect(result.hit).toBe(0);
    expect(result.impact).toBe(0);
    expect(result.normal[0]).toBeCloseTo(-1, 12);
    // Pushed 0.5 m to -x by the first box, then 0.1 m back by the second.
    expect(result.car.x).toBeCloseTo(-0.4, 5);
    expect(result.car.speed).toBe(0);
  });

  it("pushes a circle out of a box, also from inside", () => {
    const out = circleOutOfBox(1.2, 0, 0.3, box(0, 0));
    expect(out?.x).toBeCloseTo(1.3, 12);
    expect(out?.z).toBeCloseTo(0, 12);
    const inside = circleOutOfBox(0.5, 1.9, 0.3, box(0, 0));
    expect(inside?.x).toBeCloseTo(0.5, 12);
    expect(inside?.z).toBeCloseTo(2.3, 12);
    const rear = circleOutOfBox(0.5, -1.9, 0.3, box(0, 0));
    expect(rear?.x).toBeCloseTo(0.5, 12);
    expect(rear?.z).toBeCloseTo(-2.3, 12);
    const side = circleOutOfBox(-0.8, 0, 0.3, box(0, 0));
    expect(side?.x).toBeCloseTo(-1.3, 12);
    expect(circleOutOfBox(3, 3, 0.3, box(0, 0))).toBeUndefined();
  });

  it("lists the ways out of a box past each side, nearest first (REQ-031)", () => {
    const exits = circleExits(1.2, 0.5, 0.3, box(0, 0));
    const rounded = exits.map(({ x, z }) => [+x.toFixed(9), +z.toFixed(9)]);
    // Right side (0.1 m), front (1.8 m), left side (2.5 m), back (2.8 m).
    expect(rounded).toEqual([
      [1.3, 0.5],
      [1.2, 2.3],
      [-1.3, 0.5],
      [1.2, -2.3],
    ]);
    // A box turned to face +x: its front is at x = 12, so the way out ahead is x = 12.3.
    const [first] = circleExits(11.9, 0, 0.3, box(10, 0, Math.PI / 2));
    expect(first?.x).toBeCloseTo(12.3, 12);
    expect(first?.z).toBeCloseTo(0, 12);
    // A circle that is clear of the box needs no way out; touching counts as clear.
    expect(circleExits(1.3, 0, 0.3, box(0, 0))).toEqual([]);
    expect(circleExits(3, 3, 0.3, box(0, 0))).toEqual([]);
  });

  it("finds the nearest point on a box outline, also from inside", () => {
    expect(nearestOnBox(box(0, 0), 3, 0)).toEqual({ x: 1, z: 0 });
    expect(nearestOnBox(box(0, 0), 5, 9)).toEqual({ x: 1, z: 2 });
    // Inside, nearer to the front than to a side: onto the front.
    expect(nearestOnBox(box(0, 0), 0.2, 1.8)).toEqual({ x: 0.2, z: 2 });
    // Inside, nearer to a side.
    expect(nearestOnBox(box(0, 0), -0.7, 0.5)).toEqual({ x: -1, z: 0.5 });
    // A box turned to face +x: its front is at x = 12.
    const turned = nearestOnBox(box(10, 0, Math.PI / 2), 20, 0);
    expect(turned.x).toBeCloseTo(12, 12);
    expect(turned.z).toBeCloseTo(0, 12);
  });
});
