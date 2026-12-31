// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: draws the bicycles that stand in the street. The few nearest ones have the shape of the
 * bicycle that the player rides (src/car/bicycle.ts), all others a simple one, and far away nothing is
 * drawn. Each shape is one instanced mesh with paint and all: at most two draw calls, however many
 * bicycles there are, and one more in the shadow map of what moves.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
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
import type { Spot } from "./cells";
import { createPacking, type Packed, type StreetVisibility } from "./packing";

/**
 * So many bicycles have their full shape at most, the nearest ones up to here (m): with their shadows
 * that is as much as the longest row had before there were so many.
 */
const FULL = { most: 4, reach: 14 } as const;
/** Up to here (m) one is drawn at all, and the list of those is made again after so many metres. */
const FAR = 140;
const LOOK_AGAIN = 10;
/** So near (m) one is drawn also behind the camera, as its shadow may be in the picture. */
const SHADOW = 8;
/** The middle of a bicycle above the ground, and a sphere round it (m). */
const MIDDLE = 0.5;
const ROUND = 1;

const TYRE = 0x1c1c1c;
const STEEL = 0x9aa0a4;
const SADDLE = 0x3a2a20;
const RACK = 0x3b4046;
/** The wicker of the full one from some metres away. */
const BASKET = 0xa87c46;
/** What is quite white here is paint: it gets the colour of the instance. */
const PAINT = 0xffffff;
const PAINTED = /* glsl */ `#include <color_vertex>
	#if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )
	if ( min( color.r, min( color.g, color.b ) ) < 0.999 ) vColor.rgb = color;
	#endif`;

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
  const colors = new Float32Array(3 * count);
  for (let i = 0; i < colors.length; i += 3) colors.set(color, i);
  return geometry.setAttribute("color", new BufferAttribute(colors, 3));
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

/**
 * The simple shape, about 350 triangles, with the outline of the full one: one that stands in a long row
 * beside a full one must not look like another kind of bicycle.
 */
function simple(): BufferGeometry {
  const at = (y: number, z: number, x = 0) => new Vector3(x, y, z);
  const box = (size: Vector3, y: number, z: number) =>
    new BoxGeometry(...size.toArray()).translate(0, y, z);
  const wheel = (z: number) =>
    new TorusGeometry(0.23, 0.02, 3, 16).rotateY(Math.PI / 2).translate(0, 0.25, z);
  /** Over the wheel, from its front over the top to its rear (radians). */
  const mudguard = (z: number, from: number, to: number) =>
    new CylinderGeometry(0.272, 0.272, 0.056, 7, 1, true, from, to - from)
      .rotateZ(Math.PI / 2)
      .translate(0, 0.25, z);
  const paint = [
    bar(at(0.25, 0.46), at(0.8, 0.27), 0.022),
    bar(at(0.61, 0.33), at(0.27, 0.02), 0.024),
    bar(at(0.71, 0.3), at(0.41, -0.05), 0.018),
    bar(at(0.27, 0.02), at(0.65, -0.158), 0.02),
    bar(at(0.27, 0.02), at(0.25, -0.46), 0.016),
    bar(at(0.58, -0.13), at(0.25, -0.46), 0.012),
    mudguard(0.46, 0.75, 3.3),
    mudguard(-0.46, 0.3, 3.35),
    // The plate at the basket.
    box(at(0.1, 0.008, 0.13), 0.8, 0.532),
  ];
  return merged(
    [
      ...[wheel(0.46), wheel(-0.46)].map((part) => tinted(part, TYRE)),
      ...paint.map((part) => tinted(part, PAINT)),
      tinted(box(at(0.22, 0.2, 0.3), 0.8, 0.42), BASKET),
      tinted(bar(at(0.78, 0.28), at(0.89, 0.24), 0.014), STEEL),
      tinted(bar(at(0.92, 0.2, -0.27), at(0.92, 0.2, 0.27), 0.013), STEEL),
      tinted(box(at(0.06, 0.24, 0.13), 0.71, -0.22), SADDLE),
      tinted(box(at(0.02, 0.34, 0.18), 0.57, -0.53), RACK),
      tinted(prop(), STEEL),
    ],
    ["position", "normal", "color"],
  );
}

/** The full shape as the model stands now. What has no colours at its corners is the paint. */
function baked(root: Object3D, without: Object3D): BufferGeometry {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const parts = [tinted(prop(), STEEL)];
  const collect = (part: Object3D) => {
    if (part === without) return;
    if (part instanceof Mesh) {
      const geometry = (part as Mesh).geometry.clone().applyMatrix4(part.matrixWorld);
      geometry.applyMatrix4(inverse);
      parts.push(geometry.hasAttribute("color") ? geometry : tinted(geometry, PAINT));
    }
    part.children.forEach(collect);
  };
  collect(root);
  return merged(parts, ["position", "normal", "color"]);
}

