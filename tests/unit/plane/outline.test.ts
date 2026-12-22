// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the solid outline of a tree follows its drawn trunk and crown.
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { outlineRadii, treeOutlines } from "../../../src/plane/outline";
import { createTreeGeometry } from "../../../src/trees/geometry";
import { treeVariants } from "../../../src/trees/variants";

const BANDS = 12;
const SECTORS = 12;
/** Points per triangle edge that are looked at, so long leaf cards fill every band they cross. */
const EDGE_POINTS = 4;

/** Mean over the directions of the farthest drawn point, for each band of the height. */
function measure(tree: BufferGeometry, trunkRadius: number): number[] {
  const plain = tree.index ? tree.toNonIndexed() : tree;
  const p = plain.getAttribute("position");
  const reach = Array.from({ length: BANDS }, () => new Array<number>(SECTORS).fill(0));
  for (let a = 0; a < p.count; a++) {
    // The next corner of the same triangle.
    const b = a % 3 === 2 ? a - 2 : a + 1;
    for (let step = 0; step < EDGE_POINTS; step++) {
      const t = step / EDGE_POINTS;
      const x = p.getX(a) + t * (p.getX(b) - p.getX(a));
      const y = p.getY(a) + t * (p.getY(b) - p.getY(a));
      const z = p.getZ(a) + t * (p.getZ(b) - p.getZ(a));
      const turn = Math.atan2(z, x) / (2 * Math.PI) + 0.5;
      const band = reach[Math.min(BANDS - 1, Math.floor(y * BANDS))] as number[];
      const sector = Math.min(SECTORS - 1, Math.floor(turn * SECTORS));
      band[sector] = Math.max(band[sector] as number, Math.hypot(x, z));
    }
  }
  return reach.map((band) => Math.max(trunkRadius, band.reduce((a, b) => a + b) / SECTORS));
}

describe("REQ-057 tree outlines", () => {
  it.each(treeVariants.map(({ name, trunkRadius }, index) => ({ name, trunkRadius, index })))(
    "keeps the measured radii of the drawn $name",
    ({ trunkRadius, index }) => {
      const measured = measure(createTreeGeometry(index, 0), trunkRadius);
      const row = `new row: [${measured.map((radius) => radius.toFixed(3)).join(", ")}]`;
      const kept = outlineRadii[index] ?? [];
      expect(kept, row).toHaveLength(BANDS);
      const off = measured.map((radius, band) => Math.abs(radius - (kept[band] as number)));
      expect(Math.max(...off), row).toBeLessThan(0.01);
    },
  );

  it("runs from the trunk at the foot to a point at the tip", () => {
    expect(treeOutlines).toHaveLength(treeVariants.length);
    const oak = Array.from(treeOutlines[1] as Float64Array);
    expect(oak).toHaveLength(2 * (BANDS + 2));
    expect(oak.slice(0, 4)).toEqual([0.034, 0, 0.034, 0.5 / BANDS]);
    expect(oak.slice(-4)).toEqual([0.215, 11.5 / BANDS, 0, 1]);
  });
});
