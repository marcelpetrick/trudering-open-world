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
  fawn: { hip: 0.483, neck: [0.69, 0.253], head: [0.978, 0.454] },
  wolf: { hip: 0.5, neck: [0.71, 0.34], head: [0.83, 0.53] },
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

/**
 * 23 boxes. A fawn stands on orange leaves (REQ-092), so its coat is much darker than they are, but
 * red enough not to look black in the shade. A white spot is wide enough for two pixels at 15 m.
 */
function fawn(): Part[] {
  const { hip, neck, head } = PIVOTS.fawn;
  const [coat, dark, white, cream] = [0x7d3819, 0x3a1e12, 0xfff6e8, 0xe0c49e];
  const [y, z] = head;
  const onHead = { joint: JOINT.head, pivot: [0, y, z] as const };
  return [
    { size: [0.253, 0.299, 0.632], at: [0, 0.6325, 0], colour: coat, top: 0.84 },
    // Belly and rump.
    { size: [0.262, 0.05, 0.56], at: [0, 0.5, 0], colour: cream },
    { size: [0.19, 0.22, 0.03], at: [0, 0.65, -0.315], colour: cream },
    {
      ...{ size: [0.104, 0.368, 0.138], at: [0, 0.834, 0.353], colour: coat, top: 0.8 },
      ...{ joint: JOINT.neck, pivot: [0, ...neck], tilt: [degrees(35), 0] },
    },
    {
      size: [0.15, 0.15, 0.23],
      at: [0, y + 0.035, z + 0.058],
      colour: coat,
      front: 0.72,
      ...onHead,
    },
    { size: [0.08, 0.08, 0.092], at: [0, y + 0.017, z + 0.213], colour: dark, ...onHead },
    ...legs(hip, 0.086, 0.247, [0.048, 0.048], dark),
    {
      ...{ size: [0.115, 0.15, 0.046], at: [0, 0.68, -0.342], colour: white },
      ...{ joint: JOINT.tail, pivot: [0, 0.748, -0.325] },
    },
    ...SIDES.flatMap((side): Part[] => [
      {
        ...{
          size: [0.086, 0.161, 0.035],
          colour: dark,
          top: 0.45,
          tilt: [degrees(-25), -side * degrees(40)],
        },
        ...{ at: [side * 0.115, y + 0.15, z - 0.023], joint: JOINT.ear },
        pivot: [side * 0.063, y + 0.092, z - 0.023],
      },
      {
        ...{ size: [0.023, 0.035, 0.035], at: [side * 0.063, y + 0.058, z + 0.098] },
        ...{ colour: 0x0c0806, ...onHead },
      },
      // The coat is narrower at the top, so the upper row is nearer to the middle.
      ...[-0.225, -0.08, 0.065, 0.21].map((along, i): Part => {
        const upper = i % 2;
        const [x, height] = upper ? [0.1095, 0.725] : [0.1165, 0.625];
        return { size: [0.014, 0.07, 0.075], at: [side * x, height, along], colour: white };
      }),
    ]),
  ];
}

/** 17 boxes. The pale lower half shows before the trunks, and the dark upper half before the leaves. */
function wolf(): Part[] {
  const { hip, neck, head } = PIVOTS.wolf;
  const [coat, dark, pale] = [0x9c9b97, 0x3c3d41, 0xbdb9b0];
  const [y, z] = head;
  const onHead = { joint: JOINT.head, pivot: [0, y, z] as const };
  return [
    { size: [0.24, 0.27, 0.8], at: [0, 0.625, 0], colour: coat, top: 0.84 },
    { size: [0.25, 0.14, 0.81], at: [0, 0.705, 0], colour: dark, top: 0.84 },
    // The mane.
    { size: [0.32, 0.36, 0.34], at: [0, 0.635, 0.25], colour: coat, top: 0.84 },
    { size: [0.335, 0.2, 0.355], at: [0, 0.73, 0.25], colour: dark, top: 0.84 },
    {
      ...{ size: [0.21, 0.27, 0.25], at: [0, 0.77, 0.43], colour: dark, top: 0.9 },
      ...{ joint: JOINT.neck, pivot: [0, ...neck], tilt: [degrees(58), 0] },
    },
    { size: [0.23, 0.2, 0.23], at: [0, y + 0.03, z + 0.07], colour: coat, front: 0.75, ...onHead },
    { size: [0.105, 0.1, 0.21], at: [0, y - 0.005, z + 0.27], colour: pale, ...onHead },
    { size: [0.055, 0.05, 0.05], at: [0, y + 0.025, z + 0.37], colour: 0x141414, ...onHead },
    ...legs(hip, 0.085, 0.31, [0.055, 0.06], pale),
    {
      ...{ size: [0.12, 0.13, 0.46], at: [0, 0.52, -0.5], colour: dark, front: 1.15 },
      ...{ joint: JOINT.tail, pivot: [0, 0.7, -0.38], tilt: [degrees(-62), 0] },
    },
    ...SIDES.flatMap((side): Part[] => [
      {
        ...{ size: [0.09, 0.13, 0.045], colour: dark, top: 0.2, tilt: [0, -side * degrees(10)] },
        ...{ at: [side * 0.065, y + 0.175, z + 0.02], joint: JOINT.ear },
        pivot: [side * 0.06, y + 0.115, z + 0.02],
      },
      {
        ...{ size: [0.03, 0.03, 0.03], at: [side * 0.06, y + 0.055, z + 0.18], colour: 0xd8a531 },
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
