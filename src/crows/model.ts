// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the shape of a crow, made in code: black with a blue sheen, a strong bill, a wedge tail and
 * fingered wings. It faces +z and stands on y = 0. Each vertex of a wing has two places, spread and
 * folded, so the shader (shader.ts) opens it. All crows share one draw call.
 */
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";

type Vec3 = readonly [number, number, number];

/** What a vertex belongs to; the shader moves each part in its own way. */
export const PART = {
  body: 0,
  head: 1,
  leftWing: 2,
  rightWing: 3,
  leftLeg: 4,
  rightLeg: 5,
  shade: 6,
};

const FEATHER: Vec3 = [0.022, 0.023, 0.03];
const DARK: Vec3 = [0.013, 0.013, 0.017];
const BILL: Vec3 = [0.035, 0.035, 0.038];
const LEG: Vec3 = [0.025, 0.024, 0.024];
const EYE: Vec3 = [0.05, 0.03, 0.02];
/** Corners around the body. */
const AROUND = 12;
const UP: Vec3 = [0, 1, 0];

/** A cross-section: height and place of its middle, half its width and half its height. */
type Ring = readonly [z: number, y: number, wide: number, tall: number];

const BODY: readonly Ring[] = [
  [-0.23, 0.232, 0.006, 0.006],
  [-0.2, 0.235, 0.03, 0.018],
  [-0.13, 0.243, 0.057, 0.048],
  [-0.05, 0.258, 0.076, 0.074],
  [0.04, 0.28, 0.08, 0.084],
  [0.11, 0.31, 0.066, 0.073],
  [0.155, 0.34, 0.05, 0.056],
  [0.185, 0.362, 0.043, 0.048],
];
const HEAD: readonly Ring[] = [
  [0.1, 0.32, 0.002, 0.002],
  [0.115, 0.325, 0.03, 0.04],
  [0.145, 0.346, 0.049, 0.057],
  [0.172, 0.366, 0.0505, 0.055],
  [0.202, 0.383, 0.049, 0.049],
  [0.234, 0.391, 0.042, 0.04],
  [0.256, 0.389, 0.028, 0.029],
  [0.266, 0.386, 0.014, 0.02],
];
/** The upper edge runs in a bow down to the tip. */
const BEAK: readonly Ring[] = [
  [0.25, 0.386, 0.014, 0.021],
  [0.282, 0.384, 0.0125, 0.019],
  [0.314, 0.377, 0.009, 0.0135],
  [0.34, 0.366, 0.002, 0.004],
];

class Shape {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly colour: number[] = [];
  /** The part, and how far out on the wing (0 to 1) or how dark in the shade. */
  readonly part: number[] = [];
  readonly folded: number[] = [];
  readonly foldedNormal: number[] = [];
  readonly index: number[] = [];

  get count() {
    return this.position.length / 3;
  }

  vertex(
    at: Vec3,
    normal: Vec3,
    colour: Vec3,
    [part, out]: readonly [number, number],
    folded = at,
    foldedNormal = normal,
  ): number {
    this.position.push(...at);
    this.normal.push(...normal);
    this.colour.push(...colour);
    this.part.push(part, out);
    this.folded.push(...folded);
    this.foldedNormal.push(...foldedNormal);
    return this.count - 1;
  }

  /** Two triangles; their outside is the side of the normals. */
  quad(a: number, b: number, c: number, d: number) {
    const [p, q, r] = [a, b, c].map((index) => new Vector3().fromArray(this.position, 3 * index));
    const face = (q as Vector3).sub(p as Vector3).cross((r as Vector3).sub(p as Vector3));
    if (face.dot(new Vector3().fromArray(this.normal, 3 * a)) < 0)
      this.index.push(c, b, a, d, c, a);
    else this.index.push(a, b, c, a, c, d);
  }

  /** A closed smooth body around rings along z. */
  tube(rings: readonly Ring[], colour: Vec3, part: number) {
    const start = this.count;
    rings.forEach(([z, y, wide, tall], i) => {
      const [z0, , w0] = rings[Math.max(0, i - 1)] as Ring;
      const [z1, , w1] = rings[Math.min(rings.length - 1, i + 1)] as Ring;
      // The normal leans forward where the body gets thinner.
      const slope = (w0 - w1) / (z1 - z0);
      for (let k = 0; k < AROUND; k++) {
        const angle = (k / AROUND) * 2 * Math.PI;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const length = Math.hypot(c, s, slope);
        const normal: Vec3 = [c / length, s / length, slope / length];
        this.vertex([c * wide, y + s * tall, z], normal, colour, [part, 0]);
      }
    });
    for (let ring = 0; ring + 1 < rings.length; ring++) {
      for (let k = 0; k < AROUND; k++) {
        const [a, b] = [start + ring * AROUND + k, start + ring * AROUND + ((k + 1) % AROUND)];
        this.quad(a, b, b + AROUND, a + AROUND);
      }
    }
  }

