// SPDX-License-Identifier: GPL-3.0-or-later
// Box-shaped houses in the vertex format of buildings.glb, for the tests of REQ-059.
import { BufferGeometry, Float32BufferAttribute, Mesh } from "three";

/** The walls of a box of w x d metres, as the pipeline packs them: seen from outside, u runs right. */
export function box(id: number, x: number, z: number, w: number, d: number, height: number) {
  const corners = [
    [x, z],
    [x, z + d],
    [x + w, z + d],
    [x + w, z],
  ] as const;
  const [position, uv, building, wall, index]: number[][] = [[], [], [], [], []];
  corners.forEach(([ax, az], side) => {
    const [bx, bz] = corners[(side + 1) % 4] as (typeof corners)[number];
    const length = Math.hypot(bx - ax, bz - az);
    const first = (position as number[]).length / 3;
    position?.push(ax, 5, az, bx, 5, bz, bx, 5 + height, bz, ax, 5 + height, az);
    uv?.push(0, 0, length, 0, length, height, 0, height);
    building?.push(id, id, id, id);
    wall?.push(side, side, side, side);
    index?.push(first, first + 1, first + 2, first, first + 2, first + 3);
  });
  return { position, uv, building, wall, index };
}

/** The boxes as one indexed wall mesh of format 2. */
export function walls(...boxes: ReturnType<typeof box>[]) {
  const geometry = new BufferGeometry();
  const all = (name: "position" | "uv" | "building" | "wall") =>
    boxes.flatMap((part) => part[name] as number[]);
  geometry.setAttribute("position", new Float32BufferAttribute(all("position"), 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(all("uv"), 2));
  geometry.setAttribute("_building", new Float32BufferAttribute(all("building"), 1));
  geometry.setAttribute("_wall", new Float32BufferAttribute(all("wall"), 1));
  geometry.setIndex(boxes.flatMap(({ index }, i) => (index as number[]).map((at) => at + 16 * i)));
  return new Mesh(geometry);
}
