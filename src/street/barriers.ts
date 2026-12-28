// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the fences and hedges as straight pieces, and the opening that a car tears into one.
 * Pure maths, shared by the car grid (breakables.ts) and the drawn boxes (barrierMesh.ts). A
 * piece can be 240 m long, so it is cut only where it is hit.
 */
import type { PointXZ } from "../car/collision";
import type { Box } from "../cars/collision";
import type { BarrierRecord, GateRecord, StreetLifeData } from "./furniture";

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
  /** What the map tells about a fence; otherwise the seed chooses the look. */
  readonly look?: BarrierRecord["look"] | undefined;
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
/** A gate up to this width (m) has one leaf; a wider one has two of half the width. */
const ONE_LEAF = 2.5;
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

/**
 * A fence so near (m) to a hedge and at most so far off its direction (cosine) is a pair with it: 1.5 m
 * from line to line, and half the thickness of the fence, because the car meets its face.
 */
const PAIR_GAP = 1.53;
const PAIR_ALONG = Math.cos(Math.PI / 6);

type Segment = readonly [a: PointXZ, b: PointXZ];

const distance = (a: PointXZ, b: PointXZ) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The point at a share of the way from a to b. */
const between = (a: PointXZ, b: PointXZ, share: number): PointXZ => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
];

/** The first and the last metre of an open gate along its line. */
const gateEnds = ([along, width]: GateRecord): Stretch => [along - width / 2, along + width / 2];

/** What stands of a line beside its open gates, in m along it. Its own ends count as endless. */
function besideGates(total: number, gates: readonly GateRecord[]): Stretch[] {
  if (gates.length === 0) return [[-Infinity, Infinity]];
  const parts: Stretch[] = [];
  let from = -Infinity;
  for (const [start, end] of gates.map(gateEnds).sort((a, b) => a[0] - b[0])) {
    parts.push([from, start]);
    from = Math.max(from, end);
  }
  parts.push([from, Infinity]);
  return parts.filter(([a, b]) => Math.min(b, total) - Math.max(a, 0) >= MIN_REST);
}

/** The part of a line between two places along it, straight piece by straight piece. */
function partOf(p: readonly PointXZ[], [from, to]: Stretch): Segment[] {
  const found: Segment[] = [];
  let start = 0;
  p.slice(1).forEach((b, i) => {
    const a = p[i] as PointXZ;
    const length = distance(a, b);
    const [first, last] = [from - start, to - start];
    if (length > 0 && first < length && last > 0)
      found.push([
        first > 0 ? between(a, b, first / length) : a,
        last < length ? between(a, b, last / length) : b,
      ]);
    start += length;
  });
  return found;
}

/**
 * The leaves of an open gate, at 90 degrees to the way from post to post. A leaf hangs only on a
 * part that stands: at the end of a line, one post belongs to the next line. A single leaf is as
 * long as the gate is wide.
 */
function leavesOf(p: readonly PointXZ[], parts: readonly Stretch[], gate: GateRecord): Segment[] {
  const [, width, side] = gate;
  const [start, end] = gateEnds(gate);
  const gap = partOf(p, [start, end]);
  const [first, last] = [gap[0], gap.at(-1)];
  if (side === 0 || !first || !last) return [];
  const [a, b] = [first[0], last[1]];
  const posts = [
    ...(parts.some(([, to]) => to === start) ? [a] : []),
    ...(parts.some(([from]) => from === end) ? [b] : []),
  ];
  const leaves = width > ONE_LEAF ? posts : posts.slice(0, 1);
  const size = ((width / leaves.length) * side) / distance(a, b);
  const [dx, dz] = [(b[1] - a[1]) * size, (a[0] - b[0]) * size];
  return leaves.map((post) => [post, [post[0] + dx, post[1] + dz]]);
}

/** The straight pieces of a mapped line: what stands beside its gates, then their open leaves. */
function segmentsOf({ p, gates = [] }: BarrierRecord): Segment[] {
  const total = p.slice(1).reduce((sum, b, i) => sum + distance(p[i] as PointXZ, b), 0);
  const parts = besideGates(total, gates);
  return [
    ...parts.flatMap((part) => partOf(p, part)),
    ...gates.flatMap((gate) => leavesOf(p, parts, gate)),
  ];
}

/** Every drawn piece: the hedges, then the fences, in the order of the drawn boxes. */
export function barrierPieces(data: Pick<StreetLifeData, "hedges" | "fences">): BarrierPiece[] {
  return (["hedge", "fence"] as const).flatMap((kind) =>
    data[`${kind}s`].flatMap((record, index) => {
      const { p, h, look, rail } = record;
      const seed = seedOf(p[0]);
      const line = kind === "hedge" ? index : data.hedges.length + index;
      return segmentsOf(record).map(([a, b]): BarrierPiece => {
        const length = distance(a, b);
        const solid = h >= MIN_HEIGHT && length >= MIN_LENGTH;
        const halfWidth = solid ? (kind === "fence" ? 0.025 : 0.4) : undefined;
        return { kind, a, b, length, height: h, seed, line, halfWidth, look, rail };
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
  return between(a, b, along / length);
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

/** True for a hedge that stops a car and runs along a fence close to a place on that fence (CR-14). */
export function runsAlong(hedge: BarrierPiece, fence: BarrierPiece, [x, z]: PointXZ): boolean {
  if (hedge.kind !== "hedge" || hedge.halfWidth === undefined) return false;
  const [ux, uz] = [
    (hedge.b[0] - hedge.a[0]) / hedge.length,
    (hedge.b[1] - hedge.a[1]) / hedge.length,
  ];
  const along = Math.min(hedge.length, Math.max(0, (x - hedge.a[0]) * ux + (z - hedge.a[1]) * uz));
  const away = Math.hypot(x - hedge.a[0] - along * ux, z - hedge.a[1] - along * uz);
  if (away > PAIR_GAP) return false;
  const [dx, dz] = [fence.b[0] - fence.a[0], fence.b[1] - fence.a[1]];
  return Math.abs(dx * ux + dz * uz) >= PAIR_ALONG * fence.length;
}

/** What stands of a stretch after an opening; short rests go too. */
export function cutStretch([from, to]: Stretch, [start, end]: Stretch): Stretch[] {
  const rests: Stretch[] = [
    [from, start],
    [end, to],
  ];
  return rests.filter(([a, b]) => b - a >= MIN_REST);
}
