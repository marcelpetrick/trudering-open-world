// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: what lies on the road for a while after a crash: bumpers, hub caps and crumbs of glass,
 * and after a very hard one wheels, doors and lids (REQ-082).
 * One instanced mesh of a prism, so one draw call at most: a slim prism is a bar, a wide one is
 * curved sheet, and a door is made of a few. The parts fly by the rules of src/fx/debris.ts.
 */
import {
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from "three";
import { stepDebris, type Debris, type GroundHeight } from "../fx/debris";
import { uploadSlots } from "../uploadSlots";
import { createRng } from "../rng";
import type { Loose } from "./wrecks";

/** At most so many parts; a new one takes the place of the oldest. */
export const MOST_PARTS = 160;
/** They lie for this long (s), and shrink away in the last SHRINK s. */
export const LIE_SECONDS = 40;
const SHRINK = 1;
/** Crumbs of one lamp or window. */
export const CRUMBS = 12;
/** Sizes in m: width and thickness of a cap, a crumb, the width of a wheel. */
const CAP = [0.38, 0.035] as const;
const CRUMB = 0.05;
const WHEEL = 0.2;
const INNER_COLOUR = 0x141517;
const TYRE_COLOUR = 0x1b1b1d;
const CAP_COLOUR = 0xb4b8bd;
const GLASS_COLOUR = 0xd4e6ec;
/** A part takes this share of the speed of the car along, and hops up (m/s). */
const ALONG = 0.6;
const HOP = 1.6;
const SPREAD = 2.4;

/** What a hit takes off a car; it flies on with the car, in its paint (sRGB hex). */
export interface Scatter {
  readonly parts: readonly Loose[];
  readonly body: { readonly vx: number; readonly vz: number };
  readonly paint: number;
}

/**
 * A bar or a sheet of a part that lies: from one place to another one, across and ahead of the middle
 * (m), its width and thickness, how far it is above the middle, its roll (rad), and its colour if that
 * is not the paint.
 */
type Bar = readonly [
  ...from: readonly [x: number, z: number],
  ...to: readonly [x: number, z: number],
  ...size: readonly [width: number, thickness: number],
  above?: number,
  roll?: number,
  colour?: number,
];

/** The bars by the length of the part. The sheets come last: they are the last to make room. */
const BARS: Readonly<Record<"bumper" | "door" | "lid", (length: number) => readonly Bar[]>> = {
  bumper: (length) => [
    [-0.36 * length, 0, -0.5 * length, -0.2, 0.17, 0.08],
    [0.36 * length, 0, 0.5 * length, -0.2, 0.17, 0.08],
    [-0.38 * length, 0, 0.38 * length, 0, 0.2, 0.09],
  ],
  // The sill is at the low x, the roof at the high x, and the hinges are ahead.
  door: (length) => {
    const end = length / 2;
    return [
      [0, 0.03 - end, 0.45, 0.13 - end, 0.07, 0.04],
      [0.44, 0.11 - end, 0.44, end - 0.42, 0.05, 0.04],
      [0.44, end - 0.44, 0, end - 0.03, 0.05, 0.04],
      [-0.09, 0.1 - end, -0.09, 0.28 - end, 0.03, 0.04, 0.03, 0, INNER_COLOUR],
      [-0.27, 0.05 - end, -0.27, end - 0.05, 0.5, 0.05, -0.02, 0, INNER_COLOUR],
      [-0.27, -end, -0.27, end, 0.58, 0.07],
    ];
  },
  // Folded a little across its middle, narrow at the nose, with two ribs on the inner side.
  lid: (length) => [
    [-0.4 * length, -0.36, -0.06 * length, 0.34, 0.06, 0.03, -0.03, 0, INNER_COLOUR],
    [0.4 * length, -0.36, 0.06 * length, 0.34, 0.06, 0.03, -0.03, 0, INNER_COLOUR],
    [-0.37 * length, 0.38, 0.37 * length, 0.38, 0.2, 0.04, -0.03, 0.3],
    [-0.45 * length, 0.19, 0.45 * length, 0.19, 0.4, 0.05, 0, 0.12],
    [-0.5 * length, -0.18, 0.5 * length, -0.18, 0.5, 0.05, 0, -0.1],
  ],
};

/** One prism of a part: its place in the part, its turn there and its size. */
interface Piece {
  readonly place: Vector3;
  readonly own: Quaternion;
  readonly size: Vector3;
  readonly colour: number;
}

interface Part extends Piece {
  motion: Debris;
  age: number;
  /** It moved in this step, or came to rest in it. */
  moved: boolean;
  readonly flat: Quaternion;
  /** So high (m) its middle is when it lies. */
  readonly lies: number;
}

/** A thin part and a part of bars lie with their middle so high (m). */
const LIES = 0.03;
const BARS_LIE = 0.05;

const UP = new Vector3(0, 1, 0);
/** The prism stands on its y axis; so it lies along -x, with its x up. */
const LENGTHWAYS = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
const TUMBLE = new Vector3(1, 0.3, 0.5).normalize();

/** The prism of a bar. A part that lies `over` shows its other side. */
function pieceOf(
  [x0, z0, x1, z1, width, thickness, above = 0, roll = 0, colour]: Bar,
  over: number,
  paint: number,
): Piece {
  const own = new Quaternion().setFromAxisAngle(UP, Math.atan2(z1 - z0, x0 - x1));
  return {
    place: new Vector3((x0 + x1) / 2, over * above, (z0 + z1) / 2),
    own: own.multiply(LENGTHWAYS).multiply(new Quaternion().setFromAxisAngle(UP, over * roll)),
    size: new Vector3(thickness, Math.hypot(x1 - x0, z1 - z0), width),
    colour: colour ?? paint,
  };
}

/** A part that is one upright prism, as wide as it is deep. */
const upright = (width: number, height: number, colour: number): readonly Piece[] => [
  {
    ...{ place: new Vector3(), own: new Quaternion(), colour },
    size: new Vector3(width, height, width),
  },
];

export function createLooseParts(parent: Object3D, groundAt: GroundHeight) {
  const { next: random } = createRng(68);
  const mesh = new InstancedMesh(
    new CylinderGeometry(0.5, 0.5, 1, 12),
    new MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 }),
    MOST_PARTS,
  );
  mesh.name = "NPC loose parts";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  // Three.js makes another shader for a mesh with colours, so they are there before the first crash.
  mesh.setColorAt(0, new Color());
  mesh.count = 0;
  mesh.receiveShadow = true;
  // The parts lie anywhere, so the bounds of the mesh are never right.
  mesh.frustumCulled = false;
  parent.add(mesh);
  let parts: Part[] = [];
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const place = new Vector3();
  const size = new Vector3();
  const shade = new Color();
  const moving = ({ motion: { vx, vy, vz } }: Part) => vx !== 0 || vy !== 0 || vz !== 0;

  /** Writes the matrices of all parts, or of the parts that moved or shrink. */
  function draw(all: boolean) {
    parts.forEach((part, i) => {
      const left = LIE_SECONDS - part.age;
      if (!all && !part.moved && left > SHRINK) return;
      const { x, y, z, angle, spin } = part.motion;
      turn.setFromAxisAngle(TUMBLE, angle).multiply(part.flat);
      // It lies flat once it stops spinning.
      turn.slerp(part.flat, 1 - Math.min(1, spin / 2));
      const share = Math.min(1, left / SHRINK);
      size.copy(part.size).multiplyScalar(share);
      place.copy(part.place).multiplyScalar(share).applyQuaternion(turn);
      place.set(x + place.x, y + place.y, z + place.z);
      mesh.setMatrixAt(i, matrix.compose(place, turn.multiply(part.own), size));
      uploadSlots(mesh.instanceMatrix, i);
      if (!all) return;
      mesh.setColorAt(i, shade.set(part.colour));
    });
    mesh.count = parts.length;
    if (all && mesh.instanceColor) uploadSlots(mesh.instanceColor, 0, parts.length);
  }

  /** The pieces of one part start with the same motion, so they stay together. */
  function add(
    { kind, x, y, z, heading }: Loose,
    velocity: { readonly vx: number; readonly vz: number },
    lies: number,
    pieces: readonly Piece[],
  ) {
    const flat = new Quaternion().setFromAxisAngle(UP, heading + (random() - 0.5) * 0.9);
    const motion = {
      ...{ x, y, z, angle: 0, spin: 5 + 5 * random() },
      vx: velocity.vx * ALONG + (random() - 0.5) * SPREAD,
      // A lid flies up over the car.
      vy: HOP * (0.5 + random()) * (kind === "lid" ? 2 : 1),
      vz: velocity.vz * ALONG + (random() - 0.5) * SPREAD,
    };
    for (const piece of pieces) parts.push({ ...piece, age: 0, moved: true, flat, lies, motion });
  }

  return {
    mesh,
    get count() {
      return parts.length;
    },
    /** Something comes off a car that moves with this velocity (m/s), in this paint (sRGB hex). */
    drop(loose: Loose, velocity: { readonly vx: number; readonly vz: number }, paint: number) {
      const { kind, length } = loose;
      if (kind === "cap") add(loose, velocity, LIES, upright(...CAP, CAP_COLOUR));
      else if (kind === "wheel")
        add(loose, velocity, WHEEL / 2, upright(length, WHEEL, TYRE_COLOUR));
      else if (kind === "glass")
        for (let i = 0; i < CRUMBS; i++) {
          const grain = CRUMB * (0.5 + random());
          add(loose, velocity, LIES, upright(grain, grain * 0.4, GLASS_COLOUR));
        }
      else {
        const over = random() < 0.5 ? -1 : 1;
        const pieces = BARS[kind](length).map((bar) => pieceOf(bar, over, paint));
        add(loose, velocity, BARS_LIE, pieces);
      }
      parts = parts.slice(-MOST_PARTS);
      draw(true);
    },
    step(seconds: number) {
      if (parts.length === 0) return;
      for (const part of parts) {
        part.age += seconds;
        const above = (x: number, z: number) => groundAt(x, z) + part.lies;
        part.moved = moving(part);
        if (part.moved) part.motion = stepDebris(part.motion, seconds, above);
      }
      const before = parts.length;
      parts = parts.filter(({ age }) => age < LIE_SECONDS);
      draw(parts.length !== before);
    },
  };
}
