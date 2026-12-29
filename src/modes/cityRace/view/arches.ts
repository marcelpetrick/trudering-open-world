// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the arches of the city race from kerb to kerb, and the chequered line on the road below the
 * first one. The whole course is two draw calls. Each arch is two lamps, one inside the other: the
 * outer one shines red while the red racer has to go there, and the inner one blue for the blue racer.
 * Both views see the same lamps, so nothing changes between them. Nothing collides with an arch.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SIDES, type ArchPlace, type Point } from "./contract";

/** So high is the way below an arch (m): the tallest vehicle is lower. */
export const CLEAR_HEIGHT = 5.2;
/** The cells of the line lie so high above the road (m); the material has an offset besides. */
export const LINE_LIFT = 0.025;
export const LAMP_COLOURS = { red: 0xff1f1f, blue: 0x1f6bff, off: 0xaab4b8 } as const;
const [WHITE, BLACK] = [0xf4f4ee, 0x14181a];

/** The parts of an arch (m): a lamp is as thick as LAMP, and a post goes into a slope. */
const LAMP = 0.16;
const DEPTH = 0.3;
const BELOW = 2;
/** The strip of the blue lamp, the board, and above it the strip of the red one. */
const STRIP = 0.2;
const BOARD = { low: 0.2, high: 1.25, depth: 0.2 } as const;
/** The number of a checkpoint. */
const DIGIT = { high: 0.8, wide: 0.46, line: 0.13, depth: 0.04 } as const;
/** The cells of the banner and of the line on the road (m). */
const CELL = 0.5;
const LINE_ROWS = 4;

/** The bars of a digit as on a pocket calculator: top, upper left and right, middle, and so on. */
const DIGITS = [
  ...["123567", "36", "13457", "13467", "2346"],
  ...["12467", "124567", "136", "1234567", "123467"],
];

interface Box {
  readonly size: readonly [x: number, y: number, z: number];
  readonly at: readonly [x: number, y: number, z: number];
  readonly colour: number;
}

/** The three boxes of a lamp: two posts and the strip between them. */
function lampBoxes(half: number, low: number): Box[] {
  const colour = LAMP_COLOURS.off;
  const height = CLEAR_HEIGHT + low + STRIP + BELOW;
  const post = (side: number): Box => ({
    ...{
      size: [LAMP, height, DEPTH],
      at: [side * (half + LAMP / 2), height / 2 - BELOW, 0],
      colour,
    },
  });
  const strip: Box = {
    ...{ size: [2 * half, STRIP, DEPTH], at: [0, CLEAR_HEIGHT + low + STRIP / 2, 0], colour },
  };
  return [post(-1), post(1), strip];
}

/** The first arch has light and dark cells. */
function cellBoxes(width: number): Box[] {
  const rows = 2;
  const columns = Math.round(width / CELL);
  const [wide, high] = [width / columns, (BOARD.high - BOARD.low) / rows];
  return Array.from({ length: rows * columns }, (_, index) => {
    const [row, column] = [Math.floor(index / columns), index % columns];
    return {
      size: [wide, high, BOARD.depth],
      at: [(column + 0.5) * wide - width / 2, CLEAR_HEIGHT + BOARD.low + (row + 0.5) * high, 0],
      colour: (row + column) % 2 === 0 ? WHITE : BLACK,
    };
  });
}

/** The others have their number, so that each side reads it from the left to the right. */
function numberBoxes(width: number, number: number): Box[] {
  const { high, wide, line, depth } = DIGIT;
  const middle = CLEAR_HEIGHT + (BOARD.low + BOARD.high) / 2;
  const [aside, up, long] = [(wide - line) / 2, (high - line) / 2, (high + line) / 2];
  const flat = (y: number) => ({ x: 0, y, size: [wide, line] as const });
  const tall = (x: number, y: number) => ({ x, y, size: [line, long] as const });
  const bars = [
    ...[flat(up), tall(-aside, up / 2), tall(aside, up / 2), flat(0)],
    ...[tall(-aside, -up / 2), tall(aside, -up / 2), flat(-up)],
  ];
  const board: Box = {
    size: [width, BOARD.high - BOARD.low, BOARD.depth],
    ...{ at: [0, middle, 0], colour: BLACK },
  };
  const lit = DIGITS[number % DIGITS.length] as string;
  const digit = bars.filter((_, bar) => lit.includes(String(bar + 1)));
  const sides = [1, -1].flatMap((side) =>
    digit.map(({ x, y, size }): Box => ({
      ...{ size: [...size, depth], colour: WHITE },
      at: [side * x, middle + y, (side * (BOARD.depth + depth)) / 2],
    })),
  );
  return [board, ...sides];
}

/** A box with its colour in each corner; what does not look along the way is a little darker. */
function painted({ size, at, colour }: Box): BufferGeometry {
  const box = new BoxGeometry(...size).translate(...at);
  const normals = box.getAttribute("normal");
  const [paint, one] = [new Color(colour), new Color()];
  const colours = Array.from({ length: normals.count }, (_, corner) =>
    one
      .copy(paint)
      .multiplyScalar(normals.getZ(corner) === 0 ? 0.6 : 1)
      .toArray(),
  );
  return box.setAttribute("color", new Float32BufferAttribute(colours.flat(), 3));
}
/** The corners of one box. */
const CORNERS = 24;
const LAMP_BOXES = 3;

