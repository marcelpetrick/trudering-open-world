// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-103: a vehicle of the menu for the tests of the traffic: a box of a few triangles. */
import { MeshPhysicalMaterial } from "three";
import { KIND, menuGeometry, type MenuForms } from "../../../src/cars/menuForm";

/** `triangles` tells the near form from the far one. */
const box = (triangles: number) =>
  menuGeometry(
    {
      positions: [0, 0, 0, 1, 0, 0, 0, 0, 1],
      normals: [0, 1, 0, 0, 1, 0, 0, 1, 0],
      looks: [0, 0, 0],
      index: Array.from({ length: 3 * triangles }, (_, i) => i % 3),
    },
    [{ kind: KIND.paint, piece: 0, colour: [1, 1, 1], roughness: 0.5, metalness: 0 }],
  );
export const smallForms = (): MenuForms => ({
  near: box(4),
  far: box(1),
  material: (near) => new MeshPhysicalMaterial({ name: near ? "near" : "far" }),
});
