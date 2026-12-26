// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the far trees stand in squares of the map, and a picture draws the squares in view only.
import {
  Frustum,
  Matrix4,
  PerspectiveCamera,
  Sphere,
  Texture,
  Vector3,
  type BufferAttribute,
  type Mesh,
} from "three";
import { describe, expect, it } from "vitest";
import { createTreeMeshes } from "../../../src/trees";
import { CROWN } from "../../../src/trees/cells";
import { MOST_MOVED } from "../../../src/trees/farTrees";
import { createTreeGeometry } from "../../../src/trees/geometry";
import { createTreeInstances, type TreeRecord } from "../../../src/trees/instances";
import { lodLevel } from "../../../src/trees/lod";
import { treeVariants } from "../../../src/trees/variants";
import { farTrees, treeRows, uploadMarks } from "./farPicture";

const image = { width: 1024, height: 1024 };
const textures = () => ({ broadleaf: new Texture(image), conifer: new Texture(image) });
const flat = () => 0;
const eye = new Vector3(0, 6, 0);

function look(angle: number, from = eye) {
  const camera = new PerspectiveCamera(60, 1, 0.1, 3000);
  camera.position.copy(from);
  camera.lookAt(from.x + Math.cos(angle), from.y, from.z + Math.sin(angle));
  camera.updateMatrixWorld();
  return camera;
}
const [east, south, west, north] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

function plant(records: readonly TreeRecord[]) {
  const forest = createTreeMeshes(records, flat, textures());
  const impostors = forest.meshes.find(({ name }) => name === "impostors") as Mesh;
  /** The numbers of the far trees in the first picture of this view. */
  const show = (camera: PerspectiveCamera) => {
    forest.updateLod(camera.position, camera);
    return farTrees(impostors, camera).map(({ number }) => number);
  };
  return { ...forest, impostors, show };
}

/** Far in the four directions, two of them in one square. */
const records: TreeRecord[] = [
  { x: 600, z: 10, height: 12, kind: 0 },
  { x: 610, z: 20, height: 14, kind: 1 },
  { x: 0, z: 600, height: 12, kind: 0 },
  { x: -600, z: 0, height: 12, kind: 1 },
  { x: 0, z: -600, height: 12, kind: 0 },
];

describe("far trees in squares (REQ-073)", () => {
  it("draws only the squares in view, in the picture in which the camera turns", () => {
    const { show } = plant(records);
    expect([east, south, west, north].map((angle) => show(look(angle)))).toEqual([
      [0, 1],
      [2],
      [3],
      [4],
    ]);
  });

  it("uploads nothing when the camera turns on the spot", () => {
    const { impostors, show } = plant(records);
    show(look(east));
    const before = uploadMarks(impostors);
    for (const angle of [south, west, north, east]) show(look(angle));
    expect(uploadMarks(impostors)).toBe(before);
  });

  it("misses no far tree in view and draws none twice on a drive with fast turns", () => {
    // 1.8 km on each side, in no order of the squares.
    const wood: TreeRecord[] = Array.from({ length: 2500 }, (_, i) => {
      const at = (i * 1237) % 2500;
      const [x, z] = [(at % 50) * 37 - 900, Math.floor(at / 50) * 37 - 900];
      return { x, z, height: 6 + (i % 23), kind: i % 3 ? 0 : 1 };
    });
    const standing = createTreeInstances(wood, flat);
    const { show } = plant(wood);
    const frustum = new Frustum();
    let fewest = Infinity;
    for (let step = 0; step < 60; step++) {
      const camera = look(step * 2.4, new Vector3(step * 13 - 400, 3 + (step % 7) * 20, step * 5));
      const seen = show(camera);
      const drawn = new Set(seen);
      expect(drawn.size).toBe(seen.length);
      frustum.setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      standing.forEach(({ centre, matrix }, number) => {
        const far = lodLevel(camera.position.distanceTo(centre)) === 3;
        const ball = new Sphere(centre, CROWN * matrix.getMaxScaleOnAxis());
        if (!far) expect(drawn.has(number)).toBe(false);
        else if (frustum.intersectsSphere(ball)) expect(drawn.has(number)).toBe(true);
      });
      fewest = Math.min(fewest, seen.length / standing.length);
    }
    expect(fewest).toBeLessThan(0.2);
  });

  it("has squares that hold every kind of tree from every side", () => {
    // The widest plant is 1.12 times as wide as it is high (instances.ts). The picture of a tree
    // fills the circle in its quad; the corners are empty.
    treeVariants.forEach((_, variant) => {
      const geometry = createTreeGeometry(variant, 2);
      geometry.computeBoundingSphere();
      const { center, radius } = geometry.boundingSphere as Sphere;
      const reach = center.distanceTo(new Vector3(0, 0.5, 0)) + radius;
      expect(1.12 * reach).toBeLessThan(CROWN);
    });
  });
});

