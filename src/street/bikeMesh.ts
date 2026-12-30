// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: draws the bicycles that stand in the street. The near ones have the shape of the bicycle
 * that the player rides (src/car/bicycle.ts), as two instanced meshes: the paint and the rest. The far
 * ones have a simple shape in one more mesh, and beyond that nothing is drawn. So all of them cost at
 * most three draw calls, and three more in the shadow map of what moves.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  TorusGeometry,
  Vector3,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createPacking, type Packed } from "./packing";

/** Up to here (m) a bicycle has its full shape, and up to there it is drawn at all. */
const NEAR = 22;
const FAR = 140;
/** So near (m) one is drawn also behind the camera, as its shadow may be in the picture. */
const SHADOW = 8;
/** The middle of a bicycle above the ground, and a sphere round it (m). */
const MIDDLE = 0.5;
const ROUND = 1;

const TYRE = 0x1c1c1c;
const STEEL = 0x9aa0a4;
const SADDLE = 0x4a2f1c;
/** The paint of a simple shape is white here: the colour of the instance makes the rest. */
const PAINT = 0xffffff;

export interface DrawnBike extends Packed {
  readonly hex: number;
  /** Where it stands or lies. */
  readonly matrix: Matrix4;
}

/** One shape out of parts that may have an index or not, with the attributes that count. */
function merged(parts: readonly BufferGeometry[], names: readonly string[]): BufferGeometry {
  const plain = parts.map((part) => {
    const geometry = part.index ? part.toNonIndexed() : part;
    for (const name of Object.keys(geometry.attributes))
      if (!names.includes(name)) geometry.deleteAttribute(name);
    return geometry;
  });
  return mergeGeometries(plain);
}

const tinted = (geometry: BufferGeometry, hex: number) => {
  const { count } = geometry.getAttribute("position");
  const color = new Color(hex).toArray();
  const colors = Array.from({ length: count }, () => color).flat();
  return geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
};

/** A thin bar from one place to another. */
function bar(from: Vector3, to: Vector3, thick: number): BufferGeometry {
  const way = to.clone().sub(from);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize());
  return new CylinderGeometry(thick, thick, way.length(), 4, 1, true)
    .applyQuaternion(turn)
    .translate(...from.clone().add(to).divideScalar(2).toArray());
}

/** The stand on the left side, which the bicycle leans on. */
const prop = () => bar(new Vector3(0.03, 0.24, -0.08), new Vector3(0.2, 0, -0.14), 0.008);

/** The simple shape, about 150 triangles; it has the outline of the full one. */
function simple(): BufferGeometry {
  const at = (y: number, z: number, x = 0) => new Vector3(x, y, z);
  const wheel = (z: number) =>
    tinted(new TorusGeometry(0.23, 0.02, 3, 12).rotateY(Math.PI / 2).translate(0, 0.25, z), TYRE);
  const paint = [
    bar(at(0.25, 0.46), at(0.8, 0.27), 0.02),
    bar(at(0.62, 0.32), at(0.26, -0.02), 0.022),
    bar(at(0.26, -0.02), at(0.6, -0.17), 0.018),
    bar(at(0.26, -0.02), at(0.25, -0.46), 0.014),
  ];
  return merged(
    [
      ...[wheel(0.46), wheel(-0.46)],
      ...paint.map((part) => tinted(part, PAINT)),
      tinted(bar(at(0.89, 0.2, -0.27), at(0.89, 0.2, 0.27), 0.014), STEEL),
      tinted(new BoxGeometry(0.13, 0.05, 0.22).translate(0, 0.66, -0.2), SADDLE),
      tinted(new BoxGeometry(0.1, 0.02, 0.3).translate(0, 0.5, -0.45), STEEL),
      tinted(prop(), STEEL),
    ],
    ["position", "normal", "color"],
  );
}

