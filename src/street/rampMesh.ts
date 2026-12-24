// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-067: the picture of the wooden ramps: planks, side boards and a red and white edge. */
import { BufferGeometry, Float32BufferAttribute } from "three";
import { deckHeight, RAMP_WIDTH, type Ramp } from "./ramps";

type Point = readonly [x: number, y: number, z: number];
type Tone = readonly [r: number, g: number, b: number];

/** Colours in linear light. */
const WOOD: readonly Tone[] = [
  [0.36, 0.22, 0.105],
  [0.31, 0.185, 0.085],
  [0.4, 0.255, 0.13],
  [0.335, 0.205, 0.1],
];
const SIDE: Tone = [0.2, 0.12, 0.06];
const RED: Tone = [0.6, 0.02, 0.02];
const WHITE: Tone = [0.8, 0.8, 0.78];
/** Width of a plank along the ramp, and the parts across it that follow the ground. */
const PLANK = 0.25;
const PARTS = 10;
/** The planks lie so far (m) above the height that carries the wheels, and the sides reach into the ground. */
const LIFT = 0.03;
const SUNK = 0.12;
/** Height of the painted board at the back. */
const BOARD = 0.22;

/** One geometry for all ramps, so that they are one draw call. */
export function rampGeometry(
  ramps: readonly Ramp[],
  groundAt: (x: number, z: number) => number,
): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  /** A rectangle from four corners that run counterclockwise as seen from outside. */
  const face = (a: Point, b: Point, c: Point, d: Point, tone: Tone) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let vertex = 0; vertex < 6; vertex++) colors.push(...tone);
  };
  for (const ramp of ramps) {
    const { x, z, heading, length } = ramp;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    /** A point of the ramp; `up` tells its height from the ground and from the deck there. */
    const point = (along: number, across: number, up: (ground: number, deck: number) => number) => {
      const [px, pz] = [x + along * sin + across * cos, z + along * cos - across * sin];
      const ground = groundAt(px, pz);
      return [px, up(ground, ground + deckHeight(ramp, along) + LIFT), pz] as const;
    };
    const top = (_: number, deck: number) => deck;
    const low = (ground: number) => ground - SUNK;
    const board = (_: number, deck: number) => deck - BOARD;
    const half = RAMP_WIDTH / 2;
    const planks = Math.round(length / PLANK);
    const cut = (part: number) => -half + (part * RAMP_WIDTH) / PARTS;
    const painted = (part: number) => (part % 2 === 0 ? RED : WHITE);
    for (let plank = 0; plank < planks; plank++) {
      const [from, to] = [(plank * length) / planks, ((plank + 1) * length) / planks];
      const wood = WOOD[(plank * 7 + (plank >> 2)) % WOOD.length] as Tone;
      for (let part = 0; part < PARTS; part++) {
        const [a, b] = [cut(part), cut(part + 1)];
        const tone = plank === planks - 1 ? painted(part) : wood;
        face(point(from, a, top), point(to, a, top), point(to, b, top), point(from, b, top), tone);
      }
      face(
        point(from, -half, low),
        point(to, -half, low),
        point(to, -half, top),
        point(from, -half, top),
        SIDE,
      );
      face(
        point(to, half, low),
        point(from, half, low),
        point(from, half, top),
        point(to, half, top),
        SIDE,
      );
    }
    for (let part = 0; part < PARTS; part++) {
      const [a, b] = [cut(part), cut(part + 1)];
      const back = (lower: typeof top, upper: typeof top, tone: Tone) =>
        face(
          point(length, a, lower),
          point(length, b, lower),
          point(length, b, upper),
          point(length, a, upper),
          tone,
        );
      back(low, board, WOOD[part % WOOD.length] as Tone);
      back(board, top, painted(part));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
