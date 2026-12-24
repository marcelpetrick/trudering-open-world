// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  createFlock,
  FOLLOW_FROM,
  FOLLOW_TIME,
  FULL_TRUST,
  type Around,
  type Call,
  type Flock,
  type FlockWorld,
  type Scare,
} from "../../../src/crows/flock";
import type { Crow } from "../../../src/crows/crow";
import type { Perch } from "../../../src/crows/perches";
import { onSportsGround, readPitches } from "../../../src/crows/pitches";

const DT = 1 / 60;
/** Minutes of crow life take some seconds on a busy machine (ms). */
const LONG = 60_000;
const PITCHES = readPitches([
  [45, 0, Math.PI, 7.32],
  [-45, 0, 0, 7.32],
  [45, 70, Math.PI, 7.32],
  [-45, 70, 0, 7.32],
]);
const PERCHES: Perch[] = [
  ...[-2, 0, 2].map((z) => ({ x: 45, y: 2.56, z, heading: 0, on: "goal:0" })),
  ...[-2, 0, 2].map((z) => ({ x: -45, y: 2.56, z, heading: 0, on: "goal:1" })),
  ...[-30, 0, 30].map((x) => ({ x, y: 12, z: -45, heading: 0, on: 7 })),
  { x: 0, y: 16, z: 35, heading: 0, on: "floodlight:0" },
];
const world = (part: Partial<FlockWorld> = {}): FlockWorld => ({
  ...{ pitches: PITCHES, perches: PERCHES, groundAt: () => 0 },
  ...{ touch: () => undefined, stands: () => true },
  ...part,
});
const ALONE: Around = { player: undefined, scares: [] };
const standing = { x: 0, z: 0, heading: 0, speed: 0 };
const WITH_PLAYER: Around = { player: standing, scares: [] };
const HAND = { x: 0, y: 1.1, z: 0.5, heading: 0 };

function run(flock: Flock, seconds: number, around: Around = ALONE, each?: () => void) {
  for (let step = 0; step < Math.round(seconds / DT); step++) {
    flock.step(DT, around);
    each?.();
  }
}
/** Seconds until something is true. */
function until(flock: Flock, done: () => boolean, around: Around, most = 120): number {
  for (let step = 0; step < most / DT; step++) {
    if (done()) return step * DT;
    flock.step(DT, around);
  }
  return Infinity;
}
const modes = ({ crows }: Flock) => new Set(crows.map(({ mode }) => mode));

