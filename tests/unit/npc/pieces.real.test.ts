// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026, REQ-059 on the shipped map: people look only at the pieces of felled trees around them,
// however many trees lie near the player. The test counts the looks and not the time.
import { beforeAll, describe, expect, it } from "vitest";
import { tank } from "../../../src/car/spec";
import { createNpcSimulation, type Lying } from "../../../src/npc/simulation";
import { createBreakables } from "../../../src/street/breakables";
import { loadRealWorld } from "../police/realWorld";
import { alone } from "./alone";

const DT = 1 / 60;
let world: ReturnType<typeof loadRealWorld>;
let spawn: { x: number; z: number };
beforeAll(() => {
  world = loadRealWorld();
  const [x = NaN, z = NaN] = world.carSpawn;
  spawn = { x, z };
}, 60_000);

/** Fells the trees nearest to the start and returns what lies there. */
function fell(count: number): readonly Lying[] {
  const { grid, street, trees } = world;
  const field = createBreakables({ grid, street, trees, groundAt: () => 0 });
  const away = (tree: { x: number; z: number }) => Math.hypot(tree.x - spawn.x, tree.z - spawn.z);
  const circles = [...new Set([...field.grid.cells.values()].flat())];
  const at = new Map(
    circles.flatMap((item) =>
      item.kind === undefined && "radius" in item ? [[`${item.x},${item.z}`, item] as const] : [],
    ),
  );
  let felled = 0;
  for (const { x, z } of [...trees].sort((a, b) => away(a) - away(b))) {
    const item = at.get(`${x},${z}`);
    if (!item || felled === count) continue;
    const contact = { kind: "tree", point: [x, z], normal: [0, -1], impactSpeed: 40 } as const;
    const { mass, width } = tank;
    if (field.strike(item, contact, { x, z: z - 2, heading: 0, speed: 40, mass, width })) felled++;
  }
  expect(felled).toBe(count);
  for (let step = 0; step < 400; step++) field.step(DT);
  return field.lying();
}

/** How often one step looks at the place of a piece, and the people in it. */
function looks(pieces: readonly Lying[], target: number) {
  let count = 0;
  const counted = pieces.map((piece): Lying => ({
    ...piece,
    get x() {
      count++;
      return piece.x;
    },
  }));
  const npc = createNpcSimulation(world.graph, {
    seed: 3,
    carRing: { min: 60, max: 180, despawn: 200, target: 0 },
    pedestrianRing: { min: 60, max: 180, despawn: 200, target },
  });
  npc.step(DT, alone({ ...spawn, lying: counted }));
  count = 0;
  const steps = 10;
  // The game makes a new list in every frame.
  for (let step = 0; step < steps; step++) npc.step(DT, alone({ ...spawn, lying: [...counted] }));
  return { count: count / steps, people: npc.pedestrians.length };
}

describe("people among many felled trees", () => {
  it("look at a few pieces each, not at all of them", () => {
    const pieces = fell(500);
    expect(pieces.length).toBeGreaterThan(2000);
    const nobody = looks(pieces, 0);
    const crowd = looks(pieces, 200);
    expect([nobody.people, crowd.people > 120]).toEqual([0, true]);
    const each = (crowd.count - nobody.count) / crowd.people;
    // Before, each person looked twice at each of the pieces within 200 m: about 5,000 times.
    expect(each).toBeGreaterThan(0);
    expect(each).toBeLessThan(50);
    // Putting the pieces in their places costs the same few looks whoever is there.
    expect(nobody.count / pieces.length).toBeLessThan(8);
  }, 60_000);
});
