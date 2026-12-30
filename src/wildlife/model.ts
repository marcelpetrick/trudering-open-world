// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: all fawns and wolves in one instanced mesh, so in one draw call. They cast no shadow into
 * the shadow map, as the people. The shape is in shape.ts, the poses are in poses.ts. forest.ts loads it
 * after the start of the game.
 */
import {
  DynamicDrawUsage,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
} from "three";
import { packInstances, type SphereTest } from "../cars/instances";
import { uploadSlots } from "../uploadSlots";
import { limbsOf, type AnimalKind, type Gait } from "./poses";
import { patchAnimalShader } from "./shader";
import { KIND, createAnimalGeometry } from "./shape";

export interface AnimalView {
  readonly kind: AnimalKind;
  /** Its place on the ground (m). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  /** Its place in its step (rad): keep one per animal, and take it on with `nextPhase`. */
  readonly phase: number;
  /** From `gaitOf`, or from `mixGaits` while it goes over from one pose to another. */
  readonly gait: Gait;
}

/** Animals farther than this from the camera are not drawn (m), as the people. */
const DRAW_DISTANCE = 250;
/** Round the middle of an animal, with a bound and the length of a wolf (m). */
const RADIUS = 1.5;

function createMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  material.onBeforeCompile = patchAnimalShader;
  material.customProgramCacheKey = () => "wild animals";
  return material;
}

/** A mesh with room for `most` animals. */
export function createAnimalMesh(most: number) {
  const geometry = createAnimalGeometry();
  const attribute = (name: string, size: number) => {
    const values = new InstancedBufferAttribute(new Float32Array(most * size), size);
    values.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, values);
    return values;
  };
  const kinds = attribute("beastKind", 1);
  const legs = attribute("beastLegs", 4);
  /** Neck, head, ears and tail. */
  const heads = attribute("beastHead", 4);
  const mesh = new InstancedMesh(geometry, createMaterial(), most);
  mesh.name = "Wild animals";
  mesh.count = 0;
  mesh.visible = false;
  // `update` tests each animal, and they move.
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const buffers = [mesh.instanceMatrix, kinds, legs, heads];

  const matrix = new Matrix4();
  const turn = new Euler(0, 0, 0, "YXZ");

  /** Draws the first `most` of these, as far as one of the eyes sees them; without a `frustum` on all sides. */
  function update(
    animals: readonly AnimalView[],
    eyes: readonly { readonly x: number; readonly z: number }[],
    frustum?: SphereTest,
  ) {
    mesh.count = packInstances(
      animals
        .slice(0, most)
        .filter(({ x, z }) =>
          eyes.some((eye) => Math.hypot(x - eye.x, z - eye.z) <= DRAW_DISTANCE),
        ),
      ...([{ x: 0, z: 0 }, frustum, Infinity, RADIUS] as const),
      ({ kind, x, y, z, heading, phase, gait }, slot) => {
        const limbs = limbsOf(kind, phase, gait);
        matrix.makeRotationFromEuler(turn.set(limbs.lean, heading, 0));
        mesh.setMatrixAt(slot, matrix.setPosition(x, y + limbs.height, z));
        kinds.setX(slot, KIND[kind]);
        legs.setXYZW(slot, ...limbs.legs);
        heads.setXYZW(slot, limbs.neck, limbs.head, limbs.ear, limbs.tail);
      },
    );
    mesh.visible = mesh.count > 0;
    for (const buffer of buffers) uploadSlots(buffer, 0, mesh.count);
  }

  return { mesh, update };
}