/** What one view shows: the few in full shape, and the others up to `FAR` (REQ-104). */
function createSights() {
  const eye = new Vector3();
  let canSee: (x: number, z: number) => boolean;
  const sees = (center: Vector3) => center.distanceTo(eye) < SHADOW || canSee(center.x, center.z);
  /** The middles of those in full shape, and where the eye was when the far ones were listed. */
  let full = new Set<Vector3>();
  const from = new Vector3(Infinity, 0, 0);
  const nobody = () => false;
  const [near, far] = [
    { sees, reach: nobody as StreetVisibility },
    { sees, reach: nobody as StreetVisibility },
  ];
  return {
    near,
    far,
    /** The eye is here now, and `around` are the middles of the bicycles near it. */
    look(to: Vector3, around: readonly Vector3[], see: typeof canSee) {
      eye.copy(to);
      canSee = see;
      const next = around
        .map((center) => ({ center, away: center.distanceTo(eye) }))
        .filter(({ away }) => away < FULL.reach)
        // Those in view come first: of the others at most a shadow is in the picture.
        .map(({ center, away }) => ({
          center,
          rank: away + (see(center.x, center.z) ? 0 : FULL.reach),
        }))
        .sort((one, other) => one.rank - other.rank)
        .slice(0, FULL.most)
        .map(({ center }) => center);
      const same = next.length === full.size && next.every((center) => full.has(center));
      if (same && from.distanceTo(eye) < LOOK_AGAIN) return;
      const shown = (full = new Set(next));
      const place = from.copy(eye).clone();
      near.reach = (center) => shown.has(center);
      far.reach = (center) => !shown.has(center) && center.distanceTo(place) < FAR;
    },
  };
}

/**
 * `root` is the model of the bicycle that the player rides, and `without` a part to leave out. `near`
 * gives the bicycles that are at most so far (m) from a place, seen from above, and maybe some more.
 */
export function createBikeMesh(
  root: Object3D,
  without: Object3D,
  bikes: readonly DrawnBike[],
  near: (spot: Spot, reach: number) => readonly DrawnBike[],
) {
  const group = new Group();
  group.name = "bicycles";
  const material = new MeshStandardMaterial({
    ...{ roughness: 0.45, metalness: 0.2, vertexColors: true },
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <color_vertex>", PAINTED);
  };
  material.customProgramCacheKey = () => "bicycles";
  const color = new Color();
  const instanced = (name: string, geometry: BufferGeometry, most: number) => {
    const mesh = new InstancedMesh(geometry, material, most);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // The packing looks at each bicycle by itself.
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    const colours = new InstancedBufferAttribute(new Float32Array(3 * most), 3);
    mesh.instanceColor = colours;
    const slots = [mesh.instanceMatrix, colours];
    const packing = createPacking(mesh, bikes, slots, ({ matrix, hex }, slot) => {
      mesh.setMatrixAt(slot, matrix);
      mesh.setColorAt(slot, color.setHex(hex));
    });
    return { mesh, packing };
  };
  const whole = instanced("bicycles near", baked(root, without), Math.min(FULL.most, bikes.length));
  const small = instanced("bicycles far away", simple(), bikes.length);
  whole.mesh.castShadow = true;
  // Before the first look none is there.
  const sights = new WeakMap<object, ReturnType<typeof createSights>>();
  const packings = [whole.packing, small.packing];
  const shaded = new Promise<void>((done) => {
    whole.mesh.onAfterShadow = () => {
      done();
    };
  });

  return {
    group,
    /** Resolves when the shadow of the full shape has been in a picture: its shader is built then. */
    shaded,
    /** Once in each picture of a view; `view` is the same object each time, such as its camera. */
    look(view: object, eye: Vector3, canSee: (x: number, z: number) => boolean) {
      let sight = sights.get(view);
      if (!sight) sights.set(view, (sight = createSights()));
      const around = near(eye, FULL.reach).map(({ center }) => center);
      sight.look(eye, around, canSee);
      whole.packing.update(sight.near);
      small.packing.update(sight.far);
      // Also with nothing in it, which draws nothing: three.js builds the shader of its shadow when the
      // mesh is first in a picture, and that must not be when the player comes to the first bicycle.
      whole.mesh.visible = true;
    },
    /** This bicycle has another place now, or it is gone. */
    changed(bike: DrawnBike) {
      for (const packing of packings) packing.refresh([bike]);
    },
  };
}
export type BikeMesh = ReturnType<typeof createBikeMesh>;

/** Where a bicycle stands on the ground: on both of its wheels, and leaning on its stand. */
export function standingMatrix(
  {
    x,
    z,
    heading,
    lean = 0,
  }: Spot & { readonly heading: number; readonly lean?: number | undefined },
  groundAt: (x: number, z: number) => number,
  target = new Matrix4(),
): Matrix4 {
  const axle = 0.46;
  const [dx, dz] = [axle * Math.sin(heading), axle * Math.cos(heading)];
  const [front, back] = [groundAt(x + dx, z + dz), groundAt(x - dx, z - dz)];
  return (
    target
      .makeTranslation(x, (front + back) / 2, z)
      .multiply(new Matrix4().makeRotationY(heading))
      .multiply(new Matrix4().makeRotationX(-Math.atan2(front - back, 2 * axle)))
      // The stand is on the left side, which is +x of the model.
      .multiply(new Matrix4().makeRotationZ(-lean))
  );
}

/** The sphere of a bicycle for the view. */
export const sphereAt = (matrix: Matrix4): Packed => ({
  center: new Vector3(0, MIDDLE, 0).applyMatrix4(matrix),
  radius: ROUND,
});
