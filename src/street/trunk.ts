// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: where a felled tree goes. It falls to the side of the car on which it stood, its foot
 * leaves the way of the car, and a car that touches the trunk later pushes it away. So the trunk
 * is never in the body of the car. Pure maths; breakables.ts keeps the state.
 */
import { boxContact, type Box } from "../cars/collision";
import { LYING, type PointXZ, type PostState } from "./posts";

/** The outline of the vehicle that must stay free of trunks (m). */
export interface Hull {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly length: number;
  readonly width: number;
  /** Its height (m) above the ground while it is in the air (REQ-067). */
  readonly flight?: { readonly above: number } | undefined;
}

/** A tree on its way down or on the ground. */
export interface Trunk {
  /** The stump, and how far the foot has moved away from it. */
  readonly x: number;
  readonly z: number;
  readonly shift?: PointXZ;
  readonly height: number;
  /** Half the thickness of the trunk. */
  readonly lift: number;
  /** Angle from the vertical at which it lies (rad). */
  readonly lying?: number;
  readonly state: Pick<PostState, "tilt" | "toward">;
}

/** The way the foot still has to go to the side, and how fast (m, m/s). */
export interface Aside {
  readonly toward: PointXZ;
  readonly room: number;
  readonly rate: number;
}

/** A tree falls this far (rad) off the way of the car: in its middle, and at most at its edge. */
const LEAST_ANGLE = (50 * Math.PI) / 180;
const MOST_ANGLE = (70 * Math.PI) / 180;
/** Room between the car and the foot of the trunk (m), and the least speed of the foot (m/s). */
const MARGIN = 0.1;
const LEAST_RATE = 3;
/** The traffic minds the trunk up to this share of the height; the crown is no obstacle. */
const STEM_SHARE = 0.65;
/** The car pushes the trunk up to this share of the height; above it are only twigs. */
const PUSH_SHARE = 0.8;
/** Higher than this (m) the trunk is above every vehicle. */
const OVERHEAD = 2.2;
/** The traffic brakes for a circle around each piece of the trunk, so the pieces are short (m). */
const PIECE = 2;
/** A little more than touching, so that rounding does not make the next contact. */
const SLOP = 1e-6;

/** Turns a unit direction by `angle` to the left (as the heading: from +z towards +x). */
function turned([x, z]: PointXZ, angle: number): PointXZ {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  return [x * cos + z * sin, z * cos - x * sin];
}

/**
 * Where a tree falls that stands `offset` metres to the left of the middle of the car, and the way
 * of its foot out of the track. One right in the middle falls to the left.
 */
export function fallAside(
  travel: PointXZ,
  offset: number,
  { width, speed }: { readonly width: number; readonly speed: number },
  lift: number,
): { toward: PointXZ; aside: Aside } {
  const side = offset < 0 ? -1 : 1;
  const share = Math.min(1, Math.abs(offset) / (width / 2));
  const angle = side * (LEAST_ANGLE + (MOST_ANGLE - LEAST_ANGLE) * share);
  return {
    toward: turned(travel, angle),
    aside: {
      toward: turned(travel, (side * Math.PI) / 2),
      room: Math.max(0, width / 2 + lift + MARGIN - Math.abs(offset)),
      rate: Math.max(LEAST_RATE, speed),
    },
  };
}

/** A stretch of the trunk seen from above, from `from` to `to` metres along the tree. */
function stemBox(trunk: Trunk, from: number, to: number): Box {
  const { x, z, shift = [0, 0], lift, lying = LYING, state } = trunk;
  const [tx, tz] = state.toward;
  const flat = Math.sin((state.tilt / LYING) * lying);
  const middle = ((from + to) / 2) * flat;
  return {
    x: x + shift[0] + tx * middle,
    z: z + shift[1] + tz * middle,
    heading: Math.atan2(tx, tz),
    halfLength: ((to - from) / 2) * flat,
    halfWidth: lift,
  };
}

/**
 * False where the trunk cannot touch the hull, at whatever angle it stands, not even after the hull
 * has moved by `way` metres: a quick test before pushedOut. Around its foot the trunk needs the
 * length that a car can push and its round end.
 */
export function mayTouch({ x, z, shift, height, lift }: Trunk, hull: Hull, way = 0): boolean {
  const reach = PUSH_SHARE * height + 2 * lift + (hull.length + hull.width) / 2 + way;
  const dx = x + (shift?.[0] ?? 0) - hull.x;
  const dz = z + (shift?.[1] ?? 0) - hull.z;
  return dx * dx + dz * dz <= reach * reach;
}

/** How far the foot must move so that the trunk leaves the hull; undefined when it is clear. */
export function pushedOut(trunk: Trunk, hull: Hull): PointXZ | undefined {
  const { height, lift, lying = LYING, state } = trunk;
  const up = Math.cos((state.tilt / LYING) * lying);
  const stem = PUSH_SHARE * height;
  const low = up > 0 ? Math.min(stem, Math.max(0, OVERHEAD - lift) / up) : stem;
  const box = stemBox(trunk, 0, low);
  const round = { ...box, halfLength: box.halfLength + lift };
  const contact = boxContact(round, {
    ...hull,
    halfLength: hull.length / 2,
    halfWidth: hull.width / 2,
  });
  if (!contact) return undefined;
  const way = contact.depth + SLOP;
  return [contact.nx * way, contact.nz * way];
}

/** The trunk of a tree on the ground as short boxes, for the traffic. */
export function stemPieces(trunk: Trunk): Box[] {
  const stem = STEM_SHARE * trunk.height;
  const count = Math.ceil(stem / PIECE);
  return Array.from({ length: count }, (_, i) =>
    stemBox(trunk, (i * stem) / count, ((i + 1) * stem) / count),
  );
}

/** The places that must be out of view before the tree may go: its foot, its middle and its top. */
export function outline(trunk: Trunk): PointXZ[] {
  return [0, 0.5, 1].map((share) => {
    const { x, z } = stemBox(trunk, share * trunk.height, share * trunk.height);
    return [x, z];
  });
}
