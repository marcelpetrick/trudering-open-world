// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-076: torn bark lies on the trunk that is drawn, on every type of tree and at every level of
// detail, and grows with the damage.
import { Color, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createTreeGeometry, trunkRings, type TreeLod } from "../../../src/trees/geometry";
import { treeVariants } from "../../../src/trees/variants";
import { MOST_CORNERS, MOST_INDICES } from "../../../src/trees/woundMesh";
import {
  trunkSurface,
  woundShape,
  woundSize,
  type WoundOptions,
} from "../../../src/trees/woundShape";

const LODS: readonly TreeLod[] = [0, 1, 2];
const TREES = treeVariants
  .map(({ name }, variant) => ({ name, variant }))
  .filter(({ name }) => name !== "bush");
const geometries = TREES.map(({ variant }) => LODS.map((lod) => createTreeGeometry(variant, lod)));
const ringsOf = (tree: number, lod: TreeLod) => trunkRings(geometries[tree]?.[lod] as never);

/** How far a place is over the drawn trunk, by rays through its triangles towards its middle. */
function overDrawnTrunk(tree: number, lod: TreeLod, width: number, height: number) {
  const geometry = createTreeGeometry(TREES[tree]?.variant ?? NaN, lod);
  const rings = trunkRings(geometry);
  const surface = trunkSurface(rings, width, height);
  // The trunk is the first tube: two triangles for each side between two rings.
  geometry.setDrawRange(0, (rings.length - 1) * (rings[0]?.length ?? 0) * 6);
  geometry.scale(width, height, width);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  return (place: Vector3) => {
    const middle = surface.at(0, place.y).add(surface.at(Math.PI, place.y)).multiplyScalar(0.5);
    const out = place.clone().sub(middle).setY(0);
    const far = out.length();
    // A ray exactly on the seam of two triangles can miss both, so there are two beside it.
    const reached = [-1e-4, 1e-4].map((turn) => {
      const way = out
        .clone()
        .normalize()
        .applyAxisAngle(new Vector3(0, 1, 0), turn);
      const from = middle.clone().addScaledVector(way, 5);
      const [hit] = new Raycaster(from, way.negate()).intersectObject(mesh);
      return hit ? hit.point.distanceTo(middle) : NaN;
    });
    return far - Math.max(...reached);
  };
}

const wounded = (change: Partial<WoundOptions> = {}, damage = 0.4, height = 0.5) =>
  woundShape({
    rings: ringsOf(0, 0),
    width: 15,
    height: 15,
    wound: { side: [0, -1], height, damage },
    splintered: false,
    bark: new Color(0.3, 0.25, 0.2),
    seed: 7,
    ...change,
  });
const places = ({ positions }: { positions: readonly number[] }) =>
  Array.from({ length: positions.length / 3 }, (_, i) => new Vector3().fromArray(positions, 3 * i));
const span = (values: readonly number[]) => Math.max(...values) - Math.min(...values);

describe("the surface of a trunk", () => {
  it.each(TREES.map(({ name }, tree) => [name, tree] as const))(
    "%s: is the one that is drawn, at each level of detail",
    (_, tree) => {
      for (const lod of LODS) {
        const surface = trunkSurface(ringsOf(tree, lod), 11, 12);
        const over = overDrawnTrunk(tree, lod, 11, 12);
        for (const angle of [0.1, 1.3, 2.9, 4.4, 6.1]) {
          for (const y of [0.3, 0.5 * surface.top, 0.98 * surface.top]) {
            const place = surface.at(angle, y);
            expect(place.y).toBe(y);
            expect(over(place)).toBeCloseTo(0, 3);
          }
        }
      }
    },
  );

  it("ends at the foot and at the top", () => {
    const surface = trunkSurface(ringsOf(0, 0), 10, 10);
    const [foot, below] = [surface.at(1, 0), surface.at(1, -3)];
    expect([below.x, below.z]).toEqual([foot.x, foot.z]);
    const [top, above] = [surface.at(1, surface.top), surface.at(1, 40)];
    expect([above.x, above.z]).toEqual([top.x, top.z]);
  });
});

