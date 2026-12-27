// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: the shapes of the fawn and the wolf, made of boxes in code. Both are in one geometry, look
 * along +z and stand on y = 0. Each corner knows its animal, its part and where that part turns.
 */
import { BoxGeometry, BufferAttribute, type BufferGeometry, Color } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Vec3 = readonly [number, number, number];

/** The value of `beast` of each corner and of `beastKind` of each animal. */
export const KIND = { fawn: 0, wolf: 1 } as const;
/** The part of a corner. The ears turn with the head, and the head with the neck. */
export const JOINT = {
  ...{ body: 0, frontLeft: 1, frontRight: 2, hindLeft: 3, hindRight: 4 },
  ...{ tail: 5, neck: 6, head: 7, ear: 8 },
} as const;
/** Height of the hips, and height and place (y, z) where neck and head turn (m). */
export const PIVOTS = {
  fawn: { hip: 0.42, neck: [0.6, 0.22], head: [0.85, 0.395] },
  wolf: { hip: 0.45, neck: [0.68, 0.36], head: [0.75, 0.55] },
} as const;

interface Part {
  /** Width, height and length (m), and the middle. */
  readonly size: Vec3;
  readonly at: Vec3;
  readonly colour: number;
  readonly joint?: number;
  readonly pivot?: Vec3;
  /** Turns about x and z (rad) before it goes to its place. */
  readonly tilt?: readonly [number, number];
  /** The width and length of the upper end, as a share of the lower one. */
  readonly top?: number;
  /** The width and height of the front end, as a share of the rear one. */
  readonly front?: number;
}

function box(kind: keyof typeof KIND, part: Part): BufferGeometry {
  const { size, at, colour, joint = JOINT.body, pivot = at, tilt = [0, 0] } = part;
  const { top = 1, front = 1 } = part;
  const geometry = new BoxGeometry(...size);
  geometry.deleteAttribute("uv");
  const place = geometry.getAttribute("position");
  const count = place.count;
  for (let i = 0; i < count; i++) {
    const [up, ahead] = [place.getY(i) > 0 ? top : 1, place.getZ(i) > 0 ? front : 1];
    place.setXYZ(i, place.getX(i) * up * ahead, place.getY(i) * ahead, place.getZ(i) * up);
  }
  geometry.computeVertexNormals();
  geometry
    .rotateX(tilt[0])
    .rotateZ(tilt[1])
    .translate(...at);
  const fill = (name: string, values: readonly number[]) => {
    const all = Float32Array.from({ length: count * values.length }, (_, i) =>
      Number(values[i % values.length]),
    );
    geometry.setAttribute(name, new BufferAttribute(all, values.length));
  };
  fill("color", new Color(colour).toArray());
  fill("beast", [KIND[kind]]);
  fill("joint", [joint]);
  fill("pivot", pivot);
  return geometry;
}

const SIDES = [1, -1] as const;
/** Each leg: its part, its side and its end. */
const LEGS = [
  [JOINT.frontLeft, 1, 1],
  [JOINT.frontRight, -1, 1],
  [JOINT.hindLeft, 1, -1],
  [JOINT.hindRight, -1, -1],
] as const;
/** The upper end of a leg is inside the body, so no gap opens when it swings (m). */
const INSIDE = 0.05;

function legs(hip: number, x: number, z: number, size: readonly [number, number], colour: number) {
  const height = hip + INSIDE;
  return LEGS.map(([joint, side, end]): Part => ({
    ...{ joint, colour, top: 1.5, size: [size[0], height, size[1]] },
    ...{ at: [side * x, height / 2, end * z], pivot: [side * x, hip, end * z] },
  }));
}

const degrees = (angle: number) => (angle * Math.PI) / 180;

