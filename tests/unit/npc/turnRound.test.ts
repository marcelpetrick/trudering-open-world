// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: a car that turns round in a street comes to its place on the other lane without a jump.
import { describe, expect, it } from "vitest";
import { turnLength, turnPose } from "../../../src/npc/turnRound";

const turned = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

describe("turning round (REQ-028)", () => {
  it.each([
    ["on a narrow street", 3, 0, 0],
    ["after it has driven back", 3, 4, 0],
    ["where the other lane is as far away as the arc is wide", 9, 0, 0],
    ["onto a lane that is not quite parallel, on a street to the north-east", 3.5, 4, 0.8],
  ])("starts and ends where it should, %s", (_, width, back, street) => {
    const left = { x: Math.cos(street), z: -Math.sin(street) };
    const from = { x: 10, z: 20, heading: street };
    const to = {
      ...{ x: 10 + left.x * width, z: 20 + left.z * width },
      heading: street + Math.PI + (street && 0.1),
    };
    const turn = { back, from, to, radius: 4.5 };
    const end = turnLength(turn);
    expect(end).toBeCloseTo(back + Math.PI * 4.5, 9);

    const start = turnPose(turn, 0);
    expect(start.x).toBeCloseTo(from.x + back * Math.sin(street), 9);
    expect(start.z).toBeCloseTo(from.z + back * Math.cos(street), 9);
    expect(start.heading).toBe(street);
    // Whoever comes too far stays there.
    for (const done of [end, end + 1]) {
      const last = turnPose(turn, done);
      expect([last.x, last.z]).toEqual([expect.closeTo(to.x, 9), expect.closeTo(to.z, 9)]);
      expect(turned(last.heading - to.heading)).toBeCloseTo(0, 9);
    }
    // It never jumps, and never leaves the street farther than its arc is wide.
    let before = start;
    for (let done = 0.1; done < end; done += 0.1) {
      const now = turnPose(turn, done);
      expect(Math.hypot(now.x - before.x, now.z - before.z)).toBeLessThan(0.2);
      expect(Math.abs(turned(now.heading - before.heading))).toBeLessThan(0.05);
      expect(Math.hypot(now.x - from.x, now.z - from.z)).toBeLessThan(9.1);
      before = now;
    }
  });

  it("drives backwards in the middle of the turn where the street is narrow", () => {
    const from = { x: 0, z: 0, heading: 0 };
    const turn = { back: 0, from, to: { x: 3, z: 0, heading: Math.PI }, radius: 4.5 };
    const speeds = Array.from({ length: 140 }, (_, i) => {
      const [now, next] = [turnPose(turn, i * 0.1), turnPose(turn, i * 0.1 + 0.01)];
      const { heading } = now;
      return (next.x - now.x) * Math.sin(heading) + (next.z - now.z) * Math.cos(heading) > 0;
    });
    // Forwards, back, and forwards again.
    expect(speeds.filter((ahead, i) => i === 0 || ahead !== speeds[i - 1])).toEqual([
      true,
      false,
      true,
    ]);
  });
});