describe("REQ-076 the shape of a wound", () => {
  it.each(TREES.map(({ name }, tree) => [name, tree] as const))(
    "%s: nothing of it is inside the trunk or far off it, at each level of detail",
    (_, tree) => {
      for (const lod of LODS) {
        for (const size of [6, 16, 28]) {
          const overTrunk = overDrawnTrunk(tree, lod, size, size);
          for (const splintered of [false, true]) {
            const shape = wounded(
              { rings: ringsOf(tree, lod), width: size, height: size, splintered },
              0.9,
            );
            // The wood, the lip and the rest of the bark come before the strips and splinters.
            for (const place of places(shape).slice(0, 241)) {
              const over = overTrunk(place);
              expect(over).toBeGreaterThan(0);
              expect(over).toBeLessThan(0.08);
            }
          }
        }
      }
    },
    60_000,
  );

  it("lies on the side and at the height of the hit", () => {
    const shape = places(wounded());
    const [heart] = shape as [Vector3];
    expect(Math.abs(heart.x)).toBeLessThan(0.03);
    expect(heart.z).toBeLessThan(-0.3);
    expect(heart.y).toBeCloseTo(0.5, 9);
    const other = wounded({ wound: { side: [1, 0], height: 1.1, damage: 0.4 } });
    const [moved] = places(other) as [Vector3];
    expect(moved.x).toBeGreaterThan(0.3);
    expect(Math.abs(moved.z)).toBeLessThan(0.03);
    expect(moved.y).toBeCloseTo(1.1, 9);
  });

  it("gets wider, higher and deeper with the damage, up to the limits of the trunk", () => {
    const sizes = [0.04, 0.2, 0.5, 0.9].map((damage) => woundSize(damage, 0.4));
    for (const [i, [across, up]] of sizes.slice(1).entries()) {
      expect(across).toBeGreaterThan(sizes[i]?.[0] ?? NaN);
      expect(up).toBeGreaterThan(sizes[i]?.[1] ?? NaN);
    }
    // A thin trunk is torn on one side only, and damage over 1 (the last hit) counts as 1.
    expect(woundSize(1, 0.1)[0]).toBeCloseTo(0.115, 9);
    expect(woundSize(1.4, 0.4)).toEqual(woundSize(1, 0.4));
    const [small, large] = [0.05, 0.9].map((damage) => places(wounded({}, damage)).slice(0, 241));
    if (!small || !large) throw new Error("Two shapes");
    expect(span(large.map(({ y }) => y))).toBeGreaterThan(1.5 * span(small.map(({ y }) => y)));
    expect(span(large.map(({ x }) => x))).toBeGreaterThan(1.5 * span(small.map(({ x }) => x)));
    // The lip stands farther off the trunk.
    const lip = (shape: readonly Vector3[]) =>
      Math.max(...shape.map(({ x, z }) => Math.hypot(x, z)));
    expect(lip(large)).toBeGreaterThan(lip(small) + 0.01);
  });

  it("stays above the ground and below the top of a short trunk", () => {
    const low = places(wounded({}, 1, 0.1)).slice(0, 241);
    expect(Math.min(...low.map(({ y }) => y))).toBeCloseTo(0.04, 9);
    // The trunk of this fruit tree of 4 m forks at about 1 m.
    const fruit = TREES.findIndex(({ name }) => name === "fruit");
    const rings = ringsOf(fruit, 0);
    const { top } = trunkSurface(rings, 4, 4);
    const high = places(wounded({ rings, width: 4, height: 4 }, 1, 3)).slice(0, 241);
    expect(Math.max(...high.map(({ y }) => y))).toBeLessThanOrEqual(0.96 * top + 1e-9);
    expect(high[0]?.y).toBeCloseTo(0.96 * top - woundSize(1, 0.2)[1], 9);
  });

  it("has splinters and cracks only on a trunk that is badly hurt", () => {
    const [torn, splintered] = [wounded({}, 0.7), wounded({ splintered: true }, 0.7)];
    expect(splintered.indices.length).toBeGreaterThan(torn.indices.length + 60);
    // They stand out of the wood.
    const added = places(splintered).slice(torn.positions.length / 3);
    const [heart] = places(torn) as [Vector3];
    expect(Math.max(...added.map(({ z }) => -z))).toBeGreaterThan(0.08 - heart.z);
    // The rest is the same, so nothing jumps when the tree begins to splinter.
    expect(splintered.positions.slice(0, torn.positions.length)).toEqual(torn.positions);
  });

  it("is the same for the same seed, and another one for another tree", () => {
    expect(wounded()).toEqual(wounded());
    expect(wounded({ seed: 8 }).positions).not.toEqual(wounded().positions);
  });

  it("fits into the room of one wound and has only numbers", () => {
    for (let seed = 0; seed < 40; seed++) {
      const shape = wounded({ seed, splintered: true }, seed / 30, seed % 2 ? 0.5 : 1.7);
      const corners = shape.positions.length / 3;
      expect(corners).toBeLessThanOrEqual(MOST_CORNERS);
      expect(shape.indices.length).toBeLessThanOrEqual(MOST_INDICES);
      expect(shape.normals).toHaveLength(3 * corners);
      expect(shape.colours).toHaveLength(3 * corners);
      expect(shape.uvs).toHaveLength(2 * corners);
      expect(Math.max(...shape.indices)).toBe(corners - 1);
      const numbers = [...shape.positions, ...shape.normals, ...shape.colours, ...shape.uvs];
      expect(numbers.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < corners; i++)
        expect(Math.hypot(...shape.normals.slice(3 * i, 3 * i + 3))).toBeCloseTo(1, 9);
    }
  });

  it("shows bright wood inside and the bark of the tree around it", () => {
    const { colours } = wounded();
    const colour = (i: number) => colours.slice(3 * i, 3 * i + 3) as [number, number, number];
    const [r, g, b] = colour(0);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(r).toBeGreaterThan(0.6);
    // The outer edge comes last of the 241 corners.
    expect(colour(240)).toEqual([0.3, 0.25, 0.2]);
  });
});
