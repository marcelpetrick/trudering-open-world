// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-018, REQ-059: the play equipment of the school yards: a tower with a slide, a climbing frame,
 * a beam to balance on and the two mats of a high jump. Each kind is one mesh (instances.ts), stops
 * a car and breaks (things.ts). The length lies along the heading of its place in the data.
 */
import { Matrix4, Vector3, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshBuilder, type BoxFace, type Rgb, type Vec3 } from "./geometry";

export type PlayKind = "tower" | "frame" | "beam" | "matBlue" | "matWhite";

/** x, z of its middle, the heading in radians from +x toward +z, and the kind. */
export type PlaySite = readonly [x: number, z: number, heading: number, kind: PlayKind];

interface PlaySize {
  /** Metres along the heading, across it, and up. */
  readonly length: number;
  readonly width: number;
  readonly height: number;
  /** Its rule in breakRules.ts. */
  readonly breaks: "play" | "mat";
}

export const PLAY: Readonly<Record<PlayKind, PlaySize>> = {
  tower: { length: 3.8, width: 1.4, height: 3.2, breaks: "play" },
  frame: { length: 3, width: 3, height: 2.4, breaks: "play" },
  beam: { length: 4, width: 0.2, height: 0.45, breaks: "play" },
  matBlue: { length: 9, width: 7, height: 0.6, breaks: "mat" },
  matWhite: { length: 7, width: 5, height: 0.6, breaks: "mat" },
};

/** The posts of the climbing frame stand on a hexagon of this radius (m). */
const RADIUS = 1.4;
const POST = 0.1;
/** Half the thickness of the frame from one flat side to the other: so high it lies (m). */
export const FRAME_LIFT = RADIUS * Math.cos(Math.PI / 6) + POST / 2;

const WOOD: Rgb = [0.25, 0.155, 0.08];
const STEEL: Rgb = [0.24, 0.26, 0.27];
const ROOF: Rgb = [0.7, 0.42, 0.03];
const SLIDE: Rgb = [0.45, 0.47, 0.48];
const MAT_BLUE: Rgb = [0.03, 0.12, 0.42];
const MAT_WHITE: Rgb = [0.62, 0.62, 0.6];

const UP = new Vector3(0, 1, 0);
const ENDS: readonly BoxFace[] = ["front", "back"];

/** A straight board from one point to another, also a sloping one; MeshBuilder has no slopes. */
function board(
  from: Vec3,
  to: Vec3,
  [width, thickness]: readonly [number, number],
  color: Rgb,
  open: readonly BoxFace[] = [],
): BufferGeometry {
  const start = new Vector3(...from);
  const along = new Vector3(...to).sub(start);
  const length = along.length();
  along.normalize();
  const across = new Vector3().crossVectors(UP, along).normalize();
  const builder = new MeshBuilder();
  builder.box([0, 0, length / 2], [width, thickness, length], 0, color, open);
  const top = new Vector3().crossVectors(along, across);
  return builder
    .geometry()
    .applyMatrix4(new Matrix4().makeBasis(across, top, along).setPosition(start));
}

/** The tower stands at the back, the ladder behind it; the slide goes down along the heading. */
function tower(level: MeshBuilder): BufferGeometry[] {
  const middle = -1.2;
  for (const [x, z] of [
    [-0.59, -0.64],
    [-0.59, 0.64],
    [0.59, -0.64],
    [0.59, 0.64],
  ] as const)
    level.box([middle + x, 1.34, z], [0.12, 2.68, 0.12], 0, WOOD, ["top", "bottom"]);
  level.box([middle, 1.47, 0], [1.3, 0.06, 1.3], 0, WOOD);
  for (let rung = 1; rung <= 5; rung++)
    level.box([-1.87, 0.25 * rung, 0], [0.06, 0.06, 1.28], 0, STEEL);
  // The foot of the slide.
  level.box([1.75, 0.16, 0], [0.06, 0.32, 0.4], 0, STEEL, ["top", "bottom"]);
  const sides = [-0.265, 0.265].map((z) =>
    board([-0.55, 1.56, z], [1.86, 0.36, z], [0.04, 0.16], SLIDE),
  );
  return [
    board([-0.55, 1.5, 0], [1.88, 0.3, 0], [0.5, 0.04], SLIDE),
    ...sides,
    ...[-0.68, 0.68].map((z) => board([middle, 3.18, 0], [middle, 2.7, z], [1.4, 0.05], ROOF)),
  ];
}

/** Six posts with bars at the top and at half the height. */
function frame(level: MeshBuilder): BufferGeometry[] {
  const { height } = PLAY.frame;
  const corner = (k: number, y: number): Vec3 => [
    RADIUS * Math.cos((k * Math.PI) / 3),
    y,
    RADIUS * Math.sin((k * Math.PI) / 3),
  ];
  const bars: BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) {
    level.box(corner(k, height / 2), [POST, height, POST], 0, STEEL, ["bottom"]);
    for (const y of [height / 2, height - 0.05])
      bars.push(board(corner(k, y), corner(k + 1, y), [0.08, 0.08], STEEL, ENDS));
  }
  return bars;
}

function beam(level: MeshBuilder): BufferGeometry[] {
  const { length, width, height } = PLAY.beam;
  level.box([0, height - 0.075, 0], [length, 0.15, width], 0, WOOD);
  for (const x of [-1.6, 0, 1.6])
    level.box([x, 0.15, 0], [0.1, 0.3, 0.14], 0, STEEL, ["top", "bottom"]);
  return [];
}

const mat = (kind: "matBlue" | "matWhite", color: Rgb) => (level: MeshBuilder) => {
  const { length, width, height } = PLAY[kind];
  level.box([0, height / 2, 0], [length, height, width], 0, color, ["bottom"]);
  return [];
};

/** Each one adds its level boxes to the builder and returns its other boards. */
const SHAPES: Readonly<Record<PlayKind, (level: MeshBuilder) => BufferGeometry[]>> = {
  tower,
  frame,
  beam,
  matBlue: mat("matBlue", MAT_BLUE),
  matWhite: mat("matWhite", MAT_WHITE),
};

/** The shape of a kind around the origin, standing on y = 0, with its length along +x. */
export function playGeometry(kind: PlayKind): BufferGeometry {
  const level = new MeshBuilder();
  const boards = SHAPES[kind](level);
  return mergeGeometries([level.geometry(), ...boards]);
}
