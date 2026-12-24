// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: a thing fits into the box that the furnishing keeps free for it.
import { describe, expect, it } from "vitest";
import { Brush } from "../../../src/inside/brush";
import { type Look, THINGS as T, type Thing } from "../../../src/inside/catalogue";
import { createRng } from "../../../src/npc/rng";

const LOOK: Look = {
  wood: 0xb98452,
  dark: 0x6d4526,
  cloth: 0x5f7f8c,
  accent: 0xc4513b,
  front: 0xf3f1ec,
};
const EVERY: readonly Thing[] = [
  ...Object.values(T).flatMap((thing) => (typeof thing === "object" ? [thing] : [])),
  ...[1.5, 0.95].map(T.bed),
  ...[0.8, 2].flatMap((w) => [
    T.bookcase(w),
    T.lowcase(w),
    T.store(w),
    T.wallshelf(w),
    T.wardrobe(w),
  ]),
  ...[1.6, 3].map(T.gondola),
  T.carpet(1.6, 1),
  T.runner(1, 6),
  T.coats(1.2, false),
  T.coats(2.4, true),
  ...[2, 5].map(T.conference),
  ...(["bakery", "supermarket", "pharmacy", "workshop"] as const).map((goods) =>
    T.counter(3, goods),
  ),
  T.desk(1.2, false),
  T.desk(1.6, true),
  ...[1, 2, 3].map(T.dining),
  ...[1.8, 3.4].flatMap((w) => [T.kitchen(w, true), T.kitchen(w, false)]),
  T.pew(3),
  ...[0, 3, 7].map((index) => T.picture(index, 0.8, 0.6)),
  T.plant(0.9),
  T.plant(1.4),
  T.sofa(2.3, true),
  T.sofa(1.8, false),
  ...[1.2, 1.6].map(T.television),
];

/** The box around all that a thing draws. */
function extent(thing: Thing, seed: number) {
  const brush = new Brush();
  thing.draw(brush, LOOK, createRng(seed));
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const geometry of brush.build().values()) {
    const at = geometry.getAttribute("position");
    for (let i = 0; i < at.count; i++)
      [at.getX(i), at.getY(i), at.getZ(i)].forEach((value, axis) => {
        low[axis] = Math.min(low[axis] as number, value);
        high[axis] = Math.max(high[axis] as number, value);
      });
  }
  return { low: low as [number, number, number], high: high as [number, number, number] };
}

describe("the furniture (REQ-065)", () => {
  it.each(EVERY.map((thing, i) => [`${i} ${thing.name}`, thing] as const))(
    "%s fits into its box and stands on the floor or hangs on the wall",
    (_, thing) => {
      for (const seed of [1, 2, 3, 4]) {
        const { low, high } = extent(thing, seed);
        const slack = 0.05;
        expect(low[0]).toBeGreaterThan(-thing.w / 2 - slack);
        expect(high[0]).toBeLessThan(thing.w / 2 + slack);
        expect(low[2]).toBeGreaterThan(-0.011);
        expect(high[2]).toBeLessThan(thing.d + slack);
        // Flowers, taps and lamps may rise above a low thing: up to the lower edge of the pictures.
        expect(high[1]).toBeLessThan(Math.max(thing.h + slack, 1.21));
        // Not in the air: a thing that stands starts on the floor.
        // The basin alone hangs on the wall and still blocks the way.
        if (thing.y === undefined && thing.name !== "basin")
          expect(Math.abs(low[1])).toBeLessThan(0.035);
        else expect(low[1]).toBeGreaterThan((thing.y ?? 0) - slack);
      }
    },
  );

  it("has its solid parts and its seat inside its box", () => {
    for (const { name, w, d, solids = [], seat } of EVERY) {
      for (const { x0, x1, z0, z1 } of solids) {
        expect(x0, name).toBeGreaterThanOrEqual(-w / 2 - 0.001);
        expect(x1, name).toBeLessThanOrEqual(w / 2 + 0.001);
        expect(z0, name).toBeGreaterThanOrEqual(-0.001);
        expect(z1, name).toBeLessThanOrEqual(d + 0.001);
      }
      if (seat) expect(Math.abs(seat.x) < w / 2 && seat.z < d, name).toBe(true);
    }
  });
});
