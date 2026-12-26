// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferGeometry,
  Float32BufferAttribute,
  type BufferAttribute,
  Matrix4,
  Mesh,
  Uint8BufferAttribute,
  type Group,
  type Material,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { allAtOnce, type Steps } from "../guard/steps";
import { prepareFacadeGeometry } from "./facadeGeometry";
import { materialRole, type MaterialRole } from "./format2";
import {
  isolateShafts,
  matchShaftRoofs,
  nestedBuildings,
  readFootprints,
  shaftHosts,
  sinkPlinth,
  withoutBuildings,
  type GroundAt,
} from "./houseFit";
import { ROOF_MATERIALS, type HouseStyles } from "./houseStyle";

export interface BuildingMaterials {
  walls: Material;
  roofs: Material;
  plinths: Material;
}

const STANDING = new Matrix4();

/** The face normals of a flattened geometry, as computeVertexNormals of Three.js makes them. */
export function flatNormals({ attributes }: BufferGeometry): Float32BufferAttribute {
  const position = attributes.position as BufferAttribute;
  const places = position.array;
  const normals = new Float32Array(places.length);
  const at = (index: number) => places[index] as number;
  for (let i = 0; i < places.length; i += 9) {
    // The sides from the second corner to the third and to the first.
    const [bx, by, bz] = [at(i + 3), at(i + 4), at(i + 5)];
    const [cx, cy, cz] = [at(i + 6) - bx, at(i + 7) - by, at(i + 8) - bz];
    const [ax, ay, az] = [at(i) - bx, at(i + 1) - by, at(i + 2) - bz];
    const [x, y, z] = [cy * az - cz * ay, cz * ax - cx * az, cx * ay - cy * ax];
    const length = Math.hypot(x, y, z) || 1;
    for (let corner = i; corner < i + 9; corner += 3) {
      normals[corner] = x / length;
      normals[corner + 1] = y / length;
      normals[corner + 2] = z / length;
    }
  }
  return new Float32BufferAttribute(normals, 3);
}

/**
 * Joins the parts of one material into its first part, in the space of `scene`. The pipeline
 * splits each material at 65,535 vertices, and every part spans the whole slice, so the
 * camera cannot cull them anyway; one mesh per material saves the extra draw calls.
 */
function mergeParts(scene: Group, parts: Mesh[]): Mesh[] {
  const [first] = parts as [Mesh, ...Mesh[]];
  if (parts.length === 1) return parts;
  const toScene = new Matrix4().copy(scene.matrixWorld).invert();
  // The parts of the shipped houses stand at the origin and need no copy.
  const geometries = parts.map((part) => {
    const place = new Matrix4().multiplyMatrices(toScene, part.matrixWorld);
    return place.equals(STANDING) ? part.geometry : part.geometry.clone().applyMatrix4(place);
  });
  // mergeGeometries returns null when the attributes differ, despite its declared type.
  const merged = mergeGeometries(geometries) as BufferGeometry | null;
  // Parts with different attributes cannot share one buffer; they stay apart.
  if (!merged) return parts;
  for (const part of parts) {
    part.geometry.dispose();
    part.removeFromParent();
  }
  first.geometry = merged;
  first.position.set(0, 0, 0);
  first.quaternion.identity();
  first.scale.set(1, 1, 1);
  scene.add(first);
  first.updateMatrixWorld(true);
  return [first];
}

/** The meshes of one building part, before they are changed. */
function meshesOf(scene: Group, wanted: MaterialRole): Mesh[] {
  const found: Mesh[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const part = object as Mesh;
    if (materialRole((part.material as Material).name) === wanted) found.push(part);
  });
  return found;
}

/**
 * Prepares the format 2 building meshes: walls get their facade layout while still indexed,
 * then every part is flattened to triangles with face normals, and the parts of each
 * material are merged. The material follows the glTF material name ("Walls", "Roofs",
 * "Plinths"); other parts keep theirs. Shadows are cast by the shadow cells (D-012), so the
 * meshes only receive them.
 *
 * Buildings inside another one are left out, and shafts become plain (REQ-033, A-60). With
 * `groundAt`, the plinths, steps and doors follow the drawn ground.
 *
 * This is most of the work of the start, so it is done part by part (REQ-073).
 */
export function* lookBuildingSteps(
  scene: Group,
  materials: BuildingMaterials,
  styles: HouseStyles = {},
  groundAt?: GroundAt,
): Steps<Mesh[]> {
  scene.updateMatrixWorld(true);
  const footprints = readFootprints(meshesOf(scene, "walls"));
  const nested = nestedBuildings(footprints);
  const shafts = shaftHosts(footprints, styles);
  const fitted = isolateShafts(shafts, styles);
  matchShaftRoofs(meshesOf(scene, "roofs"), shafts);
  const steps: number[] = [];
  const byRole = new Map<MaterialRole, Mesh[]>();
  const all: Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof Mesh) all.push(object as Mesh);
  });
  for (const part of all) {
    yield;
    const role = materialRole((part.material as Material).name);
    withoutBuildings(part.geometry, nested);
    if (role === "walls") prepareFacadeGeometry(part, fitted, steps, groundAt);
    if (role === "plinths" && groundAt) sinkPlinth(part, groundAt);
    if (role === "roofs") {
      const ids = part.geometry.getAttribute("_building") as BufferAttribute | undefined;
      const count = part.geometry.getAttribute("position").count;
      const roof = new Float32Array(count);
      if (ids) {
        for (let i = 0; i < count; i++) {
          const style = fitted[ids.getX(i)];
          if (style) roof[i] = ROOF_MATERIALS[style[2]];
        }
      }
      part.geometry.setAttribute("lookRoofStyle", new Float32BufferAttribute(roof, 1));
    }
    const indexed = part.geometry;
    part.geometry = indexed.toNonIndexed();
    indexed.dispose();
    part.geometry.setAttribute("normal", flatNormals(part.geometry));
    if (role !== "unknown") part.material = materials[role];
    part.receiveShadow = true;
    byRole.set(role, [...(byRole.get(role) ?? []), part]);
  }
  yield;
  if (steps.length) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(steps, 3));
    const colors = new Uint8Array((steps.length / 3) * 4);
    for (let i = 0; i < colors.length; i += 4) colors.set([114, 105, 92, 255], i);
    geometry.setAttribute("color", new Uint8BufferAttribute(colors, 4, true));
    geometry.computeVertexNormals();
    geometry.applyMatrix4(new Matrix4().copy(scene.matrixWorld).invert());
    const stairs = new Mesh(geometry, materials.plinths);
    stairs.receiveShadow = true;
    scene.add(stairs);
    stairs.updateMatrixWorld(true);
    byRole.set("plinths", [...(byRole.get("plinths") ?? []), stairs]);
  }
  const merged: Mesh[] = [];
  for (const [role, parts] of byRole) {
    merged.push(...(role === "unknown" ? parts : mergeParts(scene, parts)));
    yield;
  }
  // three.js would measure them all in the first picture.
  for (const { geometry } of merged) {
    geometry.computeBoundingSphere();
    yield;
  }
  return merged;
}

/** The same in one go. */
export const prepareLookBuildings = (...of: Parameters<typeof lookBuildingSteps>) =>
  allAtOnce(lookBuildingSteps(...of));
