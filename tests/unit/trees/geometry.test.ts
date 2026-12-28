// SPDX-License-Identifier: GPL-3.0-or-later
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { BARK_CELL, cellRect, createTreeGeometry } from "../../../src/trees/geometry";
import { treeVariants } from "../../../src/trees/variants";

/** Triangles per variant at LOD 0, 1 and 2 (trunk, limbs, twigs and leaf or needle cards). */
const triangles: Record<string, [number, number, number]> = {
  beech: [1668, 404, 96],
  oak: [1712, 412, 96],
  lime: [1668, 404, 96],
  birch: [1624, 396, 96],
  spruce: [786, 424, 100],
  fir: [786, 424, 100],
  pine: [498, 206, 92],
  bush: [334, 144, 56],
  maple: [1712, 412, 96],
  chestnut: [1756, 420, 96],
  fruit: [1668, 404, 96],
  "blue spruce": [834, 444, 100],
  larch: [666, 364, 100],
  thuja: [1098, 584, 100],
};

function inside([u0, v0, u1, v1]: number[], u: number, v: number) {
  return u >= (u0 ?? 0) && u <= (u1 ?? 0) && v >= (v0 ?? 0) && v <= (v1 ?? 0);
}

describe("atlas cells", () => {
  it("maps cells 0 to 3 to the image quarters, inset by two texels", () => {
    const inset = 2 / 1024;
    expect(cellRect(0)).toEqual([inset, 0.5 + inset, 0.5 - inset, 1 - inset]);
    expect(cellRect(1)).toEqual([0.5 + inset, 0.5 + inset, 1 - inset, 1 - inset]);
    expect(cellRect(2)).toEqual([inset, inset, 0.5 - inset, 0.5 - inset]);
    expect(cellRect(BARK_CELL)).toEqual([0.5 + inset, inset, 1 - inset, 0.5 - inset]);
  });
});

