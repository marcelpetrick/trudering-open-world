// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Original low-poly geometry for NPC cars and people. Every model faces +z and stands on
 * y = 0. The car geometry holds all four body shapes; a per-vertex `variant` lets the shader
 * keep only the shape of each instance, so all cars share one draw call.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { CAR_SHAPES, type CarShape } from "./carShapes";

type Vec3 = readonly [number, number, number];

interface Style {
  readonly colour: Vec3;
  readonly extra: Readonly<Record<string, number>>;
}

class Builder {
  /** Quads are cut into cells no longer than this (m); 0 keeps them whole. */
  constructor(readonly cell = 0) {}

  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly extra = new Map<string, number[]>();

  /** Adds a flat quad a-b-c-d, turned so that its normal points away from `centre`. */
  quad(corners: readonly Vec3[], centre: Vec3, style: Style) {
    const [a, b, c, d] = corners as [Vec3, Vec3, Vec3, Vec3];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    let n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const [mx, my, mz] = [
      (a[0] + c[0]) / 2 - centre[0],
      (a[1] + c[1]) / 2 - centre[1],
      (a[2] + c[2]) / 2 - centre[2],
    ];
    const outward = n[0] * mx + n[1] * my + n[2] * mz >= 0;
    const length = Math.hypot(...n) || 1;
    n = outward
      ? [n[0] / length, n[1] / length, n[2] / length]
      : [-n[0] / length, -n[1] / length, -n[2] / length];
    const span = (p: Vec3, q: Vec3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const cells = (size: number) => (this.cell > 0 ? Math.max(1, Math.ceil(size / this.cell)) : 1);
    const nu = cells(Math.max(span(a, b), span(d, c)));
    const nv = cells(Math.max(span(a, d), span(b, c)));
    const at = (u: number, v: number): Vec3 => {
      const [p, q, r, s] = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
      return [
        p * a[0] + q * b[0] + r * c[0] + s * d[0],
        p * a[1] + q * b[1] + r * c[1] + s * d[1],
        p * a[2] + q * b[2] + r * c[2] + s * d[2],
      ];
    };
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const [u0, u1, v0, v1] = [i / nu, (i + 1) / nu, j / nv, (j + 1) / nv];
        const corners = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
        this.emit(corners as [Vec3, Vec3, Vec3, Vec3], outward, n, style);
      }
    }
  }

  private emit(corners: [Vec3, Vec3, Vec3, Vec3], outward: boolean, n: Vec3, style: Style) {
    const [a, b, c, d] = corners;
    const order = outward ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const point of order) {
      this.positions.push(...point);
      this.normals.push(...n);
      this.colours.push(...style.colour);
      for (const [name, value] of Object.entries(style.extra)) {
        const values = this.extra.get(name) ?? [];
        while (values.length < this.positions.length / 3 - 1) values.push(0);
        values.push(value);
        this.extra.set(name, values);
      }
    }
  }

  /**
   * Adds a six-sided block from its bottom and top rectangles, each given as
   * [x0, x1, z0, z1] at heights y0 and y1. `faces` styles each side (or skips it).
   */
  block(
    bottom: readonly [number, number, number, number],
    y0: number,
    top: readonly [number, number, number, number],
    y1: number,
    faces: (side: "bottom" | "top" | "low x" | "high x" | "rear" | "front") => Style | undefined,
  ) {
    const corner = (r: typeof bottom, y: number, i: number): Vec3 => [
      i === 0 || i === 3 ? r[0] : r[1],
      y,
      i < 2 ? r[2] : r[3],
    ];
    const low = [0, 1, 2, 3].map((i) => corner(bottom, y0, i));
    const high = [0, 1, 2, 3].map((i) => corner(top, y1, i));
    const centre: Vec3 = [
      (bottom[0] + bottom[1] + top[0] + top[1]) / 4,
      (y0 + y1) / 2,
      (bottom[2] + bottom[3] + top[2] + top[3]) / 4,
    ];
    const sides = {
      bottom: low,
      top: high,
      "low x": [low[0], low[3], high[3], high[0]],
      "high x": [low[1], low[2], high[2], high[1]],
      rear: [low[0], low[1], high[1], high[0]],
      front: [low[3], low[2], high[2], high[3]],
    } as const;
    for (const [side, corners] of Object.entries(sides)) {
      const style = faces(side as keyof typeof sides);
      if (style) this.quad(corners as Vec3[], centre, style);
    }
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colours, 3));
    for (const [name, values] of this.extra)
      geometry.setAttribute(name, new Float32BufferAttribute(values, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Linear RGB colours of the parts that are not painted. */
const GLASS: Vec3 = [0.025, 0.035, 0.045];
const TYRE: Vec3 = [0.012, 0.012, 0.012];
const HEADLIGHT: Vec3 = [0.9, 0.85, 0.7];
const TAIL_LIGHT: Vec3 = [0.45, 0.01, 0.01];
const WHITE: Vec3 = [1, 1, 1];
/** The floor of a wreck, seen when it lies on its side or roof (REQ-039). */
const UNDERBODY: Vec3 = [0.03, 0.03, 0.03];
const WHEEL_RADIUS = 0.31;
const RIDE_HEIGHT = 0.26;

/** REQ-068: the parts of a wreck that break or come off, by their number in `piece`. */
export const lampPiece = (lamp: number) => 1 + lamp;
export const bumperPiece = (end: number) => 5 + end;
/** Height (m) of the middle of a bumper, and half of its height. */
export const BUMPER_MIDDLE = 0.39;
const BUMPER_HALF = 0.11;
/** Linear RGB of a broken lamp and of what is behind a bumper. */
export const BROKEN_LAMP: Vec3 = [0.05, 0.05, 0.055];

function addCar(builder: Builder, shape: CarShape, variant: number) {
  const paintStyle: Style = { colour: WHITE, extra: { variant, paint: 1 } };
  const fixed = (colour: Vec3): Style => ({ colour, extra: { variant, paint: 0 } });
  const halfWidth = shape.width / 2;
  const end = shape.length / 2 - 0.01;
  const bevel = 0.18;
  // Lower body with the top edges at both ends bevelled. Only a wreck (cut into cells) can
  // roll over and show its floor; the traffic cars leave it open.
  const floor = builder.cell > 0 ? fixed(UNDERBODY) : undefined;
  builder.block(
    [-halfWidth, halfWidth, -end, end],
    RIDE_HEIGHT,
    [-halfWidth, halfWidth, -end + bevel, end - bevel],
    shape.belt,
    (side) => (side === "bottom" ? floor : paintStyle),
  );
  // Pane numbers are used only by the individual wreck mesh.
  const panes = { front: 1, rear: 2, "low x": 3, "high x": 4 } as const;
  builder.block(
    [-halfWidth + 0.06, halfWidth - 0.06, shape.cabinRear, shape.cabinFront],
    shape.belt,
    [-halfWidth + 0.18, halfWidth - 0.18, shape.roofRear, shape.roofFront],
    shape.height,
    (side) => {
      if (side === "bottom") return undefined;
      if (side === "top") return paintStyle;
      return builder.cell > 0
        ? { colour: GLASS, extra: { ...fixed(GLASS).extra, pane: panes[side] } }
        : fixed(GLASS);
    },
  );
  const axle = shape.length / 2 - 0.78;
  for (const sx of [-1, 1]) {
    for (const z of [-axle, axle]) {
      // 2 cm inside the body side, so that the tyre face does not flicker against it.
      const outer = sx * (halfWidth - 0.02);
      const inner = sx * (halfWidth - 0.22);
      const x0 = Math.min(outer, inner);
      const x1 = Math.max(outer, inner);
      const ring = [x0, x1, z - WHEEL_RADIUS, z + WHEEL_RADIUS] as const;
      builder.block(ring, 0, ring, 2 * WHEEL_RADIUS, () => fixed(TYRE));
    }
    // Lamps stand 1 cm proud of the body ends.
    const x0 = Math.min(sx * (halfWidth - 0.1), sx * (halfWidth - 0.42));
    const x1 = Math.max(sx * (halfWidth - 0.1), sx * (halfWidth - 0.42));
    const y0 = shape.belt - 0.2;
    const y1 = shape.belt - 0.07;
    const front = [x0, x1, end - 0.04, shape.length / 2] as const;
    const rear = [x0, x1, -shape.length / 2, -end + 0.04] as const;
    // Only a wreck breaks its lamps (REQ-068).
    const lamp = (colour: Vec3, end: number): Style => {
      const piece = lampPiece(2 * end + (sx > 0 ? 0 : 1));
      return builder.cell > 0
        ? { colour, extra: { ...fixed(colour).extra, piece } }
        : fixed(colour);
    };
    builder.block(front, y0, front, y1, () => lamp(HEADLIGHT, 0));
    builder.block(rear, y0, rear, y1, () => lamp(TAIL_LIGHT, 1));
  }
}

/** Cell size (m) of a wreck's body, fine enough for a dent of radius 0.6 m to show. */
const DENT_CELL = 0.2;

/** Linear RGB of a hazard lamp that is off, and on. A red channel of 2 or more glows. */
export const HAZARD_OFF: Vec3 = [0.3, 0.1, 0.0];
export const HAZARD_ON: Vec3 = [4, 1.6, 0.08];

/** What broken windows show (REQ-068): six pillars, and dark seats on a dark floor. */
function addCabin(builder: Builder, shape: CarShape, variant: number) {
  const { belt, height, cabinRear, cabinFront, roofRear, roofFront } = shape;
  const halfWidth = shape.width / 2;
  const paint = { colour: WHITE, extra: { variant, paint: 1 } };
  const dark = { colour: UNDERBODY, extra: { variant, paint: 0 } };
  const rect = (x0: number, x1: number, z0: number, z1: number) =>
    [Math.min(x0, x1), Math.max(x0, x1), z0, z1] as const;
  const middle = [(cabinRear + cabinFront) / 2, (roofRear + roofFront) / 2] as const;
  for (const sx of [-1, 1]) {
    // 1 cm behind the glass, which hides them until it breaks.
    const [low, high] = [sx * (halfWidth - 0.07), sx * (halfWidth - 0.19)];
    for (const [z, top, thick] of [
      [cabinRear + 0.01, roofRear + 0.01, 0.07],
      [middle[0], middle[1], 0.07],
      [cabinFront - 0.08, roofFront - 0.08, 0.07],
    ] as const) {
      const foot = rect(low, low - sx * 0.05, z, z + thick);
      const head = rect(high, high - sx * 0.05, top, top + thick);
      builder.block(foot, belt, head, height - 0.01, () => paint);
    }
    const seat = rect(sx * 0.15, sx * 0.6, middle[0] - 0.05, middle[0] + 0.1);
    builder.block(seat, belt, seat, belt + 0.3, () => dark);
  }
  const floor = rect(-halfWidth + 0.08, halfWidth - 0.08, cabinRear + 0.03, cabinFront - 0.03);
  builder.block(floor, belt, floor, belt + 0.015, (side) => (side === "top" ? dark : undefined));
}

interface WreckTemplate {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colours: Float32Array;
  /** 1 for painted vertices. */
  readonly painted: Uint8Array;
  readonly panes: Uint8Array;
  readonly pieces: Uint8Array;
  readonly hazard: { readonly start: number; readonly count: number };
}

const wreckTemplates = new Map<number, WreckTemplate>();

function buildWreckTemplate(variant: number): WreckTemplate {
  const builder = new Builder(DENT_CELL);
  const shape = CAR_SHAPES[variant] as CarShape;
  addCar(builder, shape, variant);
  const start = builder.positions.length / 3;
  const halfWidth = shape.width / 2;
  const end = shape.length / 2 - 0.01;
  const lamp = { colour: HAZARD_OFF, extra: { variant, paint: 0 } };
  for (const sx of [-1, 1]) {
    // 1 cm proud of the body side, so that the lamp face does not flicker against it.
    const [x0, x1] = [sx * (halfWidth - 0.1), sx * (halfWidth + 0.01)].sort((a, b) => a - b) as [
      number,
      number,
    ];
    for (const [z0, z1] of [
      [end - 0.04, shape.length / 2],
      [-shape.length / 2, -end + 0.04],
    ] as const) {
      const rect = [x0, x1, z0, z1] as const;
      builder.block(rect, shape.belt - 0.2, rect, shape.belt - 0.07, () => lamp);
    }
  }
  const count = builder.positions.length / 3 - start;
  // The bumpers in the paint of the car, and the dark hole behind each one (REQ-068).
  for (const end of [0, 1]) {
    const sign = end === 0 ? 1 : -1;
    const bar = (wide: number, near: number, far: number, half: number, style: Style) => {
      const [z0, z1] = [sign * near, sign * far].sort((a, b) => a - b) as [number, number];
      const rect = [-wide, wide, z0, z1] as const;
      builder.block(rect, BUMPER_MIDDLE - half, rect, BUMPER_MIDDLE + half, () => style);
    };
    const nose = shape.length / 2;
    const hole = { colour: UNDERBODY, extra: { variant, paint: 0 } };
    bar(halfWidth - 0.05, nose - 0.05, nose, BUMPER_HALF - 0.02, hole);
    const paint = { colour: WHITE, extra: { variant, paint: 1, piece: bumperPiece(end) } };
    bar(halfWidth + 0.01, nose - 0.04, nose + 0.03, BUMPER_HALF, paint);
  }
  addCabin(builder, shape, variant);
  const numbers = (name: string) => {
    const values = builder.extra.get(name) ?? [];
    return Uint8Array.from({ length: builder.positions.length / 3 }, (_, i) => values[i] ?? 0);
  };
  return {
    positions: Float32Array.from(builder.positions),
    normals: Float32Array.from(builder.normals),
    colours: Float32Array.from(builder.colours),
    painted: Uint8Array.from(builder.extra.get("paint") ?? []),
    panes: numbers("pane"),
    pieces: numbers("piece"),
    hazard: { start, count },
  };
}

/** Builds the wreck bodies of all shapes ahead, so that a crash does not stall a frame. */
export function prepareWreckShapes(): void {
  CAR_SHAPES.forEach((_, variant) => {
    if (!wreckTemplates.has(variant)) wreckTemplates.set(variant, buildWreckTemplate(variant));
  });
}

/**
 * One car body of the given shape and paint (sRGB hex) for a wreck, cut into small cells so
 * that it can dent, with four amber hazard lamps at its corners and two bumpers. `hazard` gives
 * the lamp vertices: `count` from `start`; `pieces` numbers the lamps and bumpers.
 */
export function createWreckGeometry(variant: number, paint: number) {
  prepareWreckShapes();
  const template = wreckTemplates.get(variant) as WreckTemplate;
  const colours = template.colours.slice();
  const tint = new Color(paint);
  template.painted.forEach((flag, i) => {
    if (flag !== 1) return;
    colours[i * 3] = tint.r;
    colours[i * 3 + 1] = tint.g;
    colours[i * 3 + 2] = tint.b;
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(template.positions.slice(), 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(template.normals.slice(), 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.setAttribute("pane", new Float32BufferAttribute(template.panes, 1));
  geometry.computeBoundingSphere();
  return { geometry, hazard: template.hazard, pieces: template.pieces };
}

export function createCarGeometry(): BufferGeometry {
  const builder = new Builder();
  CAR_SHAPES.forEach((shape, variant) => addCar(builder, shape, variant));
  return builder.geometry();
}

/** Which part of a figure swings: legs about the hips, arms about the shoulders. */
export const LIMB = { body: 0, leftLeg: 1, rightLeg: 2, leftArm: 3, rightArm: 4 } as const;
/** Which colour a figure vertex takes. */
export const PART = { skin: 0, top: 1, legs: 2, shoes: 3, hair: 4 } as const;
export const HIP_HEIGHT = 0.9;
export const SHOULDER_HEIGHT = 1.4;

export function createFigureGeometry(): BufferGeometry {
  const builder = new Builder();
  const box = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    limb: number,
    part: number,
  ) => {
    const rect = [x0, x1, z0, z1] as const;
    builder.block(rect, y0, rect, y1, () => ({ colour: WHITE, extra: { limb, part } }));
  };
  for (const [side, leg, arm] of [
    [1, LIMB.leftLeg, LIMB.leftArm],
    [-1, LIMB.rightLeg, LIMB.rightArm],
  ] as const) {
    const [l0, l1] = [side * 0.03, side * 0.17].sort((a, b) => a - b) as [number, number];
    box(l0, l1, 0.08, HIP_HEIGHT, -0.08, 0.08, leg, PART.legs);
    box(l0, l1, 0, 0.08, -0.08, 0.12, leg, PART.shoes);
    const [a0, a1] = [side * 0.2, side * 0.29].sort((a, b) => a - b) as [number, number];
    box(a0, a1, 0.78, 1.42, -0.06, 0.06, arm, PART.top);
  }
  box(-0.2, 0.2, 0.88, 1.45, -0.11, 0.11, LIMB.body, PART.top);
  box(-0.1, 0.1, 1.45, 1.7, -0.11, 0.1, LIMB.body, PART.skin);
  box(-0.11, 0.11, 1.66, 1.75, -0.12, 0.11, LIMB.body, PART.hair);
  return builder.geometry();
}
