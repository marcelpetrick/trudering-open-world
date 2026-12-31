// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059, REQ-076: throws the pieces of what breaks. Planks, stones, bark, glass and metal move by the
 * debris rules of the explosion. Leaves and small twigs are held by the air: they sink slowly, sway
 * and rock. All of them come to rest on the ground and go after 30 s, as torn-off panels do.
 */
import {
  Color,
  Euler,
  InstancedBufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
  type InstancedMesh,
} from "three";
import { GRAVITY, stepDebris, type Debris } from "../fx/debris";
import { between, createRandom } from "../fx/random";
import { plantShape } from "../trees/instances";
import { treeVariants, type TreeVariant } from "../trees/variants";
import { SPLINTERS_FROM } from "../trees/woundMesh";
import type { Wounded } from "./breakables";
import type { BreakKind } from "./breakRules";
import { barrierLook } from "./barrierLook";
import { barrierPieces, type BarrierPiece } from "./barriers";
import { FORM, pieceForms, type Form } from "./leafForms";
import { MAX_PIECES, PIECE_SECONDS, type PieceSource, type PieceWorld } from "./pieces";

interface Shape {
  readonly count: number;
  readonly color: number;
  /** Length, thickness and width in m; each piece has 60 to 130 % of it. */
  readonly size: readonly [number, number, number];
}

const WOOD: Shape = { count: 9, color: 0x6b5e4d, size: [0.6, 0.04, 0.1] };
const BARK: Shape = { count: 8, color: 0x5a4632, size: [0.4, 0.07, 0.12] };
const METAL: Shape = { count: 5, color: 0x7d8487, size: [0.24, 0.03, 0.12] };
/** REQ-076: small chips of bark, and bright wood once the trunk splinters. */
const CHIPS = { ...BARK, size: [0.18, 0.025, 0.07] } as const;
const SPLINTERS = { color: 0xcfa468, size: [0.22, 0.02, 0.03] } as const;

/** The hard pieces of each kind; the leaves of hedges and trees come on top. */
export const PIECE_SHAPES: Readonly<Record<BreakKind, readonly Shape[]>> = {
  fence: [WOOD],
  hedge: [],
  wall: [{ count: 16, color: 0x9a948a, size: [0.24, 0.14, 0.18] }],
  smallTree: [BARK],
  bigTree: [{ ...BARK, count: 16 }],
  bench: [{ ...WOOD, color: 0x8c6138 }],
  bin: [METAL],
  busShelter: [{ count: 18, color: 0xa9bfca, size: [0.22, 0.015, 0.18] }],
  bikeStand: [METAL],
  bicycle: [METAL],
  postBox: [{ ...METAL, color: 0xfaab05 }],
  camera: [METAL],
  goal: [{ ...METAL, color: 0xe0e2e2 }],
  floodlight: [METAL],
  hoop: [{ ...METAL, color: 0xe0e2e2 }],
  table: [{ count: 12, color: 0x807f7a, size: [0.24, 0.08, 0.18] }],
  play: [{ ...WOOD, color: 0x8c6138 }, METAL],
  mat: [{ count: 8, color: 0x9fb4c8, size: [0.2, 0.05, 0.16] }],
  parkedCar: [{ count: 10, color: 0xa9bfca, size: [0.1, 0.012, 0.08] }],
};

/** How many leaves and twigs a torn hedge and a felled tree lose. */
const MOST_LEAVES = 90;
/** The share of the twigs among them. */
const TWIGS = 0.35;
/** The sizes in m; a twig is 1.4 times as long as the leaf at its tip. */
const LENGTHS: Readonly<Record<Exclude<Form, "box">, readonly [number, number]>> = {
  leaf: [0.06, 0.1],
  twig: [0.06, 0.085],
  needles: [0.1, 0.13],
};
/**
 * The green of the leaf atlases (linear); the leaf colour of a variant is a factor on it. It is the
 * mean of the picture for leaves, and the light green of the tips for needles.
 */
const ATLAS = { broadleaf: [0.166, 0.279, 0.054], conifer: [0.085, 0.2, 0.05] } as const;
/** The leaves come from these shares of the height of a tree, and this share of it around the trunk. */
const CROWN: Readonly<Record<keyof typeof ATLAS, readonly [number, number]>> = {
  broadleaf: [0.18, 0.5],
  conifer: [0.15, 0.4],
};
const CROWN_REACH = 0.14;
/** The air slows a leaf by this share per second, so it sinks with 1 to 2 m/s. */
const AIR = [5, 9] as const;
/** A leaf sways with up to this speed (m/s) and rocks by up to this angle (rad). */
const SWAY = 0.5;
const ROCK = 0.9;
/**
 * REQ-059: from this speed (m/s) on the pieces of a fence or a hedge fly as those of all other things.
 * After a slower bump they fly less, and at walking pace they only drop.
 */
const FLY_SPEED = 30 / 3.6;
/** So long a leaf takes to lie down flat once it has touched the ground (s). */
const LAY_SECONDS = 0.25;

interface Common {
  readonly form: Form;
  readonly scale: Vector3;
  readonly color: Color;
  readonly lift: number;
  age: number;
  motion: Debris;
}

