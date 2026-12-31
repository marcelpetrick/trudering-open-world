// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the arches of the city race, wider than their streets, and the chequered line from kerb to
 * kerb below the first one. Posts and banners are black and white all over, as at a race track. The
 * whole course is two draw calls. An arch looks the same for both racers: the arrow of each one shows
 * the way (arrow.ts). Nothing collides with an arch.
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
import type { ArchPlace, Point } from "./contract";

/** So high is the way below an arch (m): the tallest vehicle is lower. */
export const CLEAR_HEIGHT = 5.2;
/** The cells of the line lie so high above the road (m); the material has an offset besides. */
export const LINE_LIFT = 0.025;
const [WHITE, BLACK] = [0xf4f4ee, 0x14181a];

/** The posts (m): two cells wide. They go into a slope. */
const POST = { wide: 0.5, depth: 0.3, rows: 21, below: 2 } as const;
/** The banner lies on both posts (m): three cells high. */
const BOARD = { high: 1.5, depth: 0.3, rows: 3 } as const;
/** The number of a checkpoint. */
const DIGIT = { high: 0.8, wide: 0.46, line: 0.13, depth: 0.04 } as const;
/** The dark plate behind it, in front of the cells. */
const PLATE = { wide: 0.86, high: 1.1, depth: 0.34 } as const;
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

/** Light and dark cells in turns, from the place at the foot in the middle of them. */
function cells(
  [middle, foot]: readonly [x: number, y: number],
  [width, height, depth]: Box["size"],
  [columns, rows]: readonly [columns: number, rows: number],
): Box[] {
  const [wide, high] = [width / columns, height / rows];
  return Array.from({ length: rows * columns }, (_, index) => {
    const [row, column] = [Math.floor(index / columns), index % columns];
    return {
      size: [wide, high, depth],
      at: [middle + (column + 0.5) * wide - width / 2, foot + (row + 0.5) * high, 0],
      colour: (row + column) % 2 === 0 ? WHITE : BLACK,
    };
  });
}

/** Two posts beside the way, and the banner over it from the one to the other. */
function frameBoxes(width: number): Box[] {
  const { wide, depth, rows, below } = POST;
  const posts = [-1, 1].flatMap((side): Box[] => {
    const x = (side * (width + wide)) / 2;
    const root: Box = { size: [wide, below, depth], at: [x, -below / 2, 0], colour: BLACK };
    return [root, ...cells([x, 0], [wide, CLEAR_HEIGHT, depth], [2, rows])];
  });
  const board = width + 2 * wide;
  // An odd number of columns looks the same from both sides.
  const columns = 2 * Math.round((board / CELL - 1) / 2) + 1;
  const banner = cells([0, CLEAR_HEIGHT], [board, BOARD.high, BOARD.depth], [columns, BOARD.rows]);
  return [...posts, ...banner];
}

/** A checkpoint has its number too, so that each side reads it from the left to the right. */
function numberBoxes(number: number): Box[] {
  const { high, wide, line, depth } = DIGIT;
  const middle = CLEAR_HEIGHT + BOARD.high / 2;
  const [aside, up, long] = [(wide - line) / 2, (high - line) / 2, (high + line) / 2];
  const flat = (y: number) => ({ x: 0, y, size: [wide, line] as const });
  const tall = (x: number, y: number) => ({ x, y, size: [line, long] as const });
  const bars = [
    ...[flat(up), tall(-aside, up / 2), tall(aside, up / 2), flat(0)],
    ...[tall(-aside, -up / 2), tall(aside, -up / 2), flat(-up)],
  ];
  const plate: Box = {
    size: [PLATE.wide, PLATE.high, PLATE.depth],
    ...{ at: [0, middle, 0], colour: BLACK },
  };
  const lit = DIGITS[number % DIGITS.length] as string;
  const digit = bars.filter((_, bar) => lit.includes(String(bar + 1)));
  const sides = [1, -1].flatMap((side) =>
    digit.map(({ x, y, size }): Box => ({
      ...{ size: [...size, depth], colour: WHITE },
      at: [side * x, middle + y, (side * (PLATE.depth + depth)) / 2],
    })),
  );
  return [plate, ...sides];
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
/** The cells of the line, each with corners of its own on the ground. */
function lineGeometry(
  { x, z, heading, width, road = width }: ArchPlace,
  groundAt: (x: number, z: number) => number,
): BufferGeometry {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const columns = Math.round(road / CELL);
  const wide = road / columns;
  const cells = Array.from({ length: columns * LINE_ROWS }, (_, cell) => {
    const [row, column] = [Math.floor(cell / columns), cell % columns];
    const colour = new Color((row + column) % 2 === 0 ? WHITE : BLACK).toArray();
    const corners = [0, 1, 2, 3].map((corner) => {
      const across = (column + (corner % 2)) * wide - road / 2;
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
  const frames = gates.map(({ x, z, heading, width }, number) => {
    const boxes = [...frameBoxes(width), ...(number === 0 ? [] : numberBoxes(number))];
    return mergeGeometries(boxes.map(painted)).rotateY(heading).translate(x, groundAt(x, z), z);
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

  return {
    group,
    /** Where the arrow of a racer points to: the middle of the board above the way through. */
    aimOf(gate: number): Point {
      const { x, z } = gates[gate] as ArchPlace;
      return { x, y: groundAt(x, z) + CLEAR_HEIGHT + BOARD.high / 2, z };
    },
    /** Out of the scene and off the graphics card; the materials stay for the next course. */
    free() {
      group.removeFromParent();
      for (const { geometry } of [frame, line]) geometry.dispose();
    },
  };
}
export type Arches = ReturnType<typeof buildArches>;
