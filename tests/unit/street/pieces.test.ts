// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059, REQ-076: the pieces that fly off, land and go. Leaves are small, thin and slow.
import { Color, Matrix4, Quaternion, ShaderLib, Vector3, type InstancedMesh } from "three";
import { describe, expect, it, vi } from "vitest";
import type { Wounded } from "../../../src/street/breakables";
import type { BreakKind } from "../../../src/street/breakRules";
import { PIECE_SECONDS, PIECE_SHAPES } from "../../../src/street/flyingPieces";
import { emptyStreetLife } from "../../../src/street/furniture";
import { createPieces, MAX_PIECES } from "../../../src/street/pieces";
import type { TreeRecord } from "../../../src/trees/instances";
import { treeVariants } from "../../../src/trees/variants";

const LATE = "../../../src/street/flyingPieces";
const STEP = 1 / 60;
const source = {
  from: [-1, 0],
  to: [1, 0],
  height: 1.2,
  travel: [0, 1],
  speed: 12,
} as const;
const named = (name: string) => treeVariants.findIndex((variant) => variant.name === name);
const TREES: TreeRecord[] = ["birch", "fir"].map((name, i) => ({
  ...{ x: 0, z: 0, height: 12, kind: i as 0 | 1, variant: named(name) },
}));
const hedge = (x: number) => ({
  p: [
    [x, 0],
    [x + 5, 0],
  ] as [number, number][],
  h: 1.2,
});
const world = (ground = 5) => ({
  groundAt: () => ground,
  trees: TREES,
  street: { ...emptyStreetLife(), hedges: [hedge(0), hedge(50), hedge(103)] },
  warn: vi.fn<(error: unknown) => void>(),
});
async function ready(ground?: number) {
  const pieces = createPieces(world(ground));
  await pieces.load();
  return pieces;
}
const torn = (tree: number, burst: number, damage = burst): Wounded =>
  ({
    ...{ kind: "bigTree", point: [0, -0.25], speed: 8, travel: [0, 1], added: burst, burst },
    ...{ height: 0.5, tree: { ...TREES[tree], tree, damage, wounds: [], lean: [0, 0] } },
  }) as unknown as Wounded;

/** What is drawn: place, size, turn, colour and form of each piece. */
const drawn = (mesh: InstancedMesh) =>
  Array.from({ length: mesh.count }, (_, i) => {
    const [matrix, at, turn, size] = [
      new Matrix4(),
      new Vector3(),
      new Quaternion(),
      new Vector3(),
    ];
    mesh.getMatrixAt(i, matrix);
    matrix.decompose(at, turn, size);
    const color = new Color();
    mesh.getColorAt(i, color);
    return { at, turn, size, color, form: mesh.geometry.getAttribute("form").getX(i) };
  });
const leaves = (mesh: InstancedMesh) => drawn(mesh).filter(({ form }) => form > 0);

it("shows only the form of each piece: the shader of Three.js still has both places for it", () => {
  const material = createPieces(world()).mesh.material;
  const { vertexShader } = ShaderLib.standard;
  const shader = { vertexShader };
  material.onBeforeCompile(shader as never, {} as never);
  expect(shader.vertexShader).toContain("attribute float part, form;");
  expect(shader.vertexShader).toContain("transformed *= step(abs(part - form), 0.5);");
});

it("has all that the shader depends on from the start, so the first break needs no new one", async () => {
  const pieces = createPieces(world());
  const { geometry } = pieces.mesh;
  const names = () => Object.keys(geometry.attributes).sort();
  const empty = names();
  // Three.js makes another program for a mesh without corners or without normals.
  expect(empty).toEqual(expect.arrayContaining(["position", "normal"]));
  await pieces.load();
  pieces.burst("hedge", source, 0);
  expect(names()).toEqual(empty);
});

it.each(Object.keys(PIECE_SHAPES) as BreakKind[])(
  "%s throws its own pieces from the break",
  async (kind) => {
    const pieces = await ready();
    expect(pieces.mesh.visible).toBe(false);
    pieces.burst(kind, source, 0);
    expect(pieces.count).toBeGreaterThan(4);
    expect(pieces.mesh).toMatchObject({ count: pieces.count, visible: true });
    for (const { at, form } of drawn(pieces.mesh)) {
      // The leaves of a tree come from its crown.
      if (form > 0 && kind !== "hedge") continue;
      expect(Math.abs(at.x)).toBeLessThanOrEqual(1);
      expect(at.y).toBeGreaterThanOrEqual(5);
      expect(at.y).toBeLessThanOrEqual(6.21);
      expect(at.z).toBeCloseTo(0, 9);
    }
  },
);

