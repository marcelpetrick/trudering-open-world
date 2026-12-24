// SPDX-License-Identifier: GPL-3.0-or-later
// Builds the skinned figure mesh: lofted tubes and shaped spheres, each vertex with a colour
// and up to two bone weights, so the skin bends smoothly over the joints.
import {
  BufferGeometry,
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
} from "three";

export type Vec3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];

/** Skin binding of a vertex: the first bone, a second bone and the weight of the second. */
export type Influence = readonly [bone: number, other: number, weight: number];

/** One cross-section of a tube. */
export interface Ring {
  /** Centre in bind-pose figure space. */
  c: Vec3;
  /** Half size along the tube's first axis, and along its second axis in front and behind. */
  a: number;
  front: number;
  back?: number;
  bones: Influence;
}

export interface TubeOptions {
  sides: number;
  /** First and second cross axis (unit vectors, at right angles to the main direction). */
  axisA: Vec3;
  axisB: Vec3;
  /** Superellipse exponent of the cross-section: 2 is an ellipse, larger is boxier. */
  exponent?: number;
  /** Close the first or the last ring with a fan to its centre. */
  capStart?: boolean;
  capEnd?: boolean;
  /** Colour of a vertex from its angle around the tube (0 = +axisB), its ring and the point. */
  color: (angle: number, ring: number, point: Vec3) => Rgb;
  /** Outward push of a vertex (m), for folds and seams. */
  push?: (angle: number, ring: number, point: Vec3) => number;
  /** Final move of a vertex, for example to flatten a sole. */
  warp?: (point: Vec3) => Vec3;
  /** Skin binding of a vertex, when it differs from its ring's. */
  bones?: (point: Vec3, ring: Ring) => Influence;
}

const normalize = (v: Vec3): Vec3 => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const difference = (a: Ring, b: Ring): Vec3 => [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]];
const isZero = (v: Vec3) => Math.hypot(v[0], v[1], v[2]) < 1e-9;

/**
 * Direction of the tube at ring k: from the ring before to the ring after. A ring folded back
 * onto the one before it (a rolled hem) takes the direction of its neighbours.
 */
export function tangentAt(rings: readonly Ring[], k: number): Vec3 {
  const prev = rings[Math.max(0, k - 1)] as Ring;
  const next = rings[Math.min(rings.length - 1, k + 1)] as Ring;
  const here = rings[k] as Ring;
  const steps = [difference(prev, next), difference(here, next), difference(prev, here)];
  return normalize(steps.find((step) => !isZero(step)) ?? [0, -1, 0]);
}

/** Signed power that keeps the sign: the superellipse profile. */
export function signedPower(value: number, exponent: number) {
  return Math.sign(value) * Math.abs(value) ** exponent;
}

export class FigureBuilder {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly skinIndex: number[] = [];
  private readonly skinWeight: number[] = [];
  private readonly indices: number[] = [];

  /** `detail` scales the sides of the large tubes and spheres; 1 is the player's figure. */
  constructor(private readonly detail = 1) {}

  /** Small parts (eyes, ears, fingers) keep their sides: they would lose their shape. */
  private sidesOf(count: number): number {
    return count <= 14 ? count : Math.round(count * this.detail);
  }

  /** Adds a vertex and returns its index. */
  vertex(p: Vec3, color: Rgb, influence: Influence): number {
    const [bone, other, weight] = influence;
    const w = Math.min(Math.max(weight, 0), 1);
    this.positions.push(p[0], p[1], p[2]);
    this.colors.push(color[0], color[1], color[2]);
    if (w === 0 || bone === other) this.skinIndex.push(bone, bone, 0, 0);
    else this.skinIndex.push(bone, other, 0, 0);
    this.skinWeight.push(bone === other ? 1 : 1 - w, bone === other ? 0 : w, 0, 0);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }

