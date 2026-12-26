// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the fences and hedges as straight pieces, and the opening that a car tears into one.
 * Pure maths, shared by the car grid (breakables.ts) and the drawn boxes (barrierMesh.ts). A
 * piece can be 240 m long, so it is cut only where it is hit.
 */
import type { PointXZ } from "../car/collision";
import type { Box } from "../cars/collision";
import type { StreetLifeData } from "./furniture";

export interface BarrierPiece {
  readonly kind: "fence" | "hedge";
  readonly a: PointXZ;
  readonly b: PointXZ;
  readonly length: number;
  /** Height above the ground in m. */
  readonly height: number;
  /** From 0 to 1, and the same for the whole mapped line: it chooses the look of the line. */
  readonly seed: number;
  /** The number of its mapped line; the pieces around the corners of one line share it. */
  readonly line: number;
  /** Half of the width that stops a car, in m; undefined when the piece is too low for that. */
  readonly halfWidth: number | undefined;
  /** A mesh fence by the data; otherwise the seed chooses the look. */
  readonly look?: "mesh" | undefined;
  /** The railing of a bridge, which also stops a walker. */
  readonly rail?: boolean | undefined;
}

/** A stretch that stands, in m from the start of its piece. */
export type Stretch = readonly [from: number, to: number];

/**
 * Shortest and longest opening for a car, and the room it leaves beside the vehicle (m). With this
 * room the police car, 1.8 m wide with 0.25 m to spare on each side, finds its way through.
 */
const MIN_OPENING = 2;
const MAX_OPENING = 3.5;
const ROOM = 0.8;
/** A rest shorter than this (m) goes with the opening. */
const MIN_REST = 0.5;
/** Barriers lower than this (m) do not stop a car. */
const MIN_HEIGHT = 0.2;
const MIN_LENGTH = 0.01;
/** Most extra boxes that the openings of the whole map may need (0.9 MB of vertices). */
const MAX_SPARES = 1000;

/** A number from 0 to 1 by the place of a point, to the centimetre: the same on every machine. */
function seedOf([x, z]: PointXZ = [0, 0]): number {
  let hash =
    Math.imul(Math.round(x * 100), 0x9e3779b1) ^ Math.imul(Math.round(z * 100), 0x85ebca77);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return ((hash ^ (hash >>> 15)) >>> 0) / 2 ** 32;
}

/** Every drawn piece: the hedges, then the fences, in the order of the drawn boxes. */
export function barrierPieces(data: Pick<StreetLifeData, "hedges" | "fences">): BarrierPiece[] {
  return (["hedge", "fence"] as const).flatMap((kind) =>
    data[`${kind}s`].flatMap(({ p, h, look, rail }, index) => {
      const seed = seedOf(p[0]);
      const line = kind === "hedge" ? index : data.hedges.length + index;
      return p.slice(1).flatMap((b, i): BarrierPiece[] => {
        const a = p[i] as PointXZ;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length === 0) return [];
        const solid = h >= MIN_HEIGHT && length >= MIN_LENGTH;
        const halfWidth = solid ? (kind === "fence" ? 0.025 : 0.4) : undefined;
        return [{ kind, a, b, length, height: h, seed, line, halfWidth, look, rail }];
      });
    }),
  );
}

/** How many boxes the openings may add: a cut in the middle turns one box into two. */
export function spareBoxes(pieces: readonly BarrierPiece[]): number {
  const cuts = pieces.reduce(
    (sum, { length }) => sum + Math.floor(length / (MIN_OPENING + MIN_REST)),
    0,
  );
  return Math.min(MAX_SPARES, cuts);
}

/** The point `along` metres from the start of a piece. */
export function pointOn({ a, b, length }: BarrierPiece, along: number): PointXZ {
  const share = along / length;
  return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
}

/** The outline of a stretch on the ground. */
export function stretchRing(piece: BarrierPiece, [from, to]: Stretch, halfWidth: number) {
  const [ax, az] = pointOn(piece, from);
  const [bx, bz] = pointOn(piece, to);
  const dx = ((piece.b[1] - piece.a[1]) / piece.length) * halfWidth;
  const dz = ((piece.a[0] - piece.b[0]) / piece.length) * halfWidth;
  return [
    [ax + dx, az + dz],
    [bx + dx, bz + dz],
    [bx - dx, bz - dz],
    [ax - dx, az - dz],
  ] as const satisfies readonly PointXZ[];
}

/** The same stretch as a box without a width, for people. */
export function stretchBox(piece: BarrierPiece, [from, to]: Stretch): Box {
  const [x, z] = pointOn(piece, (from + to) / 2);
  const heading = Math.atan2(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1]);
  return { x, z, heading, halfLength: (to - from) / 2, halfWidth: 0 };
}

/**
 * The opening that a vehicle of `width` metres tears into a stretch: as wide as its track across
 * the line and a little more. It holds the contact point and follows the middle of the vehicle.
 */
export function openingAt(
  piece: BarrierPiece,
  [from, to]: Stretch,
  contact: PointXZ,
  car: { readonly x: number; readonly z: number; readonly heading: number },
  width: number,
): Stretch {
  const ux = (piece.b[0] - piece.a[0]) / piece.length;
  const uz = (piece.b[1] - piece.a[1]) / piece.length;
  const along = (x: number, z: number) => (x - piece.a[0]) * ux + (z - piece.a[1]) * uz;
  const off = (x: number, z: number) => (z - piece.a[1]) * ux - (x - piece.a[0]) * uz;
  const forward = [Math.sin(car.heading), Math.cos(car.heading)] as const;
  const across = forward[1] * ux - forward[0] * uz;
  const beside = forward[0] * ux + forward[1] * uz;
  // Almost along the line the track never ends; the longest opening holds then. The tank is wider
  // than that, so its opening is as wide as the tank with some room.
  const steep = Math.max(Math.abs(across), 1e-3);
  const longest = Math.max(MAX_OPENING, width + ROOM);
  const size = Math.min(longest, Math.max(MIN_OPENING, width / steep + ROOM), to - from);
  const touched = along(contact[0], contact[1]);
  const middle =
    along(car.x, car.z) - (off(car.x, car.z) / (Math.sign(across) * steep || steep)) * beside;
  const reach = Math.max(0, size / 2 - ROOM / 2);
  const centre = Math.min(touched + reach, Math.max(touched - reach, middle));
  const start = Math.min(to - size, Math.max(from, centre - size / 2));
  return [start, start + size];
}

/** What stands of a stretch after an opening; short rests go too. */
export function cutStretch([from, to]: Stretch, [start, end]: Stretch): Stretch[] {
  const rests: Stretch[] = [
    [from, start],
    [end, to],
  ];
  return rests.filter(([a, b]) => b - a >= MIN_REST);
}
