// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { readPitches } from "../../../src/crows/pitches";
import { aroundCrows, type Neighbours } from "../../../src/crows/scares";
import { RUN_SPEED, WALK_SPEED } from "../../../src/game/walker";

const PITCHES = readPitches([
  [45, 0, Math.PI, 7.32],
  [-45, 0, 0, 7.32],
]);
const player = { state: "foot", x: 3, z: 4, heading: 0, speed: 0, height: 0 } as const;
const NOBODY: Neighbours = { players: [player], cars: [], planes: [], people: [], cats: [] };
const around = (part: Partial<Neighbours>, trust = 0) =>
  aroundCrows({ ...NOBODY, ...part }, trust, PITCHES, () => 100);

describe("what frightens the crows (REQ-070)", () => {
  it("is not a player who stands or walks; they only see them", () => {
    expect(around({})).toEqual({ player, scares: [] });
    expect(around({ players: [{ ...player, speed: WALK_SPEED }] }).scares).toEqual([]);
  });

  it("is a player who runs, less so when they trust the player", () => {
    const runner = { ...player, speed: RUN_SPEED };
    expect(around({ players: [runner] }).scares).toEqual([{ x: 3, y: 100, z: 4, radius: 5 }]);
    expect(around({ players: [runner] }, 1).scares).toEqual([{ x: 3, y: 100, z: 4, radius: 3 }]);
  });

  it("is a car that moves, forwards or backwards, and not one that stands", () => {
    const cars = [5, -5, 0.5].map((speed, x) => ({ x, z: 0, speed }));
    expect(around({ cars }).scares).toEqual([
      { x: 0, y: 100, z: 0, radius: 14 },
      { x: 1, y: 100, z: 0, radius: 14 },
    ]);
  });

  it("does not count the walker who waits while the player drives or flies", () => {
    for (const state of ["car", "plane", "inside", "chute"] as const) {
      const away = around({ players: [{ ...player, state, speed: 9 }] });
      expect(away, state).toEqual({ player: undefined, scares: [] });
    }
  });

  it("is the airplane at its own height", () => {
    expect(around({ planes: [{ x: 1, y: 130, z: 2 }] }).scares).toEqual([
      { x: 1, y: 130, z: 2, radius: 25 },
    ]);
  });

  it("is a person who jumps aside, and a cat that comes close", () => {
    const people = [true, false].map((busy, x) => ({ x, z: 1, busy }));
    const cats = [undefined, { x: 8, z: 8 }];
    expect(around({ people, cats }).scares).toEqual([
      { x: 0, y: 100, z: 1, radius: 5 },
      { x: 8, y: 100, z: 8, radius: 1.5 },
    ]);
    expect(around({ cats }, 1).scares).toEqual([{ x: 8, y: 100, z: 8, radius: 0.8 }]);
  });

  it("is each of two runners, and they look at the walker who is nearer to them (REQ-104)", () => {
    const near = { ...player, x: 60, speed: RUN_SPEED };
    const far = { ...player, x: 90, speed: RUN_SPEED };
    const rider = { ...player, state: "car" } as const;
    for (const players of [
      [far, near, rider],
      [rider, near, far],
    ]) {
      const { player: seen, scares } = around({ players });
      expect(seen).toBe(near);
      expect(scares.map(({ x }) => x).sort()).toEqual([60, 90]);
    }
  });

  it("is nothing far away from the pitches", () => {
    expect(around({ cars: [{ x: 400, z: 0, speed: 20 }] }).scares).toEqual([]);
  });
});
