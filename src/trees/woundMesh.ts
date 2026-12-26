// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-076: the empty mesh of the wounds in the bark, and what the rest of the game knows about a
 * wound. This part is there from the start, so the first wound needs no new shader. What fills the
 * mesh (wounds.ts) loads with the first hit.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
} from "three";

/** A place on a trunk where vehicles have hit it. */
export interface TreeWound {
  /** Unit direction from the trunk to the side that was hit, in the world. */
  readonly side: readonly [x: number, z: number];
  /** Height above the ground (m). */
  readonly height: number;
  /** The damage of the hits at this place, from 0 to 1. */
  readonly damage: number;
}

/** What the drawing reads of a hurt tree (HurtTree in src/street/breakTrees.ts). */
export interface Wounds {
  readonly tree: number;
  readonly damage: number;
  readonly wounds: readonly TreeWound[];
}

/** From this damage of the whole tree on the trunk splinters, and it leans (breakTrees.ts). */
export const SPLINTERS_FROM = 0.6;
/** Most wounds that are drawn at once; the nearest ones go first. */
export const MOST_WOUNDS = 24;
/** No wound has more corners or indices than this. */
export const MOST_CORNERS = 420;
export const MOST_INDICES = 1500;
/** Width and height of the texture. */
export const FIBRE_PIXELS = 64;

export type WoundMesh = Mesh<BufferGeometry, MeshStandardMaterial & { map: DataTexture }>;

/** Room for the wounds, with nothing in it. */
export function createWoundMesh(): WoundMesh {
  const geometry = new BufferGeometry();
  const room = MOST_WOUNDS * MOST_CORNERS;
  for (const [name, size] of [
    ["position", 3],
    ["normal", 3],
    ["color", 3],
    ["uv", 2],
  ] as const) {
    const numbers = new BufferAttribute(new Float32Array(room * size), size);
    geometry.setAttribute(name, numbers.setUsage(DynamicDrawUsage));
  }
  const index = new BufferAttribute(new Uint16Array(MOST_WOUNDS * MOST_INDICES), 1);
  geometry.setIndex(index.setUsage(DynamicDrawUsage));
  geometry.setDrawRange(0, 0);
  const pixels = new Uint8Array(4 * FIBRE_PIXELS ** 2);
  const map = new DataTexture(pixels, FIBRE_PIXELS, FIBRE_PIXELS);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  const material = new MeshStandardMaterial({
    map,
    vertexColors: true,
    roughness: 0.9,
    side: DoubleSide,
  });
  const mesh = new Mesh(geometry, material) as WoundMesh;
  mesh.name = "tree wounds";
  mesh.receiveShadow = true;
  mesh.visible = false;
  // The wounds lie all around the camera, so the bounds of the mesh tell nothing.
  mesh.frustumCulled = false;
  return mesh;
}
