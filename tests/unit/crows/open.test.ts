// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-070: the module that the game loads near the sports ground.
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { CROWS, openCrows, standing, type OpenCrows } from "../../../src/crows/open";
import type { Perch } from "../../../src/crows/perches";
import { readPitches } from "../../../src/crows/pitches";
import type { Neighbours } from "../../../src/crows/scares";
import type { GoalSite } from "../../../src/street/furniture";

const goals: GoalSite[] = [
  [45, 0, Math.PI, 7.32],
  [-45, 0, 0, 7.32],
];
const nobody: Neighbours = {
  player: { state: "foot", x: 0, z: 0, heading: 0, speed: 0, height: 0 },
  ...{ cars: [], plane: undefined, people: [], cats: [] },
};
const warmUp = vi.fn();
const options = (over: Partial<OpenCrows> = {}): OpenCrows => ({
  street: { goals, floodlights: [[0, 40, 0]] },
  trees: [],
  pitches: readPitches(goals),
  groundAt: () => 100,
  solids: { touch: () => 0, contact: { depth: 0, nx: 0, ny: 0, nz: 0 }, warmUp },
  breaks: () => [],
  leans: () => false,
  compile: () => Promise.resolve(),
  scene: new Group(),
  ...over,
});

describe("the crows of the sports ground (REQ-070)", () => {
  it("are 20 to 30, and stand in the scene once their shaders are ready", async () => {
    expect(CROWS).toBeGreaterThanOrEqual(20);
    expect(CROWS).toBeLessThanOrEqual(30);
    const scene = new Group();
    let ready: () => void = () => undefined;
    const compile = vi.fn(() => new Promise<void>((done) => (ready = done)));
    const opening = openCrows(options({ scene, compile }));
    await Promise.resolve();
    expect(compile).toHaveBeenCalledTimes(1);
    expect(scene.children).toEqual([]);
    ready();
    const crows = await opening;
    expect(scene.children).toEqual([crows.group]);
    expect(crows.flock.crows).toHaveLength(CROWS);
  });

  it("eat what is thrown, call, and flee from a car", async () => {
    const crows = await openCrows(options());
    crows.feed({ x: 0, y: 101, z: 0, heading: 0 });
    expect(crows.flock.stats.fed).toBe(1);
    for (let i = 0; i < 60 * 40 && crows.flock.stats.eaten === 0; i++) crows.step(1 / 60, nobody);
    expect(crows.flock.stats.eaten).toBeGreaterThan(0);
    expect(crows.takeCalls().length).toBeGreaterThan(0);
    const { frights } = crows.flock.stats;
    const cars = [-30, -10, 10, 30].map((x) => ({ x, z: 0, speed: 9 }));
    crows.step(1 / 60, { ...nobody, cars });
    expect(crows.flock.stats.frights).toBeGreaterThan(frights);
  }, 60_000);

  it("have the houses and trees around sorted in the first frames, one part per frame", async () => {
    warmUp.mockClear();
    const crows = await openCrows(options());
    for (let i = 0; i < 500; i++) crows.show(0);
    expect(warmUp).toHaveBeenCalledTimes(400);
    expect(warmUp).toHaveBeenCalledWith(0, 0);
  }, 60_000);

  it("REQ-076: leave a tree that begins to lean, and none lands on it again", async () => {
    const trees = Array.from({ length: 12 }, (_, i) => ({
      ...{ x: -30 + 5 * i, z: 30, height: 12, kind: 0 as const },
    }));
    let bent = false;
    const crows = await openCrows(options({ trees, leans: () => bent }));
    const high = () => crows.flock.crows.filter(({ mode, y }) => mode === "sit" && y > 110);
    expect(high().length).toBeGreaterThan(0);
    bent = true;
    for (let i = 0; i < 60 * 90; i++) {
      crows.step(1 / 60, nobody);
      expect(high().filter(({ goal }) => goal.y < 112)).toEqual([]);
    }
  }, 60_000);

  it("know which goal, mast or tree has fallen", () => {
    const breaks: { fallen: { name?: string; tree?: number } | undefined }[] = [];
    const leaning = new Set<number>();
    const stands = standing(
      () => breaks as unknown as ReturnType<OpenCrows["breaks"]>,
      (tree) => leaning.has(tree),
    );
    const on = (what: string | number) => stands({ on: what } as Perch);
    expect([on("goal:1"), on(5)]).toEqual([true, true]);
    breaks.push({ fallen: { name: "goal:1" } }, { fallen: undefined });
    expect([on("goal:1"), on("goal:0"), on(5)]).toEqual([false, true, true]);
    breaks.push({ fallen: { tree: 5 } });
    expect([on("goal:1"), on(5), on(6)]).toEqual([false, false, true]);
    // REQ-076: the top of a tree that leans is not where it was.
    leaning.add(6);
    expect([on(6), on(7), on("goal:0")]).toEqual([false, true, true]);
  });
});
