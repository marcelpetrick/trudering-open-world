// SPDX-License-Identifier: GPL-3.0-or-later
// Small houses in the vertex format of buildings.glb, for the tests of REQ-033.
import { BufferGeometry, Float32BufferAttribute, Mesh } from "three";

type Corner = readonly [x: number, z: number];

/**
 * The walls of a house over rings of corners, as the pipeline packs them: seen from outside, u runs
 * right. The ring round the house runs from x 0, z 0 over x 0, z 1; a courtyard runs the other way.
 */
export function house(id: number, height: number, ...rings: (readonly Corner[])[]) {
  const position: number[] = [];
  const uv: number[] = [];
  const building: number[] = [];
  const wall: number[] = [];
  const index: number[] = [];
  for (const corners of rings) {
    corners.forEach(([ax, az], side) => {
      const [bx, bz] = corners[(side + 1) % corners.length] as Corner;
      const length = Math.hypot(bx - ax, bz - az);
      const first = position.length / 3;
      position.push(ax, 5, az, bx, 5, bz, bx, 5 + height, bz, ax, 5 + height, az);
      uv.push(0, 0, length, 0, length, height, 0, height);
      building.push(id, id, id, id);
      wall.push(...Array<number>(4).fill(first / 4));
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    });
  }
  return { position, uv, building, wall, index };
}

/** The walls of a box of w x d metres. */
export const box = (id: number, x: number, z: number, w: number, d: number, height: number) =>
  house(id, height, [
    [x, z],
    [x, z + d],
    [x + w, z + d],
    [x + w, z],
  ]);

/** The houses as one indexed wall mesh of format 2. */
export function walls(...houses: ReturnType<typeof house>[]) {
  const geometry = new BufferGeometry();
  const all = (name: "position" | "uv" | "building" | "wall") =>
    houses.flatMap((part) => part[name]);
  geometry.setAttribute("position", new Float32BufferAttribute(all("position"), 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(all("uv"), 2));
  geometry.setAttribute("_building", new Float32BufferAttribute(all("building"), 1));
  geometry.setAttribute("_wall", new Float32BufferAttribute(all("wall"), 1));
  let first = 0;
  const index = houses.flatMap((part) => {
    const shifted = part.index.map((at) => at + first);
    first += part.building.length;
    return shifted;
  });
  geometry.setIndex(index);
  return new Mesh(geometry);
}
