// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-070: the crows and the peanuts in the scene: one draw call each. They cast no shadow map. */
import {
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import type { Crow } from "./crow";
import { createCrowGeometry, createPeanutGeometry } from "./model";
import { MOST_PEANUTS, type Peanut } from "./peanuts";
import { createCrowMaterial } from "./shader";

/** The shape is 0.76 m long from bill to tail; a raven has about 0.64 m. */
export const CROW_SCALE = 0.85;
/** The widest turn of the wings up and down (rad), and how far the tips lag behind. */
const BEAT = 0.75;
const LAG = 0.9;
/** The wings of a gliding crow stand up a little (rad). */
const GLIDE = 0.13;

export function createCrowMeshes(count: number) {
  const group = new Group();
  group.name = "Crows";
  const geometry = createCrowGeometry();
  const attribute = (name: string, size: number) => {
    const values = new InstancedBufferAttribute(new Float32Array(count * size), size);
    values.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, values);
    return values;
  };
  const wing = attribute("aWing", 4);
  const body = attribute("aBody", 4);
  const step = attribute("aStep", 2);
  const birds = new InstancedMesh(geometry, createCrowMaterial(), count);
  // See-through for their shade, so they come before glass and smoke.
  birds.renderOrder = -1;
  const shells = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const nuts = new InstancedMesh(createPeanutGeometry(), shells, MOST_PEANUTS);
  for (const mesh of [birds, nuts]) {
    // They are only drawn near the sports ground, and there they are on all sides.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    group.add(mesh);
  }
  nuts.visible = false;

  const matrix = new Matrix4();
  const place = new Vector3();
  const turn = new Quaternion();
  const angles = new Euler(0, 0, 0, "YXZ");
  const size = new Vector3();

  return {
    group,
    /** `lead` seconds after the last step, so that a fast screen shows an even flight. */
    update(
      crows: readonly Readonly<Crow>[],
      peanuts: readonly Readonly<Peanut>[],
      groundAt: (x: number, z: number) => number,
      lead: number,
    ) {
      crows.forEach((crow, i) => {
        const [x, y, z] = [
          crow.x + crow.vx * lead,
          crow.y + crow.vy * lead,
          crow.z + crow.vz * lead,
        ];
        turn.setFromEuler(angles.set(-crow.pitch, crow.heading, crow.roll));
        matrix.compose(place.set(x, y + crow.hopHeight, z), turn, size.setScalar(CROW_SCALE));
        birds.setMatrixAt(i, matrix);
        const beat = BEAT * crow.beat;
        const phase = crow.flap + lead * 29;
        wing.setXYZW(
          i,
          crow.spread,
          GLIDE + beat * Math.sin(phase),
          beat * 0.7 * Math.sin(phase - LAG),
          crow.tuck,
        );
        body.setXYZW(i, crow.bodyPitch, crow.headYaw, crow.headPitch, 0);
        const height = crow.mode === "ground" ? crow.hopHeight : y - groundAt(x, z);
        const swing = crow.act === "walk" && crow.mode !== "air" ? 0.5 * Math.sin(crow.stride) : 0;
        step.setXY(i, height / CROW_SCALE, swing);
      });
      birds.instanceMatrix.needsUpdate = true;
      for (const values of [wing, body, step]) values.needsUpdate = true;
      peanuts.forEach(({ x, y, z, yaw, tumble }, i) => {
        turn.setFromEuler(angles.set(tumble, yaw, tumble * 0.7));
        nuts.setMatrixAt(i, matrix.compose(place.set(x, y, z), turn, size.setScalar(1)));
      });
      nuts.count = peanuts.length;
      nuts.visible = peanuts.length > 0;
      nuts.instanceMatrix.needsUpdate = true;
    },
  };
}
