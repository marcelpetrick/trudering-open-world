// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The paint of the tank (REQ-058). Its model loads after the start (tankModel.ts), but the first picture
 * draws a sample of the paint, so that the tank needs no new shader when it comes (REQ-073).
 */
import {
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Color,
  type Object3D,
  type Vector3,
} from "three";
import { UNSEEN } from "../cars/carFleet";
import { addDecals, DECAL_PLACES, unfold } from "./decals";
import { block, merged } from "./parts";

/** Dust on the lower hull, soot at the back; the paint colour is multiplied by it. */
export function weather(point: Vector3, normal: Vector3, colour: Color) {
  const low = Math.max(0, Math.min(1, (1.5 - point.y) / 0.9));
  const flat = Math.max(0, normal.y) * 0.05;
  const tone = 1 - 0.32 * low - flat;
  colour.setRGB(tone, tone * (1 - 0.05 * low), tone * (1 - 0.14 * low));
}

/** Armour paint with its decals. No other thing has its shader, so the start draws a sample of it. */
export function armour() {
  const paint = new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.08,
    // The shadow uses the shaders that the red car and the traffic have compiled (REQ-073).
    shadowSide: DoubleSide,
  });
  return { paint, decals: addDecals(paint, DECAL_PLACES.tank) };
}

let sample: Group | undefined;
/**
 * REQ-073: puts a small piece of the paint, one alone and one as in the rows of wheels, deep below
 * the ground, until the returned function runs. The sample is kept, and with it its two shaders.
 */
export function rehearseTank(scene: Object3D): () => void {
  if (!sample) {
    const { paint } = armour();
    const piece = unfold(merged([block([0.1, 0.1, 0.1], [0, UNSEEN, 0])], weather));
    const row = new InstancedMesh(piece, paint, 1);
    row.setMatrixAt(0, new Matrix4());
    const parts = [new Mesh(piece, paint), row];
    for (const part of parts) Object.assign(part, { receiveShadow: true, frustumCulled: false });
    sample = new Group().add(...parts);
  }
  const group = sample;
  scene.add(group);
  return () => void scene.remove(group);
}