interface Hard extends Common {
  readonly air?: undefined;
  /** What it tumbles about, and how it lies on the ground. */
  readonly axis: Vector3;
  readonly flat: Quaternion;
}

interface Leafy extends Common {
  /** What the air does to it: drag (1/s), rocking (rad/s) and where in the swing it starts. */
  readonly air: { readonly drag: number; readonly rate: number; readonly phase: number };
  /** How long it has been on the ground (s). */
  down: number;
}

type Piece = Hard | Leafy;

/** What throws a piece; `wild` is the share of the usual flight up and to the sides, 1 without it. */
type Throw = Pick<PieceSource, "travel" | "speed"> & { readonly wild?: number };

const UP = new Vector3(0, 1, 0);
const landed = ({ motion }: Piece) => motion.vx === 0 && motion.vy === 0 && motion.vz === 0;

export function createFlying(mesh: InstancedMesh, world: PieceWorld, seed = 5909) {
  const random = createRandom(seed);
  const { groundAt } = world;
  const forms = new InstancedBufferAttribute(new Float32Array(MAX_PIECES), 1);
  mesh.geometry.copy(pieceForms());
  mesh.geometry.setAttribute("form", forms);
  let pieces: Piece[] = [];
  let barriers: readonly BarrierPiece[] | undefined;
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const place = new Vector3();
  const angles = new Euler(0, 0, 0, "YXZ");

  /** How a piece is turned now. */
  function pose(piece: Piece): Quaternion {
    const { motion } = piece;
    if (piece.air) {
      const { air, age, down } = piece;
      // On the ground it stops to rock and to turn, and the rest of its tilt goes little by little.
      const swing = air.phase + air.rate * (age - down);
      const tilt = ROCK * Math.max(0, 1 - down / LAY_SECONDS);
      return turn.setFromEuler(
        angles.set(tilt * Math.sin(swing), motion.angle, tilt * Math.cos(0.7 * swing)),
      );
    }
    // A hard piece tumbles in the air and lies flat once its spin has died down.
    turn.setFromAxisAngle(piece.axis, motion.angle);
    return turn.slerp(piece.flat, 1 - Math.min(1, Math.abs(motion.spin) / 2));
  }

  function show() {
    pieces.forEach((piece, i) => {
      const { x, y, z } = piece.motion;
      mesh.setMatrixAt(i, matrix.compose(place.set(x, y, z), pose(piece), piece.scale));
      mesh.setColorAt(i, piece.color);
      forms.setX(i, FORM[piece.form]);
    });
    mesh.count = pieces.length;
    mesh.visible = pieces.length > 0;
    mesh.instanceMatrix.needsUpdate = forms.needsUpdate = true;
    // The first piece has made the colours.
    (mesh.instanceColor as InstancedBufferAttribute).needsUpdate = true;
  }

  /** The start of a piece at a place, with the speed that the hit gives it. */
  function start(at: Vector3, { travel, speed, wild = 1 }: Throw): Debris {
    const carried = speed * between(random, 0.15, 0.6);
    const angle = between(random, 0, 2 * Math.PI);
    const out = between(random, 0, 2) * wild;
    return {
      ...{ x: at.x, y: at.y, z: at.z, angle },
      vx: travel[0] * carried + Math.cos(angle) * out,
      vy: (between(random, 0.5, 3) + speed * 0.05) * wild,
      vz: travel[1] * carried + Math.sin(angle) * out,
      spin: between(random, 3, 11),
    };
  }

  /** A place between the two ends of the source, up to its height. */
  function placeIn({ from, to, height }: PieceSource): Vector3 {
    const share = random();
    const x = from[0] + (to[0] - from[0]) * share;
    const z = from[1] + (to[1] - from[1]) * share;
    return new Vector3(x, groundAt(x, z) + height * random(), z);
  }

  function hard({ color, size }: Shape, source: PieceSource & Throw): Piece {
    const scale = new Vector3(...size).multiplyScalar(between(random, 0.6, 1.3));
    const motion = start(placeIn(source), source);
    return {
      ...{ form: "box", scale, motion, age: 0, lift: scale.y / 2 },
      color: new Color(color).multiplyScalar(between(random, 0.7, 1.25)),
      flat: new Quaternion().setFromAxisAngle(UP, motion.angle),
      axis: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(),
    };
  }

  function leafy(
    form: keyof typeof LENGTHS,
    green: Color,
    at: Vector3,
    hit: Parameters<typeof start>[1],
  ): Piece {
    const motion = start(at, hit);
    const color = green.clone().multiplyScalar(between(random, 0.75, 1.3));
    // Some leaves are more yellow than others.
    color.r *= between(random, 0.8, 1.35);
    const length = between(random, ...LENGTHS[form]);
    return {
      ...{ form, color, age: 0, down: 0 },
      scale: new Vector3(length, length, length),
      // They lie on each other, not in one plane.
      lift: between(random, 0.004, 0.02),
      motion: { ...motion, spin: between(random, -2, 2) },
      air: {
        drag: between(random, ...AIR),
        rate: between(random, 3, 6),
        phase: between(random, 0, 2 * Math.PI),
      },
    };
  }

  /** Throws `count` leaves and twigs; `at` gives the place of each one. */
  function leaves(
    count: number,
    { green, twig }: { readonly green: Color; readonly twig: "twig" | "needles" },
    at: () => Vector3,
    hit: Parameters<typeof start>[1],
  ) {
    for (let i = 0; i < count; i++) {
      const form = twig === "needles" || random() < TWIGS ? twig : "leaf";
      pieces.push(leafy(form, green, at(), hit));
    }
  }

  /** Throws leaves off the crown of a tree: the hit shakes them loose. */
  function shake(count: number, row: number, travel: PieceSource["travel"]) {
    const tree = world.trees[row];
    if (!tree) return;
    const { leaf, foliage } = treeVariants[plantShape(tree).variant] as TreeVariant;
    const green = new Color(...ATLAS[foliage]).multiply(new Color(...leaf));
    const twig = foliage === "conifer" ? "needles" : "twig";
    const at = () => {
      const [angle, away] = [between(random, 0, 2 * Math.PI), Math.sqrt(random())];
      const x = tree.x + CROWN_REACH * tree.height * away * Math.cos(angle);
      const z = tree.z + CROWN_REACH * tree.height * away * Math.sin(angle);
      return new Vector3(
        x,
        groundAt(tree.x, tree.z) + between(random, ...CROWN[foliage]) * tree.height,
        z,
      );
    };
    // Twigs with needles are thin, so more of them fall.
    leaves(foliage === "conifer" ? 1.15 * count : count, { green, twig }, at, { travel, speed: 0 });
  }

  function scatter(shapes: readonly Shape[], source: PieceSource & Throw) {
    for (const shape of shapes)
      for (let i = 0; i < shape.count; i++) pieces.push(hard(shape, source));
  }

  /** Draws what was thrown; the oldest pieces go when there are too many. */
  function thrown() {
    pieces = pieces.slice(-MAX_PIECES);
    show();
  }

  function sink(piece: Leafy, dt: number) {
    const { motion, air } = piece;
    const { drag, rate, phase } = air;
    const keep = Math.exp(-drag * dt);
    const fall = GRAVITY / drag;
    const vy = (motion.vy + fall) * keep - fall;
    const [vx, vz] = [motion.vx * keep, motion.vz * keep];
    const sway = SWAY * Math.cos(phase + rate * piece.age);
    const x = motion.x + (vx + sway * Math.cos(phase)) * dt;
    const z = motion.z + (vz + sway * Math.sin(phase)) * dt;
    const y = motion.y + vy * dt;
    const ground = groundAt(x, z) + piece.lift;
    piece.motion =
      y > ground
        ? { ...motion, x, y, z, vx, vy, vz, angle: motion.angle + motion.spin * dt }
        : { ...motion, x, y: ground, z, vx: 0, vy: 0, vz: 0, spin: 0 };
  }

  return {
    /** Throws the pieces of one kind; `of` is the row of the tree or of the piece of hedge. */
    burst(kind: BreakKind, hit: PieceSource, of = -1) {
      const gentle = kind === "fence" || kind === "hedge";
      const source = { ...hit, wild: gentle ? Math.min(1, hit.speed / FLY_SPEED) : 1 };
      scatter(PIECE_SHAPES[kind], source);
      if (kind === "hedge") {
        const piece = (barriers ??= barrierPieces(world.street))[of];
        const green = piece ? new Color(...barrierLook(piece).color) : new Color(...ATLAS.conifer);
        leaves(MOST_LEAVES, { green, twig: "twig" }, () => placeIn(source), source);
      } else if (kind === "smallTree" || kind === "bigTree") shake(MOST_LEAVES, of, source.travel);
      thrown();
    },
    /** REQ-076: chips fly from the wound of a tree that stands, and leaves come from its crown. */
    tear({ point, height, travel, speed, burst, tree }: Wounded) {
      const source = { from: point, to: point, height: height + 0.2, travel, speed };
      scatter([{ ...CHIPS, count: Math.round(4 + 12 * burst) }], source);
      if (tree.damage >= SPLINTERS_FROM)
        scatter([{ ...SPLINTERS, count: Math.round(4 + 8 * burst) }], source);
      shake(Math.round(8 + 70 * burst), tree.tree, travel);
      thrown();
    },
    step(dt: number) {
      if (pieces.length === 0) return;
      const before = pieces.length;
      let moved = false;
      for (const piece of pieces) {
        piece.age += dt;
        if (landed(piece)) {
          if (!piece.air || piece.down >= LAY_SECONDS) continue;
          piece.down += dt;
        } else if (piece.air) sink(piece, dt);
        else {
          const { lift } = piece;
          piece.motion = stepDebris(piece.motion, dt, (x, z) => groundAt(x, z) + lift);
        }
        moved = true;
      }
      pieces = pieces.filter(({ age }) => age < PIECE_SECONDS);
      if (moved || pieces.length < before) show();
    },
  };
}

export type Flying = ReturnType<typeof createFlying>;
