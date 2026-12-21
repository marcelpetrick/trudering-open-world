// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferGeometry, Float32BufferAttribute } from "three";

export type Vec3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];
/** A box face by its outward side: local ±x (right, left), y (top, bottom) and z (front, back). */
export type BoxFace = "right" | "left" | "top" | "bottom" | "front" | "back";
/** u, v of the lower-left corner, then width and height, in texture units. */
export type UvRect = readonly [number, number, number, number];

const UP: Vec3 = [0, 1, 0];
const WHITE: Rgb = [1, 1, 1];

/** The three.js yaw (rotation.y) that turns local +z toward a heading (radians from +x to +z). */
export function yawFor(heading: number): number {
  return Math.PI / 2 - heading;
}

const add = (a: Vec3, b: Vec3, scale = 1): Vec3 => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
];

/** Collects flat-coloured parts into one indexed geometry (one draw call). */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];
  triangles = 0;

  /** Vertices added so far; a part's vertices are a contiguous range. */
  get vertexCount(): number {
    return this.positions.length / 3;
  }

  private vertex(position: Vec3, normal: Vec3, color: Rgb, uv: readonly [number, number] = [0, 0]) {
    this.positions.push(...position);
    this.normals.push(...normal);
    this.colors.push(...color);
    this.uvs.push(...uv);
  }

  private face(
    corners: readonly Vec3[],
    normal: Vec3,
    color: Rgb,
    uvs?: readonly [number, number][],
  ) {
    const first = this.positions.length / 3;
    corners.forEach((corner, i) => this.vertex(corner, normal, color, uvs?.[i]));
    this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    this.triangles += 2;
  }

  /**
   * A box around `centre`; `size` is width (local x), height and depth (local z).
   * Faces listed in `open` are left out where nobody can see them.
   */
  box(centre: Vec3, size: Vec3, yaw: number, color: Rgb, open: readonly BoxFace[] = []) {
    const x: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const z: Vec3 = [Math.sin(yaw), 0, Math.cos(yaw)];
    const half = (k: number) => (size[k] as number) / 2;
    const axes: [Vec3, number][] = [
      [x, 0],
      [UP, 1],
      [z, 2],
    ];
    // Each face: its normal axis and sign, then two in-plane axes whose cross product is the normal.
    const faces: [BoxFace, number, number, number, number][] = [
      ["right", 0, 1, 1, 2],
      ["left", 0, -1, 2, 1],
      ["top", 1, 1, 2, 0],
      ["bottom", 1, -1, 0, 2],
      ["front", 2, 1, 0, 1],
      ["back", 2, -1, 1, 0],
    ];
    for (const [name, n, sign, u, v] of faces) {
      if (open.includes(name)) continue;
      const [normalAxis, nk] = axes[n] as [Vec3, number];
      const [uAxis, uk] = axes[u] as [Vec3, number];
      const [vAxis, vk] = axes[v] as [Vec3, number];
      const middle = add(centre, normalAxis, sign * half(nk));
      const corner = (su: number, sv: number) =>
        add(add(middle, uAxis, su * half(uk)), vAxis, sv * half(vk));
      const normal: Vec3 = [normalAxis[0] * sign, normalAxis[1] * sign, normalAxis[2] * sign];
      this.face([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], normal, color);
    }
  }

  /** An open cylinder standing on `base`. */
  cylinder(base: Vec3, radius: number, height: number, color: Rgb, sides = 8) {
    const first = this.positions.length / 3;
    for (let i = 0; i <= sides; i++) {
      const angle = (i * 2 * Math.PI) / sides;
      const normal: Vec3 = [Math.cos(angle), 0, Math.sin(angle)];
      const foot = add(base, normal, radius);
      this.vertex(foot, normal, color);
      this.vertex(add(foot, UP, height), normal, color);
    }
    for (let i = 0; i < sides; i++) {
      const b = first + 2 * i;
      this.indices.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
    this.triangles += 2 * sides;
  }

  /** A textured rectangle centred on `centre` that faces `heading`. */
  quad(centre: Vec3, heading: number, [width, height]: readonly [number, number], uv: UvRect) {
    const normal: Vec3 = [Math.cos(heading), 0, Math.sin(heading)];
    // The viewer's right when looking at the face.
    const right: Vec3 = [normal[2], 0, -normal[0]];
    const corner = (sx: number, sy: number) =>
      add(add(centre, right, (sx * width) / 2), UP, (sy * height) / 2);
    const [u, v, du, dv] = uv;
    this.face([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], normal, WHITE, [
      [u, v],
      [u + du, v],
      [u + du, v + dv],
      [u, v + dv],
    ]);
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.indices);
    return geometry;
  }
}
