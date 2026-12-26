// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: what lies on the road for a while after a crash: bumpers, hub caps and crumbs of glass,
 * and after a very hard one wheels and doors (REQ-082).
 * One instanced mesh, so one draw call at most. The parts fly by the rules of src/fx/debris.ts.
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
import { createRng } from "./rng";
import type { Loose } from "./wrecks";

/** At most so many parts; a new one takes the place of the oldest. */
export const MOST_PARTS = 160;
/** They lie for this long (s), and shrink away in the last SHRINK s. */
export const LIE_SECONDS = 40;
const SHRINK = 1;
/** Crumbs of one lamp or window. */
export const CRUMBS = 12;
/** Sizes in m: thickness and height of a bumper, width and thickness of a cap, a crumb. */
const BUMPER = [0.09, 0.2] as const;
const CAP = [0.38, 0.035] as const;
const CRUMB = 0.05;
/** Width of a wheel; width and thickness of a door. */
const WHEEL = 0.2;
const DOOR = [0.62, 0.06] as const;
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

interface Part {
  motion: Debris;
  age: number;
  /** It moved in this step, or came to rest in it. */
  moved: boolean;
  readonly flat: Quaternion;
  readonly size: Vector3;
  /** So high (m) its middle is when it lies. */
  readonly lies: number;
}

/** A thin part lies with its middle so high (m). */
const LIES = 0.03;

const UP = new Vector3(0, 1, 0);
const LENGTHWAYS = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
const TUMBLE = new Vector3(1, 0.3, 0.5).normalize();

export function createLooseParts(parent: Object3D, groundAt: GroundHeight) {
  const { next: random } = createRng(68);
  const mesh = new InstancedMesh(
    new CylinderGeometry(0.5, 0.5, 1, 8),
    new MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 }),
    MOST_PARTS,
  );
  mesh.name = "NPC loose parts";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.receiveShadow = true;
  // The parts lie anywhere, so the bounds of the mesh are never right.
  mesh.frustumCulled = false;
  parent.add(mesh);
  let parts: (Part & { readonly colour: Color })[] = [];
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const place = new Vector3();
  const size = new Vector3();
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
      size.copy(part.size).multiplyScalar(Math.min(1, left / SHRINK));
      mesh.setMatrixAt(i, matrix.compose(place.set(x, y, z), turn, size));
      uploadSlots(mesh.instanceMatrix, i);
      if (!all) return;
      mesh.setColorAt(i, part.colour);
    });
    mesh.count = parts.length;
    if (all && mesh.instanceColor) uploadSlots(mesh.instanceColor, 0, parts.length);
  }

  function add(
    { x, y, z, heading }: Loose,
    velocity: { readonly vx: number; readonly vz: number },
    dimensions: readonly [number, number, number],
    colour: number,
    lengthways = false,
  ) {
    const flat = new Quaternion().setFromAxisAngle(UP, heading + (random() - 0.5) * 0.9);
    if (lengthways) flat.multiply(LENGTHWAYS);
    parts.push({
      age: 0,
      moved: true,
      flat,
      size: new Vector3(...dimensions),
      lies: Math.max(LIES, lengthways ? 0 : dimensions[1] / 2),
      colour: new Color(colour),
      motion: {
        ...{ x, y, z, angle: 0, spin: 5 + 5 * random() },
        vx: velocity.vx * ALONG + (random() - 0.5) * SPREAD,
        vy: HOP * (0.5 + random()),
        vz: velocity.vz * ALONG + (random() - 0.5) * SPREAD,
      },
    });
  }

  return {
    mesh,
    get count() {
      return parts.length;
    },
    /** Something comes off a car that moves with this velocity (m/s), in this paint (sRGB hex). */
    drop(loose: Loose, velocity: { readonly vx: number; readonly vz: number }, paint: number) {
      const { kind, length } = loose;
      if (kind === "bumper") add(loose, velocity, [BUMPER[0], length, BUMPER[1]], paint, true);
      else if (kind === "cap") add(loose, velocity, [CAP[0], CAP[1], CAP[0]], CAP_COLOUR);
      else if (kind === "wheel") add(loose, velocity, [length, WHEEL, length], TYRE_COLOUR);
      else if (kind === "door") add(loose, velocity, [...DOOR, length], paint);
      else
        for (let i = 0; i < CRUMBS; i++) {
          const grain = CRUMB * (0.5 + random());
          add(loose, velocity, [grain, grain * 0.4, grain], GLASS_COLOUR);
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
