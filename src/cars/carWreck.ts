// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A car with a mesh of its own (REQ-039, REQ-068, REQ-077): the near body of the traffic cars, with
 * points that can be moved for dents, broken lamps and glass, and parts that hang or are gone.
 */
import {
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Uint8BufferAttribute,
  type BufferAttribute,
} from "three";
import { CAR_DESIGNS, type CarDesign } from "./carDesigns";
import { STILL, carGeometry, carInstances, plateOf } from "./carFleet";
import { carForm } from "./carForms";
import { createCarMaterial } from "./carMaterial";
import { PIECE, smoothNormals } from "./carMold";

/** The material that all cars with a mesh of their own share. */
export const createOwnMaterial = () => createCarMaterial(0, true);

/** Wheels, the driver and the ground keep their shape in a crash. */
const isStiff = (piece: number) =>
  (piece >= PIECE.wheel && piece <= PIECE.driver) || piece === PIECE.ground;

export function createOwnCar(
  { id, variant, paint }: { readonly id: number; readonly variant: number; readonly paint: number },
  material: ReturnType<typeof createOwnMaterial>,
) {
  const form = carForm(variant, 0);
  const count = form.pieces.length;
  const geometry = carGeometry(0, variant);
  const wear = new Uint8BufferAttribute(new Uint8Array(count), 1, true);
  geometry.setAttribute("wear", wear);
  const instances = carInstances(geometry, 0, 1);
  const pose = { ...STILL };
  instances.look(0, variant, paint, plateOf(id));
  instances.pose(0, pose);
  const mesh = new InstancedMesh(geometry, material, 1);
  geometry.setDrawRange(0, form.index.length);
  mesh.setMatrixAt(0, new Matrix4());
  const [positions, normals] = ["position", "normal"].map((name) => {
    const attribute = geometry.getAttribute(name) as BufferAttribute;
    attribute.setUsage(DynamicDrawUsage);
    return attribute;
  }) as [BufferAttribute, BufferAttribute];
  const offsets = new Float32Array(3 * count);

  return {
    mesh,
    form,
    design: CAR_DESIGNS[variant] as CarDesign,
    /** The points without damage, and how far dents have moved each one. */
    rest: form.positions,
    offsets,
    pose,
    /** Gives it another paint (REQ-098). */
    repaint(hex: number) {
      instances.look(0, variant, hex, plateOf(id));
      instances.buffer.needsUpdate = true;
    },
    /** Shows a changed pose. */
    showPose() {
      instances.pose(0, pose);
      instances.buffer.needsUpdate = true;
    },
    /** Marks damage from 0 to 1 at the vertices that pass: dark lamps, bright cracks, folds. */
    mark(share: (vertex: number) => number | undefined) {
      for (let i = 0; i < count; i++) {
        const value = share(i);
        if (value !== undefined) wear.setX(i, value);
      }
      wear.needsUpdate = true;
    },
    /** Puts the points at their places: rest and dents, then what `bend` does to them. */
    reshape(bend: (points: Float32Array) => void) {
      const points = positions.array as Float32Array;
      form.pieces.forEach((piece, i) => {
        if (isStiff(piece)) offsets.fill(0, 3 * i, 3 * i + 3);
      });
      for (let i = 0; i < points.length; i++)
        points[i] = (form.positions[i] as number) + (offsets[i] as number);
      bend(points);
      const shades = normals.array as Float32Array;
      smoothNormals(points, form.index, form.twins, shades);
      // What has not moved keeps its exact normal.
      for (let at = 0; at < points.length; at += 3) {
        const same =
          points[at] === form.positions[at] &&
          points[at + 1] === form.positions[at + 1] &&
          points[at + 2] === form.positions[at + 2];
        if (same) shades.set(form.normals.subarray(at, at + 3), at);
      }
      positions.needsUpdate = true;
      normals.needsUpdate = true;
    },
    /** Draws only the panes that pass, and the dark ground only while the car stands on it. */
    showPanes(whole: (pane: number) => boolean, ground: boolean) {
      const index = geometry.getIndex() as BufferAttribute;
      const triangles = index.array as Uint16Array;
      let end = form.glassFrom;
      for (let t = form.glassFrom; t < form.index.length; t += 3) {
        const corner = form.index[t] as number;
        const shown =
          form.pieces[corner] === PIECE.ground ? ground : whole(form.panes[corner] as number);
        if (!shown) continue;
        triangles.set(form.index.subarray(t, t + 3), end);
        end += 3;
      }
      geometry.setDrawRange(0, end);
      index.needsUpdate = true;
    },
  };
}
export type OwnCar = ReturnType<typeof createOwnCar>;