  /** Two triangles over the quad a b c d (counter-clockwise seen from outside). */
  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d);
  }

  /** A closed tube through the rings; consecutive rings are joined by quads. */
  tube(rings: readonly Ring[], options: TubeOptions): void {
    const { exponent = 2 } = options;
    const sides = this.sidesOf(options.sides);
    const power = 2 / exponent;
    const starts: number[] = [];
    rings.forEach((ring, k) => {
      const tangent = tangentAt(rings, k);
      const along = dot(options.axisA, tangent);
      let axisA = normalize([
        options.axisA[0] - along * tangent[0],
        options.axisA[1] - along * tangent[1],
        options.axisA[2] - along * tangent[2],
      ]);
      // Keep axisB = tangent x axisA (so the quads face outwards) and on the side of the given
      // axisB: a tube running the other way mirrors axisA instead.
      if (dot(cross(tangent, axisA), options.axisB) < 0) axisA = [-axisA[0], -axisA[1], -axisA[2]];
      const axisB = cross(tangent, axisA);
      starts.push(this.positions.length / 3);
      for (let s = 0; s < sides; s++) {
        const angle = (2 * Math.PI * s) / sides;
        const sa = signedPower(Math.sin(angle), power);
        const cb = signedPower(Math.cos(angle), power);
        const depth = cb >= 0 ? ring.front : (ring.back ?? ring.front);
        const flat: Vec3 = [
          ring.c[0] + axisA[0] * ring.a * sa + axisB[0] * depth * cb,
          ring.c[1] + axisA[1] * ring.a * sa + axisB[1] * depth * cb,
          ring.c[2] + axisA[2] * ring.a * sa + axisB[2] * depth * cb,
        ];
        const push = options.push?.(angle, k, flat) ?? 0;
        const out = normalize([flat[0] - ring.c[0], flat[1] - ring.c[1], flat[2] - ring.c[2]]);
        const pushed: Vec3 = [
          flat[0] + out[0] * push,
          flat[1] + out[1] * push,
          flat[2] + out[2] * push,
        ];
        const point = options.warp ? options.warp(pushed) : pushed;
        this.vertex(
          point,
          options.color(angle, k, point),
          options.bones?.(point, ring) ?? ring.bones,
        );
      }
    });
    // The angle turns from axisB towards axisA, and axisB = tangent x axisA, so these quads
    // face outwards.
    for (let k = 0; k + 1 < rings.length; k++) {
      const a = starts[k] as number;
      const b = starts[k + 1] as number;
      for (let s = 0; s < sides; s++) {
        const t = (s + 1) % sides;
        this.quad(a + s, b + s, b + t, a + t);
      }
    }
    // The first cap faces back along the tube, the last one forwards.
    const cap = (k: number, first: boolean) => {
      const ring = rings[k] as Ring;
      const start = starts[k] as number;
      const centre = this.vertex(ring.c, options.color(0, k, ring.c), ring.bones);
      for (let s = 0; s < sides; s++) {
        const t = (s + 1) % sides;
        if (first) this.triangle(centre, start + s, start + t);
        else this.triangle(centre, start + t, start + s);
      }
    };
    if (options.capStart) cap(0, true);
    if (options.capEnd) cap(rings.length - 1, false);
  }

  /**
   * A shaped sphere: rows from the top (v = 0) to the bottom (v = 1), columns around. The shape
   * maps a unit direction to a point, a colour and an influence.
   */
  sphere(
    fullColumns: number,
    fullRows: number,
    shape: (dir: Vec3, u: number, v: number) => { p: Vec3; color: Rgb; bones: Influence },
  ): void {
    const columns = this.sidesOf(fullColumns);
    const rows = this.sidesOf(fullRows);
    const top = (() => {
      const { p, color, bones } = shape([0, 1, 0], 0, 0);
      return this.vertex(p, color, bones);
    })();
    const starts: number[] = [];
    for (let r = 1; r < rows; r++) {
      const v = r / rows;
      const polar = Math.PI * v;
      starts.push(this.positions.length / 3);
      for (let c = 0; c < columns; c++) {
        const u = c / columns;
        const azimuth = 2 * Math.PI * u;
        const dir: Vec3 = [
          Math.sin(polar) * Math.sin(azimuth),
          Math.cos(polar),
          Math.sin(polar) * Math.cos(azimuth),
        ];
        const { p, color, bones } = shape(dir, u, v);
        this.vertex(p, color, bones);
      }
    }
    const bottom = (() => {
      const { p, color, bones } = shape([0, -1, 0], 0, 1);
      return this.vertex(p, color, bones);
    })();
    const first = starts[0] as number;
    const last = starts[starts.length - 1] as number;
    for (let c = 0; c < columns; c++) {
      const d = (c + 1) % columns;
      this.triangle(top, first + c, first + d);
      this.triangle(bottom, last + d, last + c);
    }
    for (let r = 0; r + 1 < starts.length; r++) {
      const a = starts[r] as number;
      const b = starts[r + 1] as number;
      for (let c = 0; c < columns; c++) {
        const d = (c + 1) % columns;
        this.quad(a + c, b + c, b + d, a + d);
      }
    }
  }

  /** The merged geometry with smooth normals. */
  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(this.skinIndex, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(this.skinWeight, 4));
    geometry.setIndex(new Uint32BufferAttribute(this.indices, 1));
    geometry.computeVertexNormals();
    return geometry;
  }
}