  /** A flat strip between two lines of points. */
  strip(left: readonly Vec3[], right: readonly Vec3[], colour: Vec3, part: number, normal = UP) {
    const start = this.count;
    left.forEach((point, i) => {
      this.vertex(point, normal, colour, [part, 0]);
      this.vertex(right[i] as Vec3, normal, colour, [part, 0]);
    });
    for (let i = 0; i + 1 < left.length; i++) {
      const at = start + 2 * i;
      this.quad(at, at + 1, at + 3, at + 2);
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    const set = (name: string, values: number[], size: number) =>
      geometry.setAttribute(name, new Float32BufferAttribute(values, size));
    set("position", this.position, 3);
    set("normal", this.normal, 3);
    set("color", this.colour, 3);
    set("part", this.part, 2);
    set("folded", this.folded, 3);
    set("foldedNormal", this.foldedNormal, 3);
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** The shoulder: the wings turn around it. */
export const SHOULDER = { x: 0.055, y: 0.325 } as const;
const ARM = 0.4;
const ROWS = [0, 0.3, 0.65, 1];
const COLUMNS = [0, 0.14, 0.3, 0.46, 0.62, 0.72];
const FINGERS = 6;

/** A point of the open wing: `out` from the shoulder to the tip, `back` from edge to edge. */
function open(side: number, out: number, back: number): Vec3 {
  const lead = 0.13 + 0.055 * Math.sin(out * 2.6) - 0.05 * out * out;
  const deep = 0.215 * (1 - 0.18 * out);
  const arch = 0.022 * Math.sin(Math.PI * Math.min(1, back * 1.2)) * (1 - out);
  return [side * (SHOULDER.x + (out / 0.72) * ARM), SHOULDER.y + arch, lead - back * deep];
}

/** Half the width of the body at a place along it and at a height; 0 beside it. */
function bodySide(z: number, y: number): number {
  const next = Math.max(
    1,
    BODY.findIndex(([at]) => at > z),
  );
  const [z0, y0, w0, t0] = BODY[next - 1] as Ring;
  const [z1, y1, w1, t1] = BODY[next] as Ring;
  const share = Math.max(0, (z - z0) / (z1 - z0));
  const at = (from: number, to: number) => from + (to - from) * share;
  const up = (y - at(y0, y1)) / at(t0, t1);
  return at(w0, w1) * Math.sqrt(Math.max(0, 1 - up * up));
}

/** The same point of the folded wing: it lies close to the body, the tip over the tail. */
function fold(side: number, out: number, back: number): Vec3 {
  const along = Math.pow(out, 0.8);
  const high = 0.352 - 0.1 * along - back * 0.115 * (1 - 0.78 * along);
  // The leading edge is rounded where it comes out of the breast.
  const z = 0.13 - 0.5 * along - 0.035 * back - 0.05 * (2 * back - 1) ** 2 * (1 - along) ** 3;
  return [side * Math.max(bodySide(z, high) + 0.008, 0.052 - 0.036 * along), high, z];
}

function wing(shape: Shape, side: 1 | -1) {
  const part = side > 0 ? PART.leftWing : PART.rightWing;
  /** Out of the folded wing: its upper edge looks up, its lower edge to the side. */
  const outward = (back: number, sign: 1 | -1): Vec3 => {
    const up = 1.05 - 1.2 * back;
    return [sign * side * Math.cos(up), sign * Math.sin(up), 0];
  };
  // The faces of the arm turn over when the wing folds, those of the long feathers do not.
  const start = shape.count;
  for (const out of COLUMNS) {
    for (const back of ROWS) {
      const colour = back > 0.5 ? DARK : FEATHER;
      const at = [part, out] as const;
      shape.vertex(open(side, out, back), UP, colour, at, fold(side, out, back), outward(back, -1));
    }
  }
  for (let column = 0; column + 1 < COLUMNS.length; column++) {
    for (let row = 0; row + 1 < ROWS.length; row++) {
      const at = start + column * ROWS.length + row;
      shape.quad(at, at + 1, at + ROWS.length + 1, at + ROWS.length);
    }
  }
  // The long feathers at the tip stand apart like fingers.
  for (let finger = 0; finger < FINGERS; finger++) {
    const share = finger / (FINGERS - 1);
    const root = open(side, 0.7, 0.04 + 0.88 * share);
    const angle = 0.3 - 1.25 * share;
    const long = 0.235 - 0.05 * Math.abs(share - 0.35);
    const [dx, dz] = [side * Math.cos(angle), Math.sin(angle)];
    const lift = 0.012 * (1 - share);
    const first = shape.count;
    for (const [along, half] of [
      [-0.12, 0.022],
      [0.55, 0.02],
      [0.9, 0.012],
      [1, 0.002],
    ] as const) {
      for (const edge of [-1, 1]) {
        const reach = along * long;
        const at: Vec3 = [
          root[0] + dx * reach - dz * half * edge * side,
          root[1] + lift + 0.03 * along * along,
          root[2] + dz * reach + Math.abs(dx) * half * edge,
        ];
        const out = Math.min(1, 0.7 + 0.3 * Math.max(0, along));
        const across = 0.35 + 0.3 * share + 0.12 * edge;
        const rest = fold(side, out, across);
        shape.vertex(at, UP, DARK, [part, out], rest, outward(across, 1));
      }
    }
    for (let i = 0; i < 3; i++) {
      const at = first + 2 * i;
      shape.quad(at, at + 1, at + 3, at + 2);
    }
  }
}

/** Seven feathers; the middle ones are the longest, so the tail ends in a wedge. */
function tail(shape: Shape) {
  for (let feather = -3; feather <= 3; feather++) {
    const angle = feather * 0.085;
    const long = 0.225 - 0.017 * Math.abs(feather);
    const [dx, dz] = [Math.sin(angle), -Math.cos(angle)];
    const high = 0.24 - 0.002 * Math.abs(feather);
    const point = (along: number, half: number): Vec3 => [
      dx * along * long + half * -dz + feather * 0.006,
      high - 0.035 * along,
      -0.17 + dz * along * long + half * dx,
    ];
    const ways = [
      [0, 0.016],
      [0.7, 0.021],
      [0.94, 0.015],
      [1, 0.004],
    ] as const;
    const edge = (sign: number) => ways.map(([along, half]) => point(along, sign * half));
    shape.strip(edge(-1), edge(1), DARK, PART.body);
  }
}

function leg(shape: Shape, side: 1 | -1) {
  const part = side > 0 ? PART.leftLeg : PART.rightLeg;
  const x = side * 0.036;
  // The feathered thigh, then the thin leg: three flat sides are enough for both.
  const joints: readonly Ring[] = [
    [0.004, 0.225, 0.036, 0.036],
    [-0.006, 0.14, 0.017, 0.017],
    [0.012, 0.07, 0.0065, 0.0065],
    [0, 0.008, 0.006, 0.006],
  ];
  const start = shape.count;
  joints.forEach(([z, y, wide], i) => {
    for (let k = 0; k < 4; k++) {
      const angle = (k / 4) * 2 * Math.PI;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      shape.vertex([x + c * wide, y, z + s * wide], [c, 0, s], i < 1 ? FEATHER : LEG, [part, 0]);
    }
  });
  for (let joint = 0; joint < 3; joint++) {
    for (let k = 0; k < 4; k++) {
      const [a, b] = [start + joint * 4 + k, start + joint * 4 + ((k + 1) % 4)];
      shape.quad(a, a + 4, b + 4, b);
    }
  }
  for (const [turn, long] of [
    [-0.45, 0.055],
    [0, 0.065],
    [0.45, 0.055],
    [Math.PI, 0.04],
  ] as const) {
    const [dx, dz] = [Math.sin(turn), Math.cos(turn)];
    const at = (along: number, half: number): Vec3 => [
      x + dx * along * long + dz * half,
      0.008 - 0.004 * along,
      dz * along * long - dx * half,
    ];
    shape.strip([at(0, -0.006), at(1, -0.002)], [at(0, 0.006), at(1, 0.002)], LEG, part);
  }
}

/** A soft round shade on the ground; the shader puts it there and thins it out. */
function shade(shape: Shape) {
  const middle = shape.vertex([0, 0, -0.02], UP, [0, 0, 0], [PART.shade, 1]);
  for (let k = 0; k < 14; k++) {
    const angle = (k / 14) * 2 * Math.PI;
    shape.vertex(
      [0.17 * Math.cos(angle), 0, -0.02 + 0.3 * Math.sin(angle)],
      UP,
      [0, 0, 0],
      [PART.shade, 0],
    );
  }
  for (let k = 0; k < 14; k++) {
    shape.index.push(middle, middle + 1 + ((k + 1) % 14), middle + 1 + k);
  }
}

export function createCrowGeometry(): BufferGeometry {
  const shape = new Shape();
  shape.tube(BODY, FEATHER, PART.body);
  shape.tube(HEAD, FEATHER, PART.head);
  shape.tube(BEAK, BILL, PART.head);
  for (const side of [1, -1] as const) {
    const x = side * 0.043;
    const eye: readonly Vec3[] = [
      [x, 0.402, 0.224],
      [x + side * 0.002, 0.398, 0.232],
      [x, 0.391, 0.234],
      [x + side * 0.002, 0.391, 0.224],
    ];
    const [a, b, c, d] = eye.map((at) => shape.vertex(at, [side, 0, 0], EYE, [PART.head, 0]));
    shape.quad(a as number, b as number, c as number, d as number);
    wing(shape, side);
    leg(shape, side);
  }
  tail(shape);
  shade(shape);
  return shape.build();
}

/** A peanut in its shell: two bulges and a waist, lying along x. */
export function createPeanutGeometry(): BufferGeometry {
  const shape = new Shape();
  const shell: Vec3 = [0.6, 0.4, 0.18];
  const rings = [-1, -0.8, -0.45, 0, 0.4, 0.75, 1].map((at): Ring => {
    const bulge =
      Math.sqrt(Math.max(0, 1 - at * at)) * (0.78 + 0.22 * Math.cos(at * Math.PI * 1.9 + Math.PI));
    const thick = 0.004 + 0.0135 * bulge;
    return [at * 0.032, 0, thick, thick];
  });
  shape.tube(rings, shell, PART.body);
  return shape.build();
}
