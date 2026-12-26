// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: walls and furniture hold the player, the stairs carry them, and the camera has air.
import { describe, expect, it, vi } from "vitest";
import type { HouseKind } from "../../../src/inside/facts";
import { createRoomCamera, HIDE } from "../../../src/inside/camera";
import { furnish } from "../../../src/inside/furnish";
import { createPlan, type Plan, type Stairs, STOREY } from "../../../src/inside/plan";
import { createWalk, START } from "../../../src/inside/walk";
import { spawnWalker, stepWalker, type WalkerState } from "../../../src/game/walker";
import { createRng } from "../../../src/npc/rng";
import { KINDS, someHouse } from "./plans";

// Many houses are made here; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 60_000 });

function house(kind: HouseKind, seed: number, more = {}) {
  const plan = createPlan(someHouse(kind, seed, more));
  return { plan, walk: createWalk(plan, furnish(plan).placed, []) };
}
const HOME = { low: -4, high: 5, depth: 10, storeys: 2 };
const go = { forward: 1, strafe: 0, run: false };

/** Walks straight ahead for some seconds. */
function ahead(
  walk: ReturnType<typeof createWalk>,
  from: WalkerState,
  yaw: number,
  seconds: number,
) {
  let walker = from;
  for (let i = 0; i < seconds * 60; i++) walker = stepWalker(walker, go, yaw, walk.world);
  return walker;
}
/** True in a room or a door way of the storey. */
const indoors = ({ rooms, passages }: Plan, level: number, x: number, z: number) =>
  [...rooms, ...passages].some(
    (one) =>
      one.level === level &&
      x > one.x0 - 0.05 &&
      x < one.x1 + 0.05 &&
      z > one.z0 - 0.05 &&
      z < one.z1 + 0.05,
  );

describe("walking in a house (REQ-065)", () => {
  it("never leads through a wall, wherever the player runs", () => {
    for (const kind of KINDS)
      for (const seed of [1, 2, 3]) {
        const { plan, walk } = house(kind, seed);
        const rng = createRng(seed);
        let walker = spawnWalker(START.x, START.z, START.heading, walk.world);
        const seen = new Set<unknown>();
        for (let turn = 0; turn < 40; turn++) {
          const yaw = rng.range(-Math.PI, Math.PI);
          for (let i = 0; i < 45; i++)
            walker = stepWalker(walker, { ...go, run: true }, yaw, walk.world);
          expect(indoors(plan, walk.level(), walker.x, walker.z), `${kind} ${seed}`).toBe(true);
          seen.add(walk.roomAt(walker.x, walker.z));
        }
      }
  });

  it("leads through every inner door, from both sides", () => {
    let doors = 0;
    for (const kind of KINDS)
      for (let seed = 1; seed <= 12; seed++) {
        const { plan, walk } = house(kind, seed);
        for (const { x0, x1, z0, z1, level } of plan.passages) {
          walk.setLevel(level);
          const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
          // A door way is as deep as the wall and wider than that; the way leads along its depth.
          const across = x1 - x0 < z1 - z0;
          for (const way of [1, -1]) {
            const [dx, dz] = across ? [way, 0] : [0, way];
            const from = spawnWalker(x - 0.7 * dx, z - 0.7 * dz, 0, walk.world);
            const to = ahead(walk, from, Math.atan2(dx, dz), 1);
            const at = `${kind} ${seed}, door at ${x.toFixed(2)} ${z.toFixed(2)}, way ${way}`;
            expect((to.x - x) * dx + (to.z - z) * dz, at).toBeGreaterThan(0.5);
            const [here, there] = [from, to].map((one) => walk.roomAt(one.x, one.z));
            expect(here, at).toBeDefined();
            expect(there, at).toBeDefined();
            expect(there, at).not.toBe(here);
            expect(walk.level(), at).toBe(level);
            doors++;
          }
        }
      }
    expect(doors).toBeGreaterThan(300);
  });

  it("goes up the stairs and down again", () => {
    const { plan, walk } = house("home", 4, HOME);
    const { x0, x1, z0, z1 } = plan.stairs as Stairs;
    const x = (x0 + x1) / 2;
    const below = spawnWalker(x, z0 - 0.5, 0, walk.world);
    expect([walk.level(), below.y]).toEqual([0, 0]);
    const half = ahead(walk, below, 0, 1.8);
    expect(half.y).toBeGreaterThan(0.8);
    expect(half.y).toBeLessThan(STOREY);
    const above = ahead(walk, half, 0, 2.6);
    expect(above.z).toBeGreaterThan(z1);
    expect([walk.level(), above.y]).toEqual([1, STOREY]);
    expect(walk.roomAt(above.x, above.z)?.kind).toBe("landing");
    const down = ahead(walk, above, Math.PI, 4.5);
    expect(down.z).toBeLessThan(z0);
    expect([walk.level(), down.y]).toEqual([0, 0]);
  });

  it("does not lead into the stairs from the side, nor over their edge upstairs", () => {
    const { plan, walk } = house("home", 4, HOME);
    const { x0, x1, z0, z1, open } = plan.stairs as Stairs;
    const [edge, into] = open === "high" ? [x1, -1] : [x0, 1];
    for (const level of [0, 1] as const) {
      walk.setLevel(level);
      const from = spawnWalker(edge - into * 0.45, (z0 + z1) / 2, 0, walk.world);
      const end = ahead(walk, from, (into * Math.PI) / 2, 1.5);
      expect((end.x - edge) * into).toBeLessThan(-0.25);
      expect(walk.level()).toBe(level);
    }
    walk.setLevel(1);
    const back = ahead(walk, spawnWalker((x0 + x1) / 2, z0 - 0.5, 0, walk.world), 0, 1);
    expect(back.z).toBeLessThan(z0);
    expect(back.y).toBe(STOREY);
  });

  it("knows the inner side of the front door", () => {
    const { walk } = house("home", 4, HOME);
    expect(walk.atDoor(0, 0.8, Math.PI)).toBe(true);
    expect(walk.atDoor(0, 0.8, 0)).toBe(false);
    expect(walk.atDoor(0, 1.8, Math.PI)).toBe(false);
    walk.setLevel(1);
    expect(walk.atDoor(0, 0.8, Math.PI)).toBe(false);
  });

  it("goes round a person who stands there", () => {
    const { plan } = house("church", 1);
    const walk = createWalk(plan, [], [{ x: 0, z: 3 }]);
    const end = ahead(walk, spawnWalker(0, 1.2, 0, walk.world), 0, 1.2);
    expect(Math.hypot(end.x, end.z - 3)).toBeGreaterThan(0.45);
  });
});