/** The cells of the line, each with corners of its own on the ground. */
function lineGeometry(
  { x, z, heading, width }: ArchPlace,
  groundAt: (x: number, z: number) => number,
): BufferGeometry {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const columns = Math.round(width / CELL);
  const wide = width / columns;
  const cells = Array.from({ length: columns * LINE_ROWS }, (_, cell) => {
    const [row, column] = [Math.floor(cell / columns), cell % columns];
    const colour = new Color((row + column) % 2 === 0 ? WHITE : BLACK).toArray();
    const corners = [0, 1, 2, 3].map((corner) => {
      const across = (column + (corner % 2)) * wide - width / 2;
      const along = (row + Math.floor(corner / 2) - LINE_ROWS / 2) * CELL;
      const [px, pz] = [x + across * cos + along * sin, z - across * sin + along * cos];
      return [px, groundAt(px, pz) + LINE_LIFT, pz];
    });
    return { corners, colour };
  });
  const attribute = (values: number[]) => new Float32BufferAttribute(values, 3);
  return new BufferGeometry()
    .setAttribute("position", attribute(cells.flatMap(({ corners }) => corners.flat())))
    .setAttribute("normal", attribute(cells.flatMap(() => [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0])))
    .setAttribute("color", attribute(cells.flatMap(({ colour: c }) => [...c, ...c, ...c, ...c])))
    .setIndex(cells.flatMap((_, cell) => [0, 2, 1, 1, 2, 3].map((corner) => 4 * cell + corner)));
}

/** The two materials of all courses, so that their shaders are built once. */
export const archMaterials = () => ({
  frame: new MeshBasicMaterial({ vertexColors: true }),
  line: new MeshLambertMaterial({
    vertexColors: true,
    ...{ polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 },
    // As the paint of the streets, which it covers (src/street/index.ts).
    transparent: true,
  }),
});
export type ArchMaterials = ReturnType<typeof archMaterials>;

/** All arches of a course; the first one is the start and finish. */
export function buildArches(
  gates: readonly ArchPlace[],
  groundAt: (x: number, z: number) => number,
  materials: ArchMaterials,
) {
  /** The first corner of the lamps of each arch: the red one, and the blue one after it. */
  const lamps: number[] = [];
  let corners = 0;
  const frames = gates.map(({ x, z, heading, width }, number) => {
    // The board fills the red lamp from post to post.
    const board = width + 2 * LAMP;
    const boxes = [
      ...lampBoxes(board / 2, BOARD.high),
      ...lampBoxes(width / 2, 0),
      ...(number === 0 ? cellBoxes(board) : numberBoxes(board, number)),
    ];
    lamps.push(corners);
    corners += boxes.length * CORNERS;
    const arch = mergeGeometries(boxes.map(painted));
    return arch.rotateY(heading).translate(x, groundAt(x, z), z);
  });
  const frame = new Mesh(mergeGeometries(frames), materials.frame);
  frame.name = "arches";
  const line = new Mesh(lineGeometry(gates[0] as ArchPlace, groundAt), materials.line);
  line.name = "finish line";
  line.receiveShadow = true;
  // Over the paint of the streets (-2), and under the shade of the cars (-1.5).
  line.renderOrder = -1.75;
  const group = new Group();
  group.name = "city race";
  group.add(frame, line);
  // The arches stand all over the course, so it is always near one of them.
  frame.frustumCulled = line.frustumCulled = false;

  const colours = frame.geometry.getAttribute("color");
  /** The gate of each racer whose lamp shines. */
  const shines: (number | undefined)[] = [];
  function lamp(gate: number, racer: number, colour: number) {
    const first = (lamps[gate] as number) + racer * LAMP_BOXES * CORNERS;
    const paint = new Color(colour);
    for (let corner = first; corner < first + LAMP_BOXES * CORNERS; corner++)
      colours.setXYZ(corner, paint.r, paint.g, paint.b);
    colours.needsUpdate = true;
  }

  return {
    group,
    /** The gate that each racer has to go to, red first; undefined for one who races no more. */
    show(next: readonly (number | undefined)[]) {
      SIDES.forEach((side, racer) => {
        const [old, gate] = [shines[racer], next[racer]];
        if (gate === old) return;
        shines[racer] = gate;
        if (old !== undefined) lamp(old, racer, LAMP_COLOURS.off);
        if (gate !== undefined) lamp(gate, racer, LAMP_COLOURS[side]);
      });
    },
    /** Where the arrow of a racer points to: the middle of the board above the way through. */
    aimOf(gate: number): Point {
      const { x, z } = gates[gate] as ArchPlace;
      return { x, y: groundAt(x, z) + CLEAR_HEIGHT + (BOARD.low + BOARD.high) / 2, z };
    },
    /** Out of the scene and off the graphics card; the materials stay for the next course. */
    free() {
      group.removeFromParent();
      for (const { geometry } of [frame, line]) geometry.dispose();
    },
  };
}
export type Arches = ReturnType<typeof buildArches>;