describe("tree geometry", () => {
  const cases = treeVariants.flatMap((variant, index) =>
    ([0, 1, 2] as const).map((lod) => [variant.name, index, lod] as const),
  );

  it.each(cases)("builds %s (variant %i) at LOD %i one unit tall", (name, index, lod) => {
    const geometry = createTreeGeometry(index, lod);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    expect(box?.min.y).toBe(0);
    expect(box?.max.y).toBeCloseTo(1, 6);
    const radius = name === "bush" ? 0.9 : 0.65;
    expect(Math.max(-(box?.min.x ?? 0), box?.max.x ?? 0)).toBeLessThan(radius);
    expect(Math.max(-(box?.min.z ?? 0), box?.max.z ?? 0)).toBeLessThan(radius);
    expect((geometry.index?.count ?? 0) / 3).toBe(triangles[name]?.[lod]);

    const position = geometry.getAttribute("position");
    for (const attribute of ["normal", "uv", "color", "treeLeaf"]) {
      expect(geometry.getAttribute(attribute).count).toBe(position.count);
    }
    const repeated = createTreeGeometry(index, lod);
    expect(repeated.getAttribute("position").array).toEqual(position.array);
    expect(repeated.getAttribute("color").array).toEqual(geometry.getAttribute("color").array);
  });

  it.each(cases)(
    "gives %s (variant %i) LOD %i bark and leaf cells and unit normals",
    (_, index, lod) => {
      const variant = treeVariants[index];
      if (!variant) throw new Error("Missing variant");
      const geometry = createTreeGeometry(index, lod);
      const uv = geometry.getAttribute("uv");
      const leaf = geometry.getAttribute("treeLeaf");
      const normal = geometry.getAttribute("normal");
      const leafCells = lod === 2 ? [2] : variant.form === "crown" ? [variant.leafCell] : [0, 1];
      const weights = new Set<number>();
      for (let i = 0; i < uv.count; i++) {
        const [u, v, weight] = [uv.getX(i), uv.getY(i), leaf.getX(i)];
        weights.add(weight);
        const cells = weight === 0 ? [BARK_CELL] : leafCells;
        expect(cells.some((cell) => inside(cellRect(cell), u, v))).toBe(true);
        const length = new Vector3().fromBufferAttribute(normal, i).length();
        expect(length).toBeCloseTo(1, 5);
      }
      // Bark 0, the base of a card 0.5 and its tip 1 (wind flutter and translucency weight).
      expect([...weights].sort()).toEqual([0, 0.5, 1]);
    },
  );

  it("lights broadleaf crowns as one round volume: card normals point away from the centre", () => {
    const geometry = createTreeGeometry(0, 1);
    const variant = treeVariants[0];
    if (variant?.form !== "crown") throw new Error("Variant 0 must be a crown");
    geometry.computeBoundingBox();
    const scale = 1 / (geometry.boundingBox?.max.y ?? 1);
    const centre = new Vector3(0, variant.crown.centre * scale, 0);
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const leaf = geometry.getAttribute("treeLeaf");
    let cards = 0;
    let outward = 0;
    for (let i = 0; i < position.count; i++) {
      if (leaf.getX(i) === 0) continue;
      cards++;
      const away = new Vector3().fromBufferAttribute(position, i).sub(centre);
      if (new Vector3().fromBufferAttribute(normal, i).dot(away) > 0) outward++;
    }
    expect(cards).toBe(170 * 4);
    expect(outward / cards).toBeGreaterThan(0.97);
  });

  it("darkens the inside of a cone: needle cards are darker at the trunk than at the tip", () => {
    const geometry = createTreeGeometry(4, 0);
    const colour = geometry.getAttribute("color");
    const leaf = geometry.getAttribute("treeLeaf");
    const inner: number[] = [];
    const outer: number[] = [];
    for (let i = 0; i < colour.count; i++) {
      if (leaf.getX(i) === 0.5) inner.push(colour.getY(i));
      if (leaf.getX(i) === 1) outer.push(colour.getY(i));
    }
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    expect(inner.length).toBeGreaterThan(0);
    expect(mean(inner)).toBeLessThan(mean(outer) * 0.8);
  });

  it.each([
    ["beech", 0, 0.35],
    ["spruce", 4, 0.75],
    ["pine", 6, 0.5],
  ])("REQ-079 gives the crown of the %s depth, and its cards tones", (_, variant, darkest) => {
    const geometry = createTreeGeometry(variant, 0);
    const colour = geometry.getAttribute("color");
    const leaf = geometry.getAttribute("treeLeaf");
    const cards: number[] = [];
    for (let i = 0; i < colour.count; i += 1)
      if (leaf.getX(i) === 1 && leaf.getX(i - 1) !== 1) cards.push(colour.getY(i));
    // The darkest card is so dark beside the lightest one.
    expect(Math.min(...cards)).toBeLessThan(darkest * Math.max(...cards));
  });

  it("shapes the needle trees apart: thuja is a narrow column, blue spruce a wide low cone", () => {
    /** Crown half width at a share of the height. */
    const widthAt = (name: string, low: number, high: number) => {
      const position = createTreeGeometry(
        treeVariants.findIndex((variant) => variant.name === name),
        0,
      ).getAttribute("position");
      let width = 0;
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        if (y >= low && y < high)
          width = Math.max(width, Math.hypot(position.getX(i), position.getZ(i)));
      }
      return width;
    };
    const base = widthAt("thuja", 0.1, 0.3);
    expect(base).toBeLessThan(widthAt("blue spruce", 0.1, 0.3) * 0.75);
    // The column keeps most of its width up to three quarters of the height, a spruce does not.
    expect(widthAt("thuja", 0.7, 0.8) / base).toBeGreaterThan(0.6);
    expect(widthAt("spruce", 0.7, 0.8) / widthAt("spruce", 0.2, 0.4)).toBeLessThan(0.55);
    // Larch shows its trunk below the crown, blue spruce has branches near the ground.
    expect(widthAt("larch", 0.02, 0.1)).toBeLessThan(0.03);
    expect(widthAt("blue spruce", 0.05, 0.15)).toBeGreaterThan(0.2);
  });

  it("rejects an unknown variant", () => {
    expect(() => createTreeGeometry(14, 0)).toThrow("Unknown tree variant 14.");
  });
});