describe("the camera in a house (REQ-065)", () => {
  it("is never in a wall, a high thing or the stairs, in every kind of house", () => {
    for (const kind of KINDS)
      for (const seed of [5, 6, 7]) {
        const { walk } = house(kind, seed);
        const rng = createRng(seed);
        const camera = createRoomCamera(walk.airAt);
        let walker = spawnWalker(START.x, START.z, START.heading, walk.world);
        for (let turn = 0; turn < 60; turn++) {
          const yaw = rng.range(-Math.PI, Math.PI);
          const pitch = rng.range(-0.35, 1.35);
          for (let i = 0; i < 20; i++) walker = stepWalker(walker, go, yaw, walk.world);
          const { x, y, z, distance } = camera.place(
            { yaw, pitch, distance: rng.range(2, 12) },
            walker,
            0.05,
          );
          if (distance > 0) expect(walk.airAt(x, y, z), `${kind} ${seed}`).toBe(true);
        }
      }
  });

  it("is never in the person who stands there", () => {
    const { plan } = house("church", 1);
    const free = createWalk(plan, [], []);
    const { airAt } = createWalk(plan, [], [{ x: 0, z: 3 }]);
    expect([free.airAt(0.2, 1.6, 3), airAt(0.2, 1.6, 3)]).toEqual([true, false]);
    expect([airAt(0.2, 2.2, 3), airAt(0.6, 1.6, 3)]).toEqual([true, true]);
    // A player who stands next to them still has air at the head.
    const near = createRoomCamera(airAt).place(
      { yaw: 0, pitch: 0, distance: 5 },
      { x: 0, y: 0, z: 3.65 },
      1,
    );
    expect(near.z).toBeGreaterThan(3.3);
  });

  const orbit = { yaw: 0, pitch: 0.2, distance: 5 };
  const feet = { x: 0, y: 0, z: 0 };

  it("stands behind the right shoulder where there is room", () => {
    const { x, y, z, distance, hidden } = createRoomCamera(() => true).place(orbit, feet, 0.1);
    expect(x).toBeCloseTo(-0.3, 6);
    expect(y).toBeGreaterThan(1.5);
    expect(z).toBeLessThan(-1.5);
    expect(distance).toBeCloseTo(2.1, 6);
    expect(hidden).toBe(false);
  });

  it("comes in at once and goes back slowly", () => {
    let back = -9;
    const camera = createRoomCamera((_x, _y, z) => z > back);
    expect(camera.place(orbit, feet, 0.1).distance).toBeCloseTo(2.1, 6);
    back = -0.5;
    const near = camera.place(orbit, feet, 0.1);
    expect(near.distance).toBeLessThan(HIDE);
    expect(near.hidden).toBe(true);
    back = -9;
    const next = camera.place(orbit, feet, 0.1).distance;
    expect(next).toBeGreaterThan(near.distance);
    expect(next).toBeLessThan(1.2);
    let last = 0;
    for (let i = 0; i < 60; i++) last = camera.place(orbit, feet, 0.1).distance;
    expect(last).toBeCloseTo(2.1, 2);
  });

  it("comes nearer when a corner hides the head", () => {
    // A post between the head and the point beside it, one metre back.
    const post = (x: number, z: number) => x > -0.24 && x < -0.08 && z < -0.9 && z > -1.3;
    const { distance } = createRoomCamera((x, _y, z) => !post(x, z)).place(orbit, feet, 0.1);
    expect(distance).toBeLessThan(2);
  });
});
