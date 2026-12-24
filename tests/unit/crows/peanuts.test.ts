// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  freshPeanuts,
  MOST_PEANUTS,
  PEANUT_AGE,
  stepPeanut,
  throwPeanuts,
  type Peanut,
} from "../../../src/crows/peanuts";
import { createRng } from "../../../src/npc/rng";

const HAND = { x: 5, y: 1.1, z: -3, heading: Math.PI / 2 };
const flat = () => 0;

describe("the peanuts (REQ-070)", () => {
  it("are 8 to 12 in a throw, each number happens, and a seed always gives the same ones", () => {
    const counts = new Set<number>();
    for (let seed = 0; seed < 60; seed++) {
      counts.add(throwPeanuts(HAND, createRng(seed), 0).length);
    }
    expect([...counts].sort((a, b) => a - b)).toEqual([8, 9, 10, 11, 12]);
    expect(throwPeanuts(HAND, createRng(4), 7)).toEqual(throwPeanuts(HAND, createRng(4), 7));
    expect(
      throwPeanuts(HAND, createRng(4), 7)
        .map(({ id }) => id)
        .slice(0, 3),
    ).toEqual([7, 8, 9]);
  });

  it("fly in an arc, bounce at least once and lie 2 to 8 m in front of the figure", () => {
    for (const nut of throwPeanuts(HAND, createRng(1), 0)) {
      let top = nut.y;
      let bounces = 0;
      let steps = 0;
      while (!nut.lies) {
        const falling = nut.vy < 0;
        stepPeanut(nut, 1 / 60, flat);
        if (falling && nut.vy > 0) bounces++;
        top = Math.max(top, nut.y);
        expect(nut.y).toBeGreaterThan(0);
        expect(++steps).toBeLessThan(180);
      }
      expect(top).toBeGreaterThan(1.25);
      expect(bounces).toBeGreaterThan(0);
      // The figure looks to +x.
      expect(nut.x - HAND.x).toBeGreaterThan(2);
      expect(nut.x - HAND.x).toBeLessThan(8);
      expect(Math.abs(nut.z - HAND.z)).toBeLessThan(3.5);
      const { x, z } = nut;
      stepPeanut(nut, 1 / 60, flat);
      expect([nut.x, nut.y, nut.z, nut.tumble]).toEqual([x, 0.012, z, 0]);
    }
  });

  it("stay in the bill of the crow that holds them", () => {
    const [nut] = throwPeanuts(HAND, createRng(1), 0) as [Peanut];
    nut.holder = 3;
    const { x, y, z } = nut;
    stepPeanut(nut, 1, flat);
    expect([nut.x, nut.y, nut.z, nut.age]).toEqual([x, y, z, 1]);
  });

  it("go when they are old or too many, but never out of a bill", () => {
    const [nut] = throwPeanuts(HAND, createRng(1), 0) as [Peanut];
    const aged = (id: number, age: number, holder?: number): Peanut => {
      return { ...nut, id, age, ...(holder !== undefined && { holder }) };
    };
    const kept = freshPeanuts([
      aged(1, PEANUT_AGE),
      aged(2, PEANUT_AGE - 0.01),
      aged(3, PEANUT_AGE, 5),
    ]);
    expect(kept.map(({ id }) => id)).toEqual([2, 3]);
    const many = Array.from({ length: MOST_PEANUTS + 4 }, (_, id) => aged(id, 0));
    expect(freshPeanuts(many).map(({ id }) => id)).toEqual(many.slice(4).map(({ id }) => id));
    expect(freshPeanuts(many)).toHaveLength(36);
    // The crow that eats the oldest one keeps it; the oldest free ones go instead.
    const held = many.map((one) => (one.id === 0 ? { ...one, holder: 5 } : one));
    const left = freshPeanuts(held).map(({ id }) => id);
    expect(left).toEqual([0, ...many.slice(5).map(({ id }) => id)]);
  });
});
