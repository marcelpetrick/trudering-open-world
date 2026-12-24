// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: builds the inside of a house from boxes, tubes and faces. All parts of one material go
 * into one geometry, so a whole house costs about ten draw calls. The light of the room is worked
 * into the colour of each corner while it is added.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  InterleavedBuffer,
  InterleavedBufferAttribute,
} from "three";

export type Vec = readonly [number, number, number];
/** The materials of an inside (scene.ts). */
export type Stuff =
  "plain" | "wood" | "planks" | "tile" | "cloth" | "paper" | "art" | "leaf" | "glow" | "shade";
/** Writes the light at a point of a surface with this normal: a factor for red, green and blue. */
export type Light = (
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  out: number[],
) => void;

/** Corners of faces: 3 numbers for the place, 3 for the normal, 2 for the texture, 3 for the colour. */
class Corners {
  data = new Float32Array(1 << 14);
  index = new Uint32Array(1 << 11);
  count = 0;
  indices = 0;

  /** Makes room for one more face. */
  grow() {
    if ((this.count + 4) * SIZE > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    if (this.indices + 6 > this.index.length) {
      const next = new Uint32Array(this.index.length * 2);
      next.set(this.index);
      this.index = next;
    }
  }
}
const SIZE = 11;

const FULL: Light = (_x, _y, _z, _nx, _ny, _nz, out) => {
  out[0] = out[1] = out[2] = 1;
};
const tint = new Color();
const tints = new Map<number, Vec>();
/** Linear red, green and blue of an sRGB colour. */
export function linear(colour: number): Vec {
  let known = tints.get(colour);
  if (!known) {
    tint.setHex(colour);
    known = [tint.r, tint.g, tint.b];
    tints.set(colour, known);
  }
  return known;
}

const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (v: Vec): Vec => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

export interface FaceOptions {
  readonly stuff?: Stuff;
  /** Texture places of the four corners; without them one unit is one metre. */
  readonly uv?: readonly (readonly [number, number])[];
  /** Normals of the four corners for round shapes. */
  readonly normals?: readonly Vec[];
}

const PLAIN: FaceOptions = {};
/** Below this size (m) a thing has no light of its own at each corner. */
const SMALL = 0.45;
const QUAD = [0, 1, 2, 0, 2, 3] as const;

export class Brush {
  private readonly buffers = new Map<Stuff, Corners>();
  private readonly glow = [1, 1, 1];
  /** A small thing gets the light of one point for each of its faces. */
  private quick = false;
  private origin: Vec = [0, 0, 0];
  private sin = 0;
  private cos = 1;
  private light: Light = FULL;
  private offset: readonly [number, number] = [0, 0];
  private side = 1;

  /** What follows stands at (x, y, z), turned so that its front looks along `heading`. */
  at(x: number, y: number, z: number, heading = 0): this {
    this.origin = [x, y, z];
    this.sin = Math.sin(heading);
    this.cos = Math.cos(heading);
    return this.shift(0, 0);
  }

  /** Moves the drawing inside the current frame; turned, it looks the other way. */
  shift(x: number, z: number, turned = false): this {
    this.offset = [x, z];
    this.side = turned ? -1 : 1;
    return this;
  }

  lit(light: Light = FULL): this {
    this.light = light;
    return this;
  }

