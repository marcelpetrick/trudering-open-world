// SPDX-License-Identifier: GPL-3.0-or-later
// The mark at the next checkpoint (REQ-050): a thin beam that shows above the houses and a pointer
// at its foot. One mesh, so it costs one draw call while an errand runs.
import { ConeGeometry, CylinderGeometry, Mesh, MeshBasicMaterial } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { dimWithLight } from "../look/unlit";
import type { Spot } from "./places";

/** The colour of the errands, also on the minimap and in the HUD. */
export const ERRAND_COLOUR = 0xb45cff;
/** Metres. */
const BEAM_HEIGHT = 40;
const BEAM_RADIUS = 0.45;
const POINTER = { height: 1.6, radius: 0.9, above: 2.6 } as const;

export interface TargetMarker {
  readonly mesh: Mesh;
  /** Puts the marker on the ground at the target; undefined hides it. */
  readonly show: (target: Spot | undefined) => void;
}

/** Add the mesh to the scene before the shaders are compiled: its first show is then smooth. */
export function createTargetMarker(heightAt: (x: number, z: number) => number): TargetMarker {
  const { height, radius, above } = POINTER;
  const geometry = mergeGeometries([
    new CylinderGeometry(BEAM_RADIUS, BEAM_RADIUS, BEAM_HEIGHT, 12, 1, true).translate(
      0,
      BEAM_HEIGHT / 2,
      0,
    ),
    // The tip of the cone points down.
    new ConeGeometry(radius, height, 4).rotateX(Math.PI).translate(0, above + height / 2, 0),
  ]);
  const material = new MeshBasicMaterial({
    color: ERRAND_COLOUR,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });
  const mesh = dimWithLight(new Mesh(geometry, material));
  mesh.name = "Errand target";
  mesh.visible = false;
  return {
    mesh,
    show(target) {
      mesh.visible = target !== undefined;
      if (target) mesh.position.set(target.x, heightAt(target.x, target.z), target.z);
    },
  };
}
