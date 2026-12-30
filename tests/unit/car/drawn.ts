// SPDX-License-Identifier: GPL-3.0-or-later
// What the graphics card gets of a model: its meshes, and each triangle where it stands.
import {
  Matrix4,
  Mesh,
  SkinnedMesh,
  Vector3,
  type Bone,
  type BufferAttribute,
  type MeshStandardMaterial,
  type Object3D,
} from "three";

/** The meshes with a draw call of their own, as three.js chooses them. */
export function drawnMeshes(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverseVisible((part) => {
    if (part instanceof Mesh && part.layers.mask !== 0) meshes.push(part as Mesh);
  });
  return meshes;
}

/** The name of a surface by all that its shader gets of the material; a plain one has less. */
function surfaceOf({
  color,
  emissive,
  roughness,
  metalness,
  transparent,
}: Partial<MeshStandardMaterial>) {
  return [color?.getHex(), emissive?.getHex(), roughness, metalness, transparent].join();
}

/** A triangle: its surface, and for each corner the place, the normal, and its colour or its plan. */
export interface Triangle {
  readonly surface: string;
  readonly corners: readonly (readonly number[])[];
}

/** Each triangle of these meshes, where it stands in the world. */
export function trianglesOf(meshes: readonly Mesh[]): Triangle[] {
  const triangles: Triangle[] = [];
  const [at, one] = [new Vector3(), new Matrix4()];
  for (const mesh of meshes) {
    const { geometry } = mesh;
    const attribute = (name: string) => geometry.getAttribute(name) as BufferAttribute;
    const [position, normal] = [attribute("position"), attribute("normal")];
    const material = mesh.material as MeshStandardMaterial;
    // Only the paint reads its places in the plan (decals.ts).
    const plan = "clearcoat" in material && !material.transparent && attribute("uv");
    const tint = material.vertexColors && attribute("color");
    const surface = surfaceOf(material);
    const { index, drawRange } = geometry;
    const end = Math.min(drawRange.start + drawRange.count, (index ?? position).count);
    /** Where the corner stands; each hangs on one bone at most. */
    const placeOf = (corner: number) => {
      if (!(mesh instanceof SkinnedMesh)) return mesh.matrixWorld;
      const [bone, weight] = [attribute("skinIndex"), attribute("skinWeight")];
      if (weight.getX(corner) !== 1) throw new Error("not on one bone");
      const { bones } = (mesh as SkinnedMesh).skeleton;
      const { matrixWorld } = bones[bone.getX(corner)] as Bone;
      return one.multiplyMatrices(mesh.matrixWorld, matrixWorld);
    };
    for (let i = drawRange.start; i < end; i += 3) {
      const numbers = [i, i + 1, i + 2].map((k) => (index ? index.getX(k) : k));
      // A triangle without a surface is not drawn.
      if (new Set(numbers).size < 3) continue;
      const corners = numbers.map((corner) => {
        const matrix = placeOf(corner);
        return [
          ...at.fromBufferAttribute(position, corner).applyMatrix4(matrix).toArray(),
          ...at.fromBufferAttribute(normal, corner).transformDirection(matrix).toArray(),
          ...(plan ? [plan.getX(corner), plan.getY(corner)] : []),
          ...(tint ? [tint.getX(corner), tint.getY(corner), tint.getZ(corner)] : []),
        ];
      });
      triangles.push({ surface, corners });
    }
  }
  return triangles;
}

/** The numbers of the graphics card have 32 bits. */
const NEAR = 1e-3;
function same(a: Triangle, b: Triangle): boolean {
  if (a.surface !== b.surface) return false;
  for (let turn = 0; turn < 3; turn++) {
    let far = 0;
    for (let i = 0; i < 3 && far < NEAR; i++) {
      const [one, other] = [a.corners[i], b.corners[(i + turn) % 3]] as [number[], number[]];
      for (let k = 0; k < one.length; k++)
        far = Math.max(far, Math.abs((one[k] as number) - (other[k] as number)));
    }
    if (far < NEAR) return true;
  }
  return false;
}

/** Cells of this size (m) hold few triangles each. */
const CELL = 0.005;
const cellOf = ({ corners }: Triangle, axis: number) => {
  const [a, b, c] = corners as [number[], number[], number[]];
  return Math.floor(((a[axis] as number) + (b[axis] as number) + (c[axis] as number)) / 3 / CELL);
};
const STEPS = [0, -1, 1];

/** How many triangles of the first list have no partner of their own in the second one. */
export function unmatched(list: readonly Triangle[], others: readonly Triangle[]): number {
  const keyOf = (x: number, y: number, z: number) => (x * 1009 + y) * 10007 + z;
  const cells = new Map<number, Triangle[]>();
  for (const other of others) {
    const key = keyOf(cellOf(other, 0), cellOf(other, 1), cellOf(other, 2));
    const cell = cells.get(key);
    if (cell) cell.push(other);
    else cells.set(key, [other]);
  }
  const taken = (triangle: Triangle) => {
    const [x, y, z] = [cellOf(triangle, 0), cellOf(triangle, 1), cellOf(triangle, 2)];
    for (const dx of STEPS)
      for (const dy of STEPS)
        for (const dz of STEPS) {
          const cell = cells.get(keyOf(x + dx, y + dy, z + dz));
          const at = cell?.findIndex((other) => same(triangle, other)) ?? -1;
          if (at < 0) continue;
          cell?.splice(at, 1);
          return true;
        }
    return false;
  };
  return list.filter((triangle) => !taken(triangle)).length;
}