describe("the crows of the sports ground (REQ-070)", () => {
  it("sit on the bars and trees and stand in the grass at the start", () => {
    const flock = createFlock(world(), 1, 26);
    expect(flock.crows).toHaveLength(26);
    expect(modes(flock)).toEqual(new Set(["sit", "ground"]));
    const perches = flock.crows.flatMap(({ goal }) => goal.perch ?? []);
    expect(perches.length).toBeGreaterThan(4);
    expect(new Set(perches).size).toBe(perches.length);
  });

  it("do the same for the same seed, and something else for another one", () => {
    const [a, b, c] = [1, 1, 2].map((seed) => createFlock(world(), seed, 24)) as [
      Flock,
      Flock,
      Flock,
    ];
    for (const flock of [a, b, c]) {
      flock.feed(HAND);
      run(flock, 20, WITH_PLAYER);
    }
    expect(a.crows).toEqual(b.crows);
    expect(a.crows).not.toEqual(c.crows);
  });

  it(
    "walk, hop, preen, peck and look round, take off, circle and land again",
    () => {
      const flock = createFlock(world(), 3, 26);
      const acts = new Set<string>();
      let [most, landings, circled, strays] = [0, 0, false, false];
      let before = flock.crows.map(({ mode }) => mode);
      run(flock, 180, ALONE, () => {
        const now = flock.crows.map(({ mode }) => mode);
        landings += now.filter((mode, i) => mode !== "air" && before[i] === "air").length;
        most = Math.max(most, now.filter((mode) => mode === "air").length);
        before = now;
        for (const crow of flock.crows) {
          if (crow.mode !== "air") acts.add(crow.act);
          else if (crow.y > 12 && crow.circles > 0) circled = true;
          const sound = Number.isFinite(crow.x + crow.y + crow.z + crow.heading);
          strays ||= !sound || !onSportsGround(PITCHES, crow.x, crow.z, 60);
        }
      });
      expect(acts).toEqual(new Set(["stand", "look", "preen", "peck", "walk", "hop"]));
      expect(strays).toBe(false);
      expect(landings).toBeGreaterThan(20);
      expect(circled).toBe(true);
      // A loose flock goes up together, but never all of them.
      expect(most).toBeGreaterThan(2);
      expect(most).toBeLessThan(26);
      expect(flock.takeCalls().some(({ kind }) => kind === "call")).toBe(true);
      expect(flock.takeCalls()).toEqual([]);
    },
    LONG,
  );

  it(
    "come down one after another, hop to the peanuts and eat them all",
    () => {
      const flock = createFlock(world(), 1, 26);
      run(flock, 5, WITH_PLAYER);
      flock.takeCalls();
      flock.feed(HAND);
      const thrown = flock.peanuts.length;
      expect(thrown).toBeGreaterThanOrEqual(8);
      const starts: number[] = [];
      const hungry = new Set<number>();
      let [time, nearest] = [0, Infinity];
      const calls: Call[] = [];
      const seconds = until(
        flock,
        () => {
          time += DT;
          for (const crow of flock.crows) {
            if (crow.hungry && !hungry.has(crow.id)) {
              hungry.add(crow.id);
              starts.push(time);
            }
            if (crow.mode === "ground") nearest = Math.min(nearest, Math.hypot(crow.x, crow.z));
          }
          calls.push(...flock.takeCalls());
          return flock.peanuts.length === 0;
        },
        WITH_PLAYER,
      );
      expect(seconds).toBeLessThan(90);
      expect(flock.stats).toMatchObject({ fed: 1, eaten: thrown });
      expect(hungry.size).toBe(12);
      expect((starts.at(-1) ?? 0) - (starts[0] ?? 0)).toBeGreaterThan(3);
      // Nobody walks over the player's feet.
      expect(nearest).toBeGreaterThan(0.8);
      expect(calls.some(({ kind }) => kind === "happy")).toBe(true);
      run(flock, 1, WITH_PLAYER);
      expect(flock.crows.some((crow) => crow.hungry)).toBe(false);
    },
    LONG,
  );

  it(
    "steal from each other and carry some away",
    () => {
      const sum = { stolen: 0, carried: 0 };
      for (let seed = 0; seed < 8; seed++) {
        const flock = createFlock(world(), seed, 26);
        flock.feed(HAND);
        run(flock, 60, WITH_PLAYER);
        sum.stolen += flock.stats.stolen;
        sum.carried += flock.stats.carried;
      }
      expect(sum.stolen).toBeGreaterThan(2);
      expect(sum.carried).toBeGreaterThan(8);
    },
    LONG,
  );

  it(
    "come sooner and closer the more often they are fed",
    () => {
      /** Seconds until the first one sees the peanuts, and how near to the player they eat. */
      const meet = (feedings: number) => {
        const flock = createFlock(world(), 5, 26);
        for (let i = 0; i < feedings; i++) flock.feed(HAND);
        const first = Math.min(...flock.crows.map(({ notice }) => notice ?? Infinity));
        let nearest = Infinity;
        run(flock, 14, WITH_PLAYER, () => {
          for (const { mode, act, x, z } of flock.crows) {
            if (mode === "ground" && act === "peck") nearest = Math.min(nearest, Math.hypot(x, z));
          }
        });
        return { trust: flock.trust, first, nearest };
      };
      const [shy, tame] = [meet(1), meet(FULL_TRUST)];
      expect(shy.trust).toBeCloseTo(1 / FULL_TRUST);
      expect(tame.trust).toBe(1);
      expect(tame.first).toBeLessThan(shy.first / 2);
      expect(tame.nearest).toBeLessThan(shy.nearest);
      expect(shy.nearest).toBeGreaterThan(2);
    },
    LONG,
  );

  it(
    "follow the player after some feedings, and only for a while",
    () => {
      const flock = createFlock(world(), 2, 26);
      const [one, two] = FOLLOW_FROM;
      const counts: number[] = [];
      for (let i = 1; i <= two; i++) {
        flock.feed(HAND);
        run(flock, 50, WITH_PLAYER);
        counts.push(flock.followers);
      }
      expect(counts.slice(0, one - 1)).toEqual([0, 0, 0]);
      expect(counts.at(one - 1)).toBe(1);
      expect(counts.at(-1)).toBe(2);
      // They go along to another place, one on each side in front.
      const there = { player: { x: 25, z: 20, heading: 1, speed: 0 }, scares: [] };
      flock.feed({ ...HAND, x: 25, z: 20 });
      run(flock, 45, there);
      const near = flock.crows.filter(({ side }) => side !== undefined);
      expect(near.map(({ side }) => side).sort()).toEqual([-1, 1]);
      for (const { x, z } of near) expect(Math.hypot(x - 25, z - 20)).toBeLessThan(8);
      run(flock, FOLLOW_TIME, there);
      expect(flock.followers).toBe(0);
      // Without a player on foot nobody follows.
      flock.feed(HAND);
      run(flock, 40, WITH_PLAYER);
      expect(flock.followers).toBeGreaterThan(0);
      run(flock, DT, ALONE);
      expect(flock.followers).toBe(0);
    },
    LONG,
  );
});

