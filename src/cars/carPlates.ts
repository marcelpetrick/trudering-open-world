// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The letters on number plates and taxi signs (REQ-077), drawn from strokes into one small picture
 * that holds the distance to the nearest stroke, so that they stay sharp close by. Every plate is
 * invented: its number starts with a 0, which no office gives out.
 */
import { DataTexture, LinearFilter, RedFormat } from "three";

type Stroke = readonly number[];

/** Strokes as x, y pairs in a cell of 4 by 6. */
const GLYPHS: Readonly<Record<string, readonly Stroke[]>> = {
  "0": [[1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0]],
  "1": [[0.6, 4.6, 2.4, 6, 2.4, 0]],
  "2": [[0, 5, 1, 6, 3, 6, 4, 5, 4, 4, 0, 0, 4, 0]],
  "3": [[0, 6, 4, 6, 2, 3.6, 3, 3.6, 4, 2.7, 4, 1, 3, 0, 1, 0, 0, 1]],
  "4": [
    [2.6, 6, 0, 1.7, 4, 1.7],
    [3, 3.2, 3, 0],
  ],
  "5": [[4, 6, 0.5, 6, 0.3, 3.4, 3, 3.6, 4, 2.6, 4, 1, 3, 0, 1, 0, 0, 0.8]],
  "6": [[3.4, 6, 1.6, 5, 0, 2.6, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2.6, 3, 3.5, 1, 3.5, 0.2, 2.8]],
  "7": [[0, 6, 4, 6, 1.4, 0]],
  "8": [
    [1, 3.3, 3, 3.3, 3.8, 4.2, 3.8, 5.2, 3, 6, 1, 6, 0.2, 5.2, 0.2, 4.2, 1, 3.3],
    [1, 3.3, 0, 2.3, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2.3, 3, 3.3],
  ],
  "9": [[0.6, 0, 2.4, 1, 4, 3.4, 4, 5, 3, 6, 1, 6, 0, 5, 0, 3.4, 1, 2.5, 3, 2.5, 3.8, 3.2]],
  L: [[0.3, 6, 0.3, 0, 3.8, 0]],
  T: [
    [0, 6, 4, 6],
    [2, 6, 2, 0],
  ],
  U: [[0, 6, 0, 1, 1, 0, 3, 0, 4, 1, 4, 6]],
  X: [
    [0, 6, 4, 0],
    [0, 0, 4, 6],
  ],
  Y: [
    [0, 6, 2, 3, 4, 6],
    [2, 3, 2, 0],
  ],
  Z: [[0, 6, 4, 6, 0, 0, 4, 0]],
  P: [[0.2, 0, 0.2, 6, 3, 6, 4, 5, 4, 3.8, 3, 2.8, 0.2, 2.8]],
  F: [
    [0.3, 0, 0.3, 6, 3.8, 6],
    [0.3, 3.2, 3.2, 3.2],
  ],
  A: [
    [0, 0, 2, 6, 4, 0],
    [0.7, 2, 3.3, 2],
  ],
  E: [
    [3.8, 0, 0.3, 0, 0.3, 6, 3.8, 6],
    [0.3, 3.2, 3.2, 3.2],
  ],
  K: [
    [0.2, 0, 0.2, 6],
    [4, 6, 0.2, 2.6],
    [1.5, 3.7, 4, 0],
  ],
  N: [[0.1, 0, 0.1, 6, 3.9, 0, 3.9, 6]],
  M: [[0, 0, 0, 6, 2, 2.4, 4, 6, 4, 0]],
  I: [[2, 0, 2, 6]],
  D: [[0.2, 0, 0.2, 6, 2.6, 6, 4, 4.6, 4, 1.4, 2.6, 0, 0.2, 0]],
};

/** The letters in their order in the picture. */
export const LETTERS = Object.keys(GLYPHS);
/** The first letter of a plate is one of so many from "L" on, the second one of so many from "P". */
export const [FIRST_LETTERS, SECOND_LETTERS] = [
  { from: LETTERS.indexOf("L"), count: 8 },
  { from: LETTERS.indexOf("P"), count: 6 },
];
/** Points of the picture for one letter, with an empty edge. */
const [WIDE, HIGH] = [20, 28];
const POINT = 0.3;
/** Half the width of a stroke, and how far (in cells) the distance reaches. */
const STROKE = 0.42;
const REACH = 0.9;

/** How far a letter is inside its strokes at a place in its cell: 0 far outside, 0.5 at the edge. */
export function inkAt(letter: string, x: number, y: number): number {
  let nearest = Infinity;
  for (const stroke of GLYPHS[letter] ?? [])
    for (let i = 0; i + 3 < stroke.length; i += 2) {
      const [ax, ay, bx, by] = stroke.slice(i, i + 4) as [number, number, number, number];
      const [dx, dy] = [bx - ax, by - ay];
      const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      const t = Math.min(1, Math.max(0, along));
      nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
  return Math.min(1, Math.max(0, 0.5 + (STROKE - nearest) / (2 * REACH)));
}

let picture: DataTexture | undefined;

/** The picture of all letters in one row. */
export function letterTexture(): DataTexture {
  if (picture) return picture;
  const width = WIDE * LETTERS.length;
  const data = new Uint8Array(width * HIGH);
  LETTERS.forEach((letter, k) => {
    for (let row = 0; row < HIGH; row++)
      for (let column = 0; column < WIDE; column++) {
        const x = 2 + (column + 0.5 - WIDE / 2) * POINT;
        const y = 3 + (row + 0.5 - HIGH / 2) * POINT;
        data[row * width + k * WIDE + column] = Math.round(255 * inkAt(letter, x, y));
      }
  });
  picture = new DataTexture(data, width, HIGH, RedFormat);
  picture.magFilter = picture.minFilter = LinearFilter;
  picture.unpackAlignment = 1;
  picture.needsUpdate = true;
  return picture;
}

/** The size of the picture of one letter, in cells of 4 by 6. */
export const LETTER_BOX = [WIDE * POINT, HIGH * POINT] as const;