describe("far trees that a vehicle has moved (REQ-059, REQ-076)", () => {
  /** Lies on its side, 700 m west of where the first tree stood. */
  const pushed = new Matrix4().makeRotationZ(1.5).setPosition(-1200, 0, 0);
  const first = (createTreeInstances(records, flat)[0] as { matrix: Matrix4 }).matrix;
  const matrixOf = (mesh: Mesh, camera: PerspectiveCamera) =>
    farTrees(mesh, camera).find(({ number }) => number === 0)?.matrix;
  const lying = new Matrix4().multiplyMatrices(pushed, first).toArray().map(Math.fround);

  it("draws a trunk where it lies, also outside its square, and closes the gap that it leaves", () => {
    const { impostors, setPose, show } = plant(records);
    expect(show(look(east))).toEqual([0, 1]);
    setPose(0, pushed);
    expect(show(look(west)).sort()).toEqual([0, 3]);
    expect(matrixOf(impostors, look(west))).toEqual(lying);
    expect(show(look(east)).sort()).toEqual([0, 1]);
    // Moved once more, it stays in the part of the moved trees.
    setPose(0, new Matrix4());
    expect(matrixOf(impostors, look(west))).toEqual(first.toArray().map(Math.fround));
    expect(show(look(east)).sort()).toEqual([0, 1]);
  });

  it("shows a tree that was moved while it was near in its new place once it is far", () => {
    const { impostors, setPose, show, updateLod } = plant(records);
    const beside = new Vector3(600, 6, 0);
    show(look(west));
    show(look(west, beside));
    const rows = treeRows(impostors);
    setPose(0, pushed);
    const { version } = rows;
    // The matrix of the first row, without its tint and variant.
    expect(rows.updateRanges).toEqual([{ start: 0, count: 16 }]);
    updateLod(beside);
    expect(farTrees(impostors).map(({ number }) => number)).not.toContain(0);
    expect(show(look(west)).sort()).toEqual([0, 3]);
    expect(matrixOf(impostors, look(west))).toEqual(lying);
    // It goes near and far again without another upload of its row.
    show(look(west, beside));
    show(look(west));
    expect(rows.version).toBe(version);
  });

  it("gives a tree that was cleared away no size", () => {
    const { impostors, setPose, show } = plant(records);
    show(look(east));
    setPose(0, new Matrix4().makeScale(0, 0, 0));
    const [x, y, z] = [0, 5, 10].map((at) => matrixOf(impostors, look(east))?.[at]);
    expect([x, y, z]).toEqual([0, 0, 0]);
  });

  it("keeps the trees in their squares once the room for moved trees is full", () => {
    const row: TreeRecord[] = Array.from({ length: MOST_MOVED + 2 }, (_, i) => {
      return { x: 600 + (i % 40), z: Math.floor(i / 40), height: 12, kind: 0 };
    });
    const { impostors, setPose, show } = plant(row);
    show(look(east));
    const push = new Matrix4().makeTranslation(0, 0, 1);
    row.forEach((_, number) => setPose(number, push));
    expect(show(look(east))).toHaveLength(MOST_MOVED + 2);
    // Looking away, only those with a part of their own are drawn.
    expect(show(look(west))).toHaveLength(MOST_MOVED);
    const last = new Matrix4().fromArray(
      farTrees(impostors, look(east)).find(({ number }) => number === MOST_MOVED + 1)
        ?.matrix as number[],
    );
    const stood = createTreeInstances(row, flat)[MOST_MOVED + 1] as { matrix: Matrix4 };
    expect(last.toArray()).toEqual(
      new Matrix4().multiplyMatrices(push, stood.matrix).toArray().map(Math.fround),
    );
  });

  it("keeps a tree that only leans, or is cleared away, in its square", () => {
    const { setPose, show } = plant(records);
    show(look(east));
    const { x, z } = records[0] as TreeRecord;
    const lean = new Matrix4().makeTranslation(x, 0, z);
    lean
      .multiply(new Matrix4().makeRotationX(0.8))
      .multiply(new Matrix4().makeTranslation(-x, 0, -z));
    const before = show(look(west));
    setPose(0, lean);
    expect(show(look(west))).toEqual(before);
    setPose(0, new Matrix4().makeScale(0, 0, 0));
    expect(show(look(west))).toEqual(before);
    setPose(0, pushed);
    expect(show(look(west))).toHaveLength(before.length + 1);
  });

  it("gives a new graphics card all rows at once, not only those of the trees that moved", () => {
    const { bakeAtlas, impostors, setPose, show } = plant(records);
    show(look(east));
    setPose(0, pushed);
    const rows = treeRows(impostors);
    expect(rows.updateRanges).toHaveLength(1);
    const given: unknown[] = [];
    bakeAtlas({
      info: { autoReset: true },
      getRenderTarget: () => null,
      setRenderTarget: () => undefined,
      getClearColor: (colour) => colour,
      getClearAlpha: () => 1,
      setClearColor: () => undefined,
      clear: () => undefined,
      render: () => undefined,
      initTexture: (texture) => void given.push([texture, [...rows.updateRanges]]),
    });
    expect(given).toEqual([[rows, []]]);
    expect((impostors.geometry.index as BufferAttribute).count).toBe(6 * (5 + MOST_MOVED));
  });
});