describe("what frightens the crows (REQ-070)", () => {
  const at = (x: number, z: number, radius: number): Scare => ({ x, y: 0.5, z, radius });

  it("sends the near ones up with a call, and they come back", () => {
    const flock = createFlock(world(), 1, 26);
    const target = flock.crows.find(({ mode }) => mode === "ground");
    if (!target) throw new Error("nobody on the ground");
    const { x, z } = target;
    flock.step(DT, { player: undefined, scares: [at(x + 3, z, 2.9)] });
    expect(target.mode).toBe("ground");
    flock.step(DT, { player: undefined, scares: [at(x + 3, z, 3.2)] });
    expect(target.mode).toBe("air");
    expect(target.shy).toBeGreaterThan(4);
    expect(flock.takeCalls().some(({ kind }) => kind === "alarm")).toBe(true);
    expect(Math.hypot(target.goal.x - x - 3, target.goal.z - z)).toBeGreaterThan(20);
    expect(until(flock, () => target.mode !== "air", ALONE)).toBeLessThan(40);
  });

  it(
    "goes on to the neighbours, a little later",
    () => {
      const flock = createFlock(world(), 1, 26);
      flock.feed(HAND);
      until(
        flock,
        () =>
          flock.crows.filter((c) => c.mode === "ground" && Math.hypot(c.x, c.z - 5) < 4).length > 3,
        WITH_PLAYER,
      );
      const group = flock.crows.filter(
        (c) => c.mode === "ground" && Math.hypot(c.x, c.z - 5) < 3.5,
      );
      expect(group.length).toBeGreaterThan(1);
      const first = group[0];
      if (!first) throw new Error("nobody came");
      flock.step(DT, { player: standing, scares: [at(first.x, first.z, 0.6)] });
      expect(group.every(({ mode }) => mode === "air")).toBe(false);
      run(flock, 0.7, WITH_PLAYER);
      expect(group.every(({ mode, shy }) => mode === "air" && shy > 0)).toBe(true);
      // The peanuts still lie there, so they come again.
      expect(until(flock, () => flock.peanuts.length === 0, WITH_PLAYER)).toBeLessThan(120);
    },
    LONG,
  );

  it("turns a crow away that is about to land there, but not one that circles above", () => {
    const flock = createFlock(world(), 1, 1);
    const [crow] = flock.crows;
    if (!crow) throw new Error("no crow");
    const everywhere = { player: undefined, scares: [{ x: 0, y: 0, z: 0, radius: 500 }] };
    flock.step(DT, everywhere);
    expect(crow.mode).toBe("air");
    const { frights } = flock.stats;
    const { circles, goal } = crow;
    flock.step(DT, everywhere);
    expect(crow.goal).toBe(goal);
    expect(crow.circles).toBeLessThan(circles);
    until(flock, () => crow.circles <= 0, ALONE);
    flock.step(DT, everywhere);
    expect(crow.goal).not.toBe(goal);
    expect(crow.circles).toBeGreaterThan(2);
    expect(flock.stats.frights).toBe(frights);
  });

  it("makes a crow hop aside when the player walks up to it", () => {
    const flock = createFlock(world({ perches: [] }), 4, 1);
    const [crow] = flock.crows;
    if (!crow) throw new Error("no crow");
    const { x, z } = crow;
    const walker = (speed: number): Around => {
      return { player: { x: x + 1, z, heading: -Math.PI / 2, speed }, scares: [] };
    };
    (crow as Crow).rest = 99;
    flock.step(DT, walker(0.2));
    const calm = crow.act;
    flock.step(DT, walker(1.4));
    expect(calm).not.toBe("hop");
    expect(crow.act).toBe("hop");
    run(flock, 1, walker(1.4));
    expect(crow.x).toBeLessThan(x - 0.5);
  });

  it("changes the goal of a crow in the air when the tree falls that it flies to", () => {
    let fallen = false;
    const flock = createFlock(world({ stands: ({ on }) => !(fallen && on === 7) }), 1, 26);
    const comes = () =>
      flock.crows.find(({ mode, goal }) => mode === "air" && PERCHES[goal.perch ?? -1]?.on === 7);
    expect(
      until(flock, () => comes() !== undefined, ALONE, 600),
      "a crow flies to a tree",
    ).toBeLessThan(600);
    const crow = comes();
    fallen = true;
    flock.step(DT, ALONE);
    expect(crow?.mode).toBe("air");
    expect(PERCHES[crow?.goal.perch ?? -1]?.on).not.toBe(7);
  });

  it("lets them eat when the player has gone, and clears old peanuts away", () => {
    const flock = createFlock(world(), 5, 26);
    flock.feed(HAND);
    expect(until(flock, () => flock.peanuts.length === 0, ALONE)).toBeLessThan(120);
    expect(flock.stats.eaten).toBeGreaterThanOrEqual(8);

    const lone = createFlock(world(), 5, 1);
    lone.feed(HAND);
    const afraid = { player: undefined, scares: [{ x: 0, y: 0, z: 0, radius: 500 }] };
    run(lone, 119, afraid);
    expect(lone.peanuts.length).toBeGreaterThanOrEqual(8);
    run(lone, 3, afraid);
    expect(lone.peanuts).toEqual([]);
    expect(lone.stats.eaten).toBe(0);
  });

  it("follows only a player who is near, and a follower does not hop aside", () => {
    const flock = createFlock(world(), 5, 26);
    for (let i = 0; i < FOLLOW_FROM[0]; i++) flock.feed(HAND);
    until(flock, () => flock.peanuts.length === 0, ALONE);
    // The time to follow counts from the last feeding.
    flock.feed(HAND);
    until(flock, () => flock.peanuts.length === 0, ALONE, 50);
    flock.step(DT, { player: { ...standing, x: 500 }, scares: [] });
    expect(flock.followers).toBe(0);
    flock.step(DT, WITH_PLAYER);
    const [follower] = flock.crows.filter(({ side }) => side !== undefined);
    if (!follower) throw new Error("no follower");
    const { x, z } = follower;
    flock.step(DT, { player: { x: x + 0.4, z, heading: 0, speed: 1.4 }, scares: [] });
    expect(follower.way).toBeUndefined();
  });

  it(
    "is a goal or a tree that falls: nobody sits on it or flies to it",
    () => {
      let fallen = false;
      const flock = createFlock(world({ stands: ({ on }) => !(fallen && on === 7) }), 1, 26);
      const onTrees = flock.crows.filter(({ goal }) => (goal.perch ?? 0) >= 6 && goal.perch !== 9);
      expect(onTrees.length).toBeGreaterThan(0);
      let onFallen = false;
      fallen = true;
      flock.step(DT, ALONE);
      expect(onTrees.every(({ mode }) => mode === "air")).toBe(true);
      run(flock, 90, ALONE, () => {
        onFallen ||= flock.crows.some(({ goal }) => PERCHES[goal.perch ?? -1]?.on === 7);
      });
      expect(onFallen).toBe(false);
    },
    LONG,
  );
});

describe("a crow that cannot get down (REQ-070)", () => {
  it("goes straight to its place in the end", () => {
    // Something pushes it up everywhere.
    const touch = () => ({ depth: 3, nx: 0, ny: 1, nz: 0 });
    const flock = createFlock(world({ touch }), 1, 1);
    const [crow] = flock.crows;
    if (!crow) throw new Error("no crow");
    flock.step(DT, { player: undefined, scares: [{ ...crow, radius: 1 }] });
    const seconds = until(flock, () => crow.mode !== "air", ALONE, 300);
    expect(seconds).toBeGreaterThan(40);
    expect(seconds).toBeLessThan(200);
  });
});
