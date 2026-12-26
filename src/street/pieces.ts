// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the small pieces that fly off a broken obstacle: planks, leaves, bark, stones, glass
 * and metal. They move by the debris rules of the explosion, come to rest on the ground and go
 * after 30 s, as torn-off panels do. All of them are one draw call while there are any.
 */
import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { stepDebris, type Debris, type GroundHeight } from "../fx/debris";
import { between, createRandom } from "../fx/random";
import type { BreakKind } from "./breakRules";
import type { PointXZ } from "./posts";

export const MAX_PIECES = 240;
export const PIECE_SECONDS = 30;

export interface Shape {
  readonly count: number;
  readonly color: number;
  /** Length, thickness and width in m; each piece has 60 to 130 % of it. */
  readonly size: readonly [number, number, number];
}

const WOOD: Shape = { count: 9, color: 0x6b5e4d, size: [0.6, 0.04, 0.1] };
export const LEAVES: Shape = { count: 24, color: 0x2e5724, size: [0.2, 0.05, 0.16] };
export const BARK: Shape = { count: 8, color: 0x5a4632, size: [0.4, 0.07, 0.12] };
const METAL: Shape = { count: 5, color: 0x7d8487, size: [0.24, 0.03, 0.12] };

export const PIECE_SHAPES: Readonly<Record<BreakKind, readonly Shape[]>> = {
  fence: [WOOD],
  hedge: [LEAVES],
  wall: [{ count: 16, color: 0x9a948a, size: [0.24, 0.14, 0.18] }],
  smallTree: [BARK, LEAVES],
  bigTree: [{ ...BARK, count: 16 }, LEAVES],
  bench: [{ ...WOOD, color: 0x8c6138 }],
  bin: [METAL],
  busShelter: [{ count: 18, color: 0xa9bfca, size: [0.22, 0.015, 0.18] }],
  bikeStand: [METAL],
  postBox: [{ ...METAL, color: 0xfaab05 }],
  camera: [METAL],
  goal: [{ ...METAL, color: 0xe0e2e2 }],
  floodlight: [METAL],
  hoop: [{ ...METAL, color: 0xe0e2e2 }],
  table: [{ count: 12, color: 0x807f7a, size: [0.24, 0.08, 0.18] }],
  parkedCar: [{ count: 10, color: 0xa9bfca, size: [0.1, 0.012, 0.08] }],
};

/** Where pieces come from: between two points on the ground, up to a height. */
export interface PieceSource {
  readonly from: PointXZ;
  readonly to: PointXZ;
  readonly height: number;
  /** Direction and speed (m/s) of the hit. */
  readonly travel: PointXZ;
  readonly speed: number;
}

interface Piece {
  readonly scale: Vector3;
  readonly color: Color;
  readonly flat: Quaternion;
  readonly axis: Vector3;
  readonly lift: number;
  age: number;
  motion: Debris;
}

const lies = ({ motion }: Piece) => motion.vx === 0 && motion.vy === 0 && motion.vz === 0;

export function createPieces(groundAt: GroundHeight, seed = 5909) {
  const random = createRandom(seed);
  const mesh = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    new MeshStandardMaterial({ roughness: 0.9 }),
    MAX_PIECES,
  );
  mesh.name = "Broken pieces";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.setColorAt(0, new Color());
  mesh.count = 0;
  mesh.visible = false;
  let pieces: Piece[] = [];
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const place = new Vector3();

  function show() {
    pieces.forEach(({ motion, axis, flat, scale, color }, i) => {
      // It tumbles in the air and lies flat once its spin has died down.
      turn.setFromAxisAngle(axis, motion.angle);
      turn.slerp(flat, 1 - Math.min(1, Math.abs(motion.spin) / 2));
      mesh.setMatrixAt(i, matrix.compose(place.set(motion.x, motion.y, motion.z), turn, scale));
      mesh.setColorAt(i, color);
    });
    mesh.count = pieces.length;
    mesh.visible = pieces.length > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function throwPiece({ color, size }: Shape, source: PieceSource): Piece {
    const { from, to, height, travel, speed } = source;
    const share = random();
    const x = from[0] + (to[0] - from[0]) * share;
    const z = from[1] + (to[1] - from[1]) * share;
    const carried = speed * between(random, 0.15, 0.6);
    const angle = between(random, 0, 2 * Math.PI);
    const out = between(random, 0, 2);
    const grown = between(random, 0.6, 1.3);
    const scale = new Vector3(...size).multiplyScalar(grown);
    return {
      scale,
      color: new Color(color).multiplyScalar(between(random, 0.7, 1.25)),
      flat: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle),
      axis: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(),
      lift: scale.y / 2,
      age: 0,
      motion: {
        x,
        y: groundAt(x, z) + height * random(),
        z,
        vx: travel[0] * carried + Math.cos(angle) * out,
        vy: between(random, 0.5, 3) + speed * 0.05,
        vz: travel[1] * carried + Math.sin(angle) * out,
        spin: between(random, 3, 11),
        angle,
      },
    };
  }

  /** Throws these pieces; the oldest ones go when there are too many. */
  function scatter(shapes: readonly Shape[], source: PieceSource) {
    for (const shape of shapes) {
      for (let i = 0; i < shape.count; i++) pieces.push(throwPiece(shape, source));
    }
    pieces = pieces.slice(-MAX_PIECES);
    show();
  }

  return {
    mesh,
    get count() {
      return pieces.length;
    },
    scatter,
    /** Throws the pieces of one kind. */
    burst: (kind: BreakKind, source: PieceSource) => scatter(PIECE_SHAPES[kind], source),
    /** One fixed step; pieces that lie still cost nothing. */
    step(dt: number) {
      if (pieces.length === 0) return;
      const before = pieces.length;
      let moved = false;
      for (const piece of pieces) {
        piece.age += dt;
        if (lies(piece)) continue;
        piece.motion = stepDebris(piece.motion, dt, (x, z) => groundAt(x, z) + piece.lift);
        moved = true;
      }
      pieces = pieces.filter(({ age }) => age < PIECE_SECONDS);
      if (moved || pieces.length < before) show();
    },
  };
}

export type Pieces = ReturnType<typeof createPieces>;