it("carries them along the hit, lays them on the ground and rests", async () => {
  const pieces = await ready();
  pieces.burst("fence", source);
  for (let i = 0; i < 8 * 60; i++) pieces.step(STEP);
  const resting = drawn(pieces.mesh);
  expect(resting.reduce((sum, { at }) => sum + at.z, 0) / resting.length).toBeGreaterThan(1);
  for (const { at } of resting) expect(at.y - 5).toBeLessThan(0.05);
  const { version } = pieces.mesh.instanceMatrix;
  pieces.step(STEP);
  expect(pieces.mesh.instanceMatrix.version).toBe(version);
});

it("keeps the newest pieces and drops all of them after 30 s", async () => {
  const pieces = await ready(0);
  pieces.step(1);
  for (let i = 0; i < 12; i++) pieces.burst("hedge", source, 0);
  expect(pieces.count).toBe(MAX_PIECES);
  for (let i = 0; i < PIECE_SECONDS - 1; i++) pieces.step(1);
  expect(pieces.count).toBe(MAX_PIECES);
  pieces.step(1);
  expect(pieces.count).toBe(0);
  expect(pieces.mesh.visible).toBe(false);
});

describe("REQ-076 the leaves", () => {
  it("fly from a hedge that is not known, and none from a tree that is not known", async () => {
    const pieces = await ready();
    pieces.burst("hedge", source);
    expect(leaves(pieces.mesh).length).toBeGreaterThanOrEqual(60);
    const other = await ready();
    other.burst("bigTree", source);
    expect(leaves(other.mesh)).toEqual([]);
    expect(other.count).toBeGreaterThan(4);
  });

  it("are small, thin as paper and many, at a tree and at a hedge", async () => {
    const pieces = await ready();
    pieces.burst("hedge", source, 0);
    const hedge = leaves(pieces.mesh);
    expect(hedge.length).toBeGreaterThanOrEqual(60);
    pieces.tear(torn(0, 0.5));
    const all = leaves(pieces.mesh);
    expect(all.length - hedge.length).toBeGreaterThanOrEqual(30);
    // The longest side of what is drawn, and how thick it is across its folded blade.
    const { geometry } = pieces.mesh;
    const [position, part] = [geometry.getAttribute("position"), geometry.getAttribute("part")];
    const extent = (form: number, axis: 0 | 1 | 2) => {
      const values = Array.from({ length: position.count }, (_, i) => i)
        .filter((i) => Math.abs(part.getX(i) - form) <= 0.5)
        .map((i) => position.getComponent(i, axis));
      return Math.max(...values) - Math.min(...values);
    };
    for (const { size, form } of all) {
      const length = extent(form, 0) * size.x;
      expect(length).toBeGreaterThan(0.055);
      expect(length).toBeLessThan(0.13);
      expect(extent(form, 1) * size.y).toBeLessThan(0.02);
    }
    // Every piece costs all the triangles of the mesh.
    expect(position.count / 3).toBeLessThanOrEqual(32);
    // More than one form, and all of them in the one mesh.
    expect(new Set(all.map(({ form }) => form)).size).toBeGreaterThan(1);
  });

  it("have the green of their crown or hedge, each a little different", async () => {
    const mean = async (throwing: (pieces: Awaited<ReturnType<typeof ready>>) => void) => {
      const pieces = await ready();
      throwing(pieces);
      const colors = leaves(pieces.mesh).map(({ color }) => color);
      expect(new Set(colors.map((color) => color.getHexString())).size).toBeGreaterThan(10);
      const sum = colors.reduce((all, color) => all.add(color), new Color(0, 0, 0));
      return sum.multiplyScalar(1 / colors.length);
    };
    const birch = await mean((pieces) => {
      pieces.tear(torn(0, 0.5));
    });
    const fir = await mean((pieces) => {
      pieces.tear(torn(1, 0.5));
    });
    for (const { r, g, b } of [birch, fir]) expect(g).toBeGreaterThan(Math.max(r, b));
    expect(birch.g).toBeGreaterThan(1.7 * fir.g);
    const greens = [];
    for (const row of [0, 1, 2]) {
      const { g } = await mean((pieces) => {
        pieces.burst("hedge", source, row);
      });
      greens.push(g);
    }
    expect(Math.max(...greens)).toBeGreaterThan(1.1 * Math.min(...greens));
  });

  it("are twigs with needles at a fir, and leaves at a birch", async () => {
    const forms = async (tree: number) => {
      const pieces = await ready();
      pieces.tear(torn(tree, 0.5));
      return new Set(leaves(pieces.mesh).map(({ form }) => form));
    };
    const [birch, fir] = [await forms(0), await forms(1)];
    expect([...fir].filter((form) => birch.has(form))).toEqual([]);
  });

  it("come from the crown and sink slowly with a flutter, and lie flat", async () => {
    const pieces = await ready();
    pieces.tear(torn(0, 0.5));
    const first = leaves(pieces.mesh);
    for (const { at } of first) {
      expect(at.y - 5).toBeGreaterThan(1.5);
      expect(at.y - 5).toBeLessThan(0.6 * 12);
    }
    expect(Math.max(...first.map(({ at }) => Math.hypot(at.x, at.z)))).toBeGreaterThan(0.8);
    for (let i = 0; i < 60; i++) pieces.step(STEP);
    const second = leaves(pieces.mesh);
    for (let i = 0; i < 30; i++) pieces.step(STEP);
    const third = leaves(pieces.mesh);
    second.forEach(({ at, turn }, i) => {
      const next = third[i];
      if (!next || next.at.y < 5.05) return;
      const sank = (at.y - next.at.y) / 0.5;
      expect(sank).toBeGreaterThan(0.7);
      expect(sank).toBeLessThan(2.6);
      expect(turn.angleTo(next.turn)).toBeGreaterThan(0.02);
    });
    for (let i = 0; i < 12 * 60; i++) pieces.step(STEP);
    for (const { at, turn } of leaves(pieces.mesh)) {
      expect(at.y - 5).toBeLessThan(0.03);
      expect(new Vector3(0, 1, 0).applyQuaternion(turn).y).toBeCloseTo(1, 6);
    }
  });

  it("are more after a harder hit; bright splinters fly from 60 % damage on", async () => {
    const thrown = async (burst: number, damage: number) => {
      const pieces = await ready();
      pieces.tear(torn(0, burst, damage));
      const boxes = drawn(pieces.mesh).filter(({ form }) => form === 0);
      return {
        leaves: leaves(pieces.mesh).length,
        chips: boxes.length,
        bright: boxes.filter(({ color }) => color.r > 0.4).length,
        highest: Math.max(...boxes.map(({ at }) => at.y - 5)),
      };
    };
    const [soft, hard, last] = [
      await thrown(0.06, 0.06),
      await thrown(0.5, 0.5),
      await thrown(0.5, 0.8),
    ];
    expect(soft.leaves).toBeLessThan(hard.leaves);
    expect(soft.chips).toBeLessThan(hard.chips);
    expect([soft.bright, hard.bright]).toEqual([0, 0]);
    expect(last.bright).toBeGreaterThan(3);
    expect(hard.highest).toBeLessThan(1);
  });
});

describe("REQ-073 the code of the pieces, which loads later", () => {
  it("throws what came meanwhile once it is there", async () => {
    const pieces = createPieces(world());
    pieces.step(STEP);
    pieces.burst("bin", source);
    pieces.tear(torn(0, 0.5));
    expect([pieces.count, pieces.mesh.visible]).toEqual([0, false]);
    await pieces.load();
    expect(pieces.count).toBeGreaterThan(30);
    expect(pieces.mesh.visible).toBe(true);
    const { count } = pieces;
    await pieces.load();
    expect(pieces.count).toBe(count);
  });

  it("tries again with the next break when it could not load, and says so", async () => {
    const around = world();
    const pieces = createPieces(around);
    vi.doMock(LATE, () => {
      throw new Error("offline");
    });
    await pieces.load();
    expect(around.warn).toHaveBeenCalledTimes(1);
    vi.doUnmock(LATE);
    expect(pieces.count).toBe(0);
    pieces.burst("bin", source);
    await vi.waitFor(() => {
      expect(pieces.count).toBeGreaterThan(0);
    });
    expect(around.warn).toHaveBeenCalledTimes(1);
  });
});