/** 21 boxes. */
function fawn(): Part[] {
  const { hip, neck, head } = PIVOTS.fawn;
  const [coat, white] = [0xb5713a, 0xfff6e8];
  const [y, z] = head;
  const onHead = { joint: JOINT.head, pivot: [0, y, z] as const };
  return [
    { size: [0.22, 0.26, 0.55], at: [0, 0.55, 0], colour: coat, top: 0.84 },
    {
      ...{ size: [0.09, 0.32, 0.12], at: [0, 0.725, 0.307], colour: coat, top: 0.8 },
      ...{ joint: JOINT.neck, pivot: [0, ...neck], tilt: [degrees(35), 0] },
    },
    { size: [0.13, 0.13, 0.2], at: [0, y + 0.03, z + 0.05], colour: coat, front: 0.72, ...onHead },
    { size: [0.07, 0.07, 0.08], at: [0, y + 0.015, z + 0.185], colour: 0x6b4a33, ...onHead },
    ...legs(hip, 0.075, 0.215, [0.042, 0.042], 0x9c5f30),
    {
      ...{ size: [0.1, 0.13, 0.04], at: [0, 0.59, -0.29], colour: white },
      ...{ joint: JOINT.tail, pivot: [0, 0.65, -0.275] },
    },
    ...SIDES.flatMap((side): Part[] => [
      {
        ...{
          size: [0.075, 0.14, 0.03],
          colour: coat,
          top: 0.45,
          tilt: [degrees(-25), -side * degrees(40)],
        },
        ...{ at: [side * 0.1, y + 0.13, z - 0.02], joint: JOINT.ear },
        pivot: [side * 0.055, y + 0.08, z - 0.02],
      },
      {
        ...{ size: [0.02, 0.03, 0.03], at: [side * 0.055, y + 0.05, z + 0.085], colour: 0x1c1410 },
        ...onHead,
      },
      // The coat is narrower at the top, so the upper row is nearer to the middle.
      ...[-0.19, -0.07, 0.05, 0.17].map((along, i): Part => {
        const upper = i % 2;
        const [x, height] = upper ? [0.0965, 0.645] : [0.101, 0.59];
        return { size: [0.012, 0.035, 0.035], at: [side * x, height, along], colour: white };
      }),
    ]),
  ];
}

/** 15 boxes. */
function wolf(): Part[] {
  const { hip, neck, head } = PIVOTS.wolf;
  const [coat, dark] = [0x6d7074, 0x595c61];
  const [y, z] = head;
  const onHead = { joint: JOINT.head, pivot: [0, y, z] as const };
  return [
    { size: [0.26, 0.3, 0.8], at: [0, 0.6, 0], colour: coat, top: 0.84 },
    { size: [0.32, 0.36, 0.34], at: [0, 0.61, 0.25], colour: dark, top: 0.8 },
    {
      ...{ size: [0.18, 0.24, 0.22], at: [0, 0.715, 0.455], colour: coat },
      ...{ joint: JOINT.neck, pivot: [0, ...neck], tilt: [degrees(70), 0] },
    },
    { size: [0.2, 0.2, 0.24], at: [0, y + 0.02, z + 0.08], colour: coat, front: 0.75, ...onHead },
    { size: [0.1, 0.1, 0.18], at: [0, y - 0.015, z + 0.28], colour: 0xa8aaac, ...onHead },
    { size: [0.05, 0.05, 0.05], at: [0, y + 0.02, z + 0.365], colour: 0x222222, ...onHead },
    ...legs(hip, 0.085, 0.31, [0.06, 0.065], 0x85878a),
    {
      ...{ size: [0.11, 0.11, 0.45], at: [0, 0.54, -0.52], colour: dark, front: 1.2 },
      ...{ joint: JOINT.tail, pivot: [0, 0.7, -0.38], tilt: [degrees(-50), 0] },
    },
    ...SIDES.flatMap((side): Part[] => [
      {
        ...{ size: [0.08, 0.11, 0.04], colour: coat, top: 0.2, tilt: [0, -side * degrees(10)] },
        ...{ at: [side * 0.065, y + 0.165, z + 0.02], joint: JOINT.ear },
        pivot: [side * 0.06, y + 0.11, z + 0.02],
      },
      {
        ...{ size: [0.03, 0.03, 0.03], at: [side * 0.055, y + 0.045, z + 0.19], colour: 0xd8a531 },
        ...onHead,
      },
    ]),
  ];
}

export function createAnimalGeometry(): BufferGeometry {
  const boxes = [
    ...fawn().map((part) => box("fawn", part)),
    ...wolf().map((part) => box("wolf", part)),
  ];
  const geometry = mergeGeometries(boxes);
  for (const one of boxes) one.dispose();
  return geometry;
}
