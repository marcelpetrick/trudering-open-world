// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: what a hit breaks on a traffic car, by place and speed (A-68).
import { describe, expect, it } from "vitest";
import { drives, hurt, newDamage, type PartHit } from "../../../src/npc/crashDamage";

const SIZE = { halfLength: 2.25, halfWidth: 0.9 };
function after(...hits: PartHit[]) {
  const damage = newDamage();
  for (const hit of hits) hurt(damage, hit, SIZE);
  return damage;
}
const front = (kmh: number, x = 0) => ({ x, z: 2.25, kmh });

describe("REQ-068 damage by the place of the hit", () => {
  it("breaks the lamp at a corner from 12 km/h, and both lamps in the middle from 25 km/h", () => {
    expect(after(front(11.9, 0.7)).lamps).toEqual([false, false, false, false]);
    expect(after(front(12, 0.7)).lamps).toEqual([true, false, false, false]);
    expect(after(front(12, -0.7)).lamps).toEqual([false, true, false, false]);
    expect(after({ x: -0.7, z: -2.2, kmh: 12 }).lamps).toEqual([false, false, false, true]);
    expect(after(front(24.9)).lamps).toEqual([false, false, false, false]);
    expect(after(front(25)).lamps).toEqual([true, true, false, false]);
    expect(after({ x: 0, z: -2.2, kmh: 25 }).lamps).toEqual([false, false, true, true]);
    // The middle of the side is no end.
    expect(after({ x: 0.9, z: 1.5, kmh: 60 }).lamps).toEqual([false, false, false, false]);
  });

  it("leaves a bumper hanging on the far side from 15 km/h; it falls at 45 or with a second hit", () => {
    expect(after(front(14.9)).bumpers).toEqual(["on", "on"]);
    const left = after(front(15, 0.7));
    expect([left.bumpers, left.hinges]).toEqual([
      ["hanging", "on"],
      [-1, 1],
    ]);
    const right = after({ x: -0.7, z: -2.2, kmh: 44.9 });
    expect([right.bumpers, right.hinges]).toEqual([
      ["on", "hanging"],
      [1, 1],
    ]);
    expect(after(front(45)).bumpers).toEqual(["lost", "on"]);
    expect(after(front(15), front(15)).bumpers).toEqual(["lost", "on"]);
    expect(after(front(15), front(14)).bumpers).toEqual(["hanging", "on"]);
    expect(after(front(45), front(20)).bumpers).toEqual(["lost", "on"]);
  });

  it("takes the hub cap at the nearest wheel from 25 km/h into the side", () => {
    expect(after({ x: 0.9, z: 1, kmh: 24.9 }).caps).toEqual([false, false, false, false]);
    expect(after({ x: 0.9, z: 1, kmh: 25 }).caps).toEqual([true, false, false, false]);
    expect(after({ x: -0.9, z: -1, kmh: 25 }).caps).toEqual([false, false, false, true]);
    expect(after({ x: 0.5, z: 1, kmh: 25 }).caps).toEqual([false, false, false, false]);
  });

  it("steams after a hard hit on the front only, up to 1", () => {
    expect(after(front(30)).steam).toBe(0);
    expect(after(front(55)).steam).toBeCloseTo(0.5, 12);
    expect(after(front(200)).steam).toBe(1);
    expect(after({ x: 0, z: -2.2, kmh: 90 }).steam).toBe(0);
  });

  it("drives on up to 80 km/h of hits in sum and with less than 0.6 of steam", () => {
    const rear = (kmh: number) => ({ x: 0, z: -2.2, kmh });
    expect(drives(after())).toBe(true);
    expect(drives(after(rear(50), rear(30)))).toBe(true);
    expect(drives(after(rear(50), rear(31)))).toBe(false);
    expect(drives(after(front(59)))).toBe(true);
    expect(drives(after(front(60)))).toBe(false);
  });
});