  /** A face from four corners, seen from the side from which they run counterclockwise. */
  face(corners: readonly [Vec, Vec, Vec, Vec], colour: number, options: FaceOptions = PLAIN): this {
    const { stuff = "plain", uv, normals } = options;
    let buffer = this.buffers.get(stuff);
    if (!buffer) this.buffers.set(stuff, (buffer = new Corners()));
    buffer.grow();
    const [a, b, , d] = corners;
    const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [dx, dy, dz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let fx = by * dz - bz * dy;
    let fy = bz * dx - bx * dz;
    let fz = bx * dy - by * dx;
    const size = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    fx /= size;
    fy /= size;
    fz /= size;
    // Texture axes of a flat face: along its first edge, or the longer one, where the grain of
    // wood runs, and across it.
    const [ab, ad] = [bx * bx + by * by + bz * bz, dx * dx + dy * dy + dz * dz];
    const long = stuff === "wood" && ad > ab;
    const edge = Math.sqrt(long ? ad : ab) || 1;
    const [px, py, pz] = [
      (long ? dx : bx) / edge,
      (long ? dy : by) / edge,
      (long ? dz : bz) / edge,
    ];
    const [qx, qy, qz] = [fy * pz - fz * py, fz * px - fx * pz, fx * py - fy * px];
    const paint = linear(colour);
    const { data } = buffer;
    const { sin, cos, side, offset, origin, light, glow, quick } = this;
    let at = buffer.count * SIZE;
    for (let i = 0; i < 4; i++) {
      const corner = corners[i] as Vec;
      const n = normals?.[i];
      const [cx, cy, cz] = corner;
      const lx = side * cx + offset[0];
      const lz = side * cz + offset[1];
      const x = lx * cos + lz * sin + origin[0];
      const y = cy + origin[1];
      const z = lz * cos - lx * sin + origin[2];
      const [ux, ny, uz] = n ? [side * n[0], n[1], side * n[2]] : [side * fx, fy, side * fz];
      const nx = ux * cos + uz * sin;
      const nz = uz * cos - ux * sin;
      if (i === 0 || !quick) light(x, y, z, nx, ny, nz, glow);
      const place = uv?.[i];
      const [rx, ry, rz] = [cx - a[0], cy - a[1], cz - a[2]];
      data[at++] = x;
      data[at++] = y;
      data[at++] = z;
      data[at++] = nx;
      data[at++] = ny;
      data[at++] = nz;
      data[at++] = place ? place[0] : rx * px + ry * py + rz * pz;
      data[at++] = place ? place[1] : rx * qx + ry * qy + rz * qz;
      data[at++] = paint[0] * (glow[0] as number);
      data[at++] = paint[1] * (glow[1] as number);
      data[at++] = paint[2] * (glow[2] as number);
    }
    const { index, count } = buffer;
    for (const corner of QUAD) index[buffer.indices++] = count + corner;
    buffer.count += 4;
    return this;
  }

  /**
   * A box with its middle at x, its lower side at y and its back at z. With a bevel its edges are
   * round: cushions, mattresses and enamel.
   */
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    colour: number,
    stuff: Stuff = "plain",
    bevel = 0,
  ): this {
    const half: Vec = [w / 2, h / 2, d / 2];
    const centre: Vec = [x, y + h / 2, z + d / 2];
    const cut = Math.min(bevel, w / 2, h / 2, d / 2);
    this.quick = Math.max(w, h, d) < SMALL;
    /** The corner with these signs, on the face of an axis. */
    const corner = (signs: Vec, axis: number): Vec =>
      [0, 1, 2].map(
        (i) =>
          (centre[i] as number) +
          (signs[i] as number) * ((half[i] as number) - (i === axis ? 0 : cut)),
      ) as unknown as Vec;
    const axes = [0, 1, 2] as const;
    for (const axis of axes) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
      for (const sign of [1, -1]) {
        const signs = (su: number, sv: number): Vec => {
          const out = [0, 0, 0];
          out[axis] = sign;
          out[u] = su * sign;
          out[v] = sv;
          return out as unknown as Vec;
        };
        this.face(
          [
            corner(signs(-1, -1), axis),
            corner(signs(1, -1), axis),
            corner(signs(1, 1), axis),
            corner(signs(-1, 1), axis),
          ],
          colour,
          { stuff },
        );
      }
    }
    if (cut === 0) return this.done();
    const normal = (axis: number, sign: number): Vec =>
      axes.map((i) => (i === axis ? sign : 0)) as unknown as Vec;
    // The twelve edges, each between two faces.
    for (const axis of axes) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
      for (const [su, sv] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ] as const) {
        const signs = (along: number): Vec => {
          const out = [0, 0, 0];
          out[axis] = along;
          out[u] = su;
          out[v] = sv;
          return out as unknown as Vec;
        };
        const [nu, nv] = [normal(u, su), normal(v, sv)];
        const quad = [
          corner(signs(-1), u),
          corner(signs(-1), v),
          corner(signs(1), v),
          corner(signs(1), u),
        ] as const;
        const normals = [nu, nv, nv, nu];
        if (su * sv < 0)
          this.face(quad.toReversed() as unknown as [Vec, Vec, Vec, Vec], colour, {
            stuff,
            normals: normals.toReversed(),
          });
        else this.face(quad, colour, { stuff, normals });
      }
    }
    // The eight corners, as faces with two equal points.
    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        for (const sz of [1, -1]) {
          const signs: Vec = [sx, sy, sz];
          const points = axes.map((axis) => corner(signs, axis)) as [Vec, Vec, Vec];
          const normals = axes.map((axis) => normal(axis, signs[axis])) as [Vec, Vec, Vec];
          const order = sx * sy * sz > 0 ? ([0, 1, 2, 2] as const) : ([0, 2, 1, 1] as const);
          this.face(order.map((i) => points[i]) as [Vec, Vec, Vec, Vec], colour, {
            stuff,
            normals: order.map((i) => normals[i]),
          });
        }
      }
    }
    return this.done();
  }

  private done(): this {
    this.quick = false;
    return this;
  }

  /** An upright tube, cone or disc with round sides: radius r0 at the bottom, r1 at the top. */
  tube(
    x: number,
    y: number,
    z: number,
    r0: number,
    r1: number,
    h: number,
    colour: number,
    stuff: Stuff = "plain",
    sides = 14,
  ): this {
    return this.beam([x, y, z], [x, y + h, z], r0, colour, { end: r1, stuff, sides });
  }

  /** A round bar from a to b. */
  beam(
    a: Vec,
    b: Vec,
    radius: number,
    colour: number,
    options: { end?: number; stuff?: Stuff; sides?: number } = {},
  ): this {
    const { end = radius, stuff = "plain", sides = 8 } = options;
    this.quick = Math.max(radius, end) < SMALL / 6;
    const axis = unit(minus(b, a));
    const u = unit(cross(Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], axis));
    const v = cross(axis, u);
    const out = (i: number): Vec => {
      const angle = (2 * Math.PI * i) / sides;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      return [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s];
    };
    const on = (centre: Vec, r: number, n: Vec): Vec => [
      centre[0] + n[0] * r,
      centre[1] + n[1] * r,
      centre[2] + n[2] * r,
    ];
    for (let i = 0; i < sides; i++) {
      const [n0, n1] = [out(i), out(i + 1)];
      this.face([on(a, radius, n0), on(a, radius, n1), on(b, end, n1), on(b, end, n0)], colour, {
        stuff,
        normals: [n0, n1, n1, n0],
      });
      if (end > 0)
        this.face([b, on(b, end, n0), on(b, end, n1), b], colour, {
          stuff,
          normals: [axis, axis, axis, axis],
        });
      const back: Vec = [-axis[0], -axis[1], -axis[2]];
      if (radius > 0)
        this.face([a, on(a, radius, n1), on(a, radius, n0), a], colour, {
          stuff,
          normals: [back, back, back, back],
        });
    }
    return this.done();
  }

  /** One geometry for each material that was used. */
  build(): Map<Stuff, BufferGeometry> {
    return new Map(
      [...this.buffers].map(([stuff, { data, index, count, indices }]) => {
        const geometry = new BufferGeometry();
        const all = new InterleavedBuffer(data.slice(0, count * SIZE), SIZE);
        geometry.setAttribute("position", new InterleavedBufferAttribute(all, 3, 0));
        geometry.setAttribute("normal", new InterleavedBufferAttribute(all, 3, 3));
        geometry.setAttribute("uv", new InterleavedBufferAttribute(all, 2, 6));
        geometry.setAttribute("color", new InterleavedBufferAttribute(all, 3, 8));
        geometry.setIndex(new BufferAttribute(index.slice(0, indices), 1));
        return [stuff, geometry];
      }),
    );
  }
}