/** The full shape as the model stands now: what has colours at its corners, and the paint. */
function baked(root: Object3D, without: Object3D) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const [paint, rest] = [[] as BufferGeometry[], [tinted(prop(), STEEL)]];
  const collect = (part: Object3D) => {
    if (part === without) return;
    if (part instanceof Mesh) {
      const geometry = (part as Mesh).geometry.clone().applyMatrix4(part.matrixWorld);
      geometry.applyMatrix4(inverse);
      (geometry.hasAttribute("color") ? rest : paint).push(geometry);
    }
    part.children.forEach(collect);
  };
  collect(root);
  return {
    paint: merged(paint, ["position", "normal"]),
    rest: merged(rest, ["position", "normal", "color"]),
  };
}

/** `root` is the model of the bicycle that the player rides, and `without` a part to leave out. */
export function createBikeMesh(root: Object3D, without: Object3D, bikes: readonly DrawnBike[]) {
  const group = new Group();
  group.name = "bicycles";
  const shapes = baked(root, without);
  const metal = { roughness: 0.45, metalness: 0.2 };
  const instanced = (name: string, geometry: BufferGeometry, vertexColors: boolean) => {
    const material = new MeshStandardMaterial({ ...metal, vertexColors });
    const mesh = new InstancedMesh(geometry, material, bikes.length);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // The packing looks at each bicycle by itself.
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  };
  const coloured = (mesh: InstancedMesh) =>
    (mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(3 * bikes.length), 3));
  const paint = instanced("bicycle paint", shapes.paint, false);
  const rest = instanced("bicycle parts", shapes.rest, true);
  const small = instanced("bicycles far away", simple(), true);
  small.castShadow = false;
  // The paint and the rest of a bicycle have the same place.
  rest.instanceMatrix = paint.instanceMatrix;

  const color = new Color();
  const packing = (mesh: InstancedMesh) =>
    createPacking(mesh, bikes, [mesh.instanceMatrix, coloured(mesh)], ({ matrix, hex }, slot) => {
      mesh.setMatrixAt(slot, matrix);
      mesh.setColorAt(slot, color.setHex(hex));
    });
  const [near, far] = [packing(paint), packing(small)];

  return {
    group,
    /** Once in each picture. */
    look(eye: Vector3, canSee: (x: number, z: number) => boolean) {
      const away = (center: Vector3) => center.distanceTo(eye);
      const inView = (center: Vector3) => away(center) < SHADOW || canSee(center.x, center.z);
      near.update({ sees: inView, reach: (center) => away(center) < NEAR });
      far.update({
        sees: inView,
        reach: (center) => away(center) >= NEAR && away(center) < FAR,
      });
      rest.count = paint.count;
      rest.visible = paint.visible;
    },
    /** This bicycle has another place now, or it is gone. */
    changed(bike: DrawnBike) {
      near.refresh([bike]);
      far.refresh([bike]);
    },
  };
}
export type BikeMesh = ReturnType<typeof createBikeMesh>;

/** Where a bicycle stands on the ground: on both of its wheels, and leaning on its stand. */
export function standingMatrix(
  { x, z, heading }: { readonly x: number; readonly z: number; readonly heading: number },
  groundAt: (x: number, z: number) => number,
  target = new Matrix4(),
): Matrix4 {
  const axle = 0.46;
  const [dx, dz] = [axle * Math.sin(heading), axle * Math.cos(heading)];
  const [front, back] = [groundAt(x + dx, z + dz), groundAt(x - dx, z - dz)];
  return target
    .makeTranslation(x, (front + back) / 2, z)
    .multiply(new Matrix4().makeRotationY(heading))
    .multiply(new Matrix4().makeRotationX(-Math.atan2(front - back, 2 * axle)));
}

/** The sphere of a bicycle for the view. */
export const sphereAt = (matrix: Matrix4): Packed => ({
  center: new Vector3(0, MIDDLE, 0).applyMatrix4(matrix),
  radius: ROUND,
});
