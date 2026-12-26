// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: walls, floors and holes of a house are closed for the eye of the player.
import { describe, expect, it } from "vitest";
import { Brush } from "../../../src/inside/brush";
import { createLights } from "../../../src/inside/light";
import { createPlan, type Opening, type Plan, STOREY } from "../../../src/inside/plan";
import { drawShell } from "../../../src/inside/shell";
import { createStyle } from "../../../src/inside/style";
import { createRng } from "../../../src/rng";
import { KINDS, someHouse } from "./plans";

type Vec = readonly [number, number, number];

/**
 * The distance to the first face of the empty rooms that shows its front, as the game draws them.
 * A plain loop over the triangles: the ray caster of three.js is too slow for so many looks.
 */
function shell(plan: Plan) {
  const brush = new Brush();
  drawShell(brush, plan, createStyle(plan), createLights(plan), []);
  const faces: number[] = [];
  for (const geometry of brush.build().values()) {
    const at = geometry.getAttribute("position");
    for (const corner of geometry.getIndex()?.array ?? [])
      faces.push(at.getX(corner), at.getY(corner), at.getZ(corner));
  }
  const f = Float64Array.from(faces);
  return ([ox, oy, oz]: Vec, [dx, dy, dz]: Vec): number => {
    let first = Infinity;
    for (let i = 0; i < f.length; i += 9) {
      const [ax, ay, az] = [f[i] as number, f[i + 1] as number, f[i + 2] as number];
      const ux = (f[i + 3] as number) - ax;
      const uy = (f[i + 4] as number) - ay;
      const uz = (f[i + 5] as number) - az;
      const vx = (f[i + 6] as number) - ax;
      const vy = (f[i + 7] as number) - ay;
      const vz = (f[i + 8] as number) - az;
      // Möller and Trumbore; a face seen from behind has a determinant below 0.
      const px = dy * vz - dz * vy;
      const py = dz * vx - dx * vz;
      const pz = dx * vy - dy * vx;
      const det = ux * px + uy * py + uz * pz;
      if (det < 1e-12) continue;
      const [tx, ty, tz] = [ox - ax, oy - ay, oz - az];
      const u = tx * px + ty * py + tz * pz;
      if (u < 0 || u > det) continue;
      const qx = ty * uz - tz * uy;
      const qy = tz * ux - tx * uz;
      const qz = tx * uy - ty * ux;
      const v = dx * qx + dy * qy + dz * qz;
      if (v < 0 || u + v > det) continue;
      const far = (vx * qx + vy * qy + vz * qz) / det;
      if (far > 0 && far < first) first = far;
    }
    return first;
  };
}
const HOUSES = KINDS.flatMap((kind) => [1, 2, 3].map((seed) => createPlan(someHouse(kind, seed))));

describe("the shell of a house (REQ-065)", () => {
  it("shows both sides, the top and the sill of each door way and window", () => {
    const open: string[] = [];
    for (const plan of HOUSES) {
      const hit = shell(plan);
      for (const { kind, level, openings, x0, x1, z0, z1 } of plan.rooms)
        for (const [side, holes] of Object.entries(openings))
          for (const one of holes) {
            if (one.kind !== "door" && one.kind !== "window") continue;
            const along = side === "front" || side === "back";
            // Just behind the face of the wall.
            const line = { front: z0 - 0.03, back: z1 + 0.03, low: x0 - 0.03, high: x1 + 0.03 }[
              side
            ] as number;
            const y = level * STOREY + one.low + 0.4 * (one.high - one.low);
            const from: Vec = along ? [one.at, y, line] : [line, y, one.at];
            const ways: [string, Vec, number][] = [
              ["lower side", along ? [-1, 0, 0] : [0, 0, -1], one.half],
              ["upper side", along ? [1, 0, 0] : [0, 0, 1], one.half],
              ["top", [0, 1, 0], 0.6 * (one.high - one.low)],
              ["sill", [0, -1, 0], 0.4 * (one.high - one.low)],
            ];
            for (const [name, way, far] of ways) {
              if (hit(from, way) > far + 0.02)
                open.push(`${plan.facts.kind} ${kind} ${side} ${one.kind} ${name}`);
            }
          }
    }
    expect([...new Set(open)]).toEqual([]);
  }, 60_000);

  it("gives a wide window a bar in its middle, and a narrow one a free view", () => {
    /** How far one sees from 1 m before a window through its middle. */
    const view = (half: number) => {
      const facts = someHouse("shed", 2, { low: -3, high: 3, depth: 6, windows: [] });
      const window = { side: "back", at: 0, half, storey: 0, french: false } as const;
      const plan = createPlan({ ...facts, windows: [window] });
      const [room] = plan.rooms as [Plan["rooms"][number]];
      const [{ at, low, high }] = room.openings.back as [Opening];
      return shell(plan)([at, low + 0.7 * (high - low), room.z1 - 1], [0, 0, 1]);
    };
    expect(view(0.43)).toBeGreaterThan(1);
    expect(view(0.43)).toBeLessThan(1.3);
    expect(view(0.42)).toBe(Infinity);
  });

  it("lets no look through a wall, the floor or the ceiling", () => {
    const rng = createRng(5);
    const lost: string[] = [];
    for (const plan of HOUSES) {
      const hit = shell(plan);
      const { rooms, stairs } = plan;
      const windows = rooms.flatMap(({ level, openings }) =>
        Object.values(openings)
          .flat()
          .filter(({ kind }) => kind === "window")
          .map(({ low, high }) => [level * STOREY + low - 0.35, level * STOREY + high + 0.35]),
      );
      const [x0, x1] = [
        Math.min(...rooms.map((room) => room.x0)) - 0.3,
        Math.max(...rooms.map((room) => room.x1)) + 0.3,
      ];
      const [z0, z1] = [
        Math.min(...rooms.map((room) => room.z0)) - 0.3,
        Math.max(...rooms.map((room) => room.z1)) + 0.3,
      ];
      for (const room of rooms)
        for (let i = 0; i < 60; i++) {
          const x = rng.range(room.x0 + 0.2, room.x1 - 0.2);
          const y = room.level * STOREY + rng.range(0.4, 2.3);
          const z = rng.range(room.z0 + 0.2, room.z1 - 0.2);
          // Not from inside the steps.
          if (stairs && x > stairs.x0 - 0.1 && x < stairs.x1 + 0.1 && z > stairs.z0 - 0.1) continue;
          const [dx, dy, dz] = [rng.range(-1, 1), rng.range(-0.8, 0.8), rng.range(-1, 1)];
          if (hit([x, y, z], [dx, dy, dz]) < Infinity) continue;
          // Nothing in the way: the look has to leave through a window, so at the height of one.
          const reach = Math.min(((dx > 0 ? x1 : x0) - x) / dx, ((dz > 0 ? z1 : z0) - z) / dz);
          const out = y + dy * reach;
          if (!windows.some(([low = 0, high = 0]) => out > low && out < high))
            lost.push(`${plan.facts.kind} ${plan.facts.seed} ${room.kind} at ${out.toFixed(1)}`);
        }
    }
    expect(lost).toEqual([]);
  }, 120_000);
});
