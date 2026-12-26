// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059, REQ-076: the forms of the flying pieces in one geometry: a box for wood, stone, glass and
 * metal, a leaf, a twig with leaves, and a twig with needles. The attribute `part` tells which form a
 * corner belongs to; the leaf at the tip of a twig is the single leaf itself, which saves triangles.
 * A leaf is 1 long; all but the box lie flat and have no thickness.
 */
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute } from "three";

/** The numbers of the forms, as in the attributes `part` and `form`. */
export const FORM = { box: 0, leaf: 1, twig: 2, needles: 3 } as const;
export type Form = keyof typeof FORM;

/** Between two forms: the shader draws it for both of them. */
const LEAF_AND_TWIG = (FORM.leaf + FORM.twig) / 2;

type Corner = readonly [along: number, up: number, aside: number];

/** Factors on the green of a piece: the two halves of a leaf, and the brown of a stem. */
const LIGHT = new Color(1.12, 1.12, 1.12);
const DARK = new Color(0.86, 0.86, 0.86);
const STEM = new Color(1.5, 0.62, 1.1);
/** The outline of one half of a leaf from its stalk (0) to its tip (1). */
const HALF: readonly Corner[] = [
  [0.28, 0.07, 0.25],
  [0.66, 0.06, 0.2],
];
/** The small leaves at the sides of a twig: where they grow, their turn (rad) and their length. */
const SIDE_LEAVES = [
  [-0.5, 0.9, 0.6],
  [-0.65, -0.8, 0.55],
] as const;
const NEEDLE_PAIRS = 5;

export function pieceForms(): BufferGeometry {
  const box = new BoxGeometry(1, 1, 1).toNonIndexed();
  const positions = Array.from(box.getAttribute("position").array);
  const corners = positions.length / 3;
  const colours: number[] = new Array<number>(3 * corners).fill(1);
  const parts: number[] = new Array<number>(corners).fill(FORM.box);

  function triangle(part: number, { r, g, b }: Color, ...three: [Corner, Corner, Corner]) {
    for (const corner of three) {
      positions.push(...corner);
      colours.push(r, g, b);
      parts.push(part);
    }
  }
  /** A leaf that is folded a little along its middle; a plain one has a corner less on each side. */
  function leaf(part: number, from: number, turn: number, length: number, plain = false) {
    const [sin, cos] = [Math.sin(turn) * length, Math.cos(turn) * length];
    const at = ([along, up, aside]: Corner): Corner => [
      from + along * cos - aside * sin,
      up * length,
      along * sin + aside * cos,
    ];
    const [stalk, tip] = [at([0, 0, 0]), at([1, 0, 0])];
    for (const side of [1, -1]) {
      const [low, high] = HALF.map(([x, y, z]) => at([x, y, side * z])) as [Corner, Corner];
      const tone = side === 1 ? LIGHT : DARK;
      if (plain) triangle(part, tone, stalk, low, tip);
      else {
        triangle(part, tone, stalk, low, high);
        triangle(part, tone, stalk, high, tip);
      }
    }
  }
  const stem = (part: number, start: number, end: number) => {
    triangle(part, STEM, [start, 0, 0.02], [start, 0, -0.02], [end, 0, 0]);
  };

  leaf(LEAF_AND_TWIG, -0.5, 0, 1);
  stem(FORM.twig, -0.9, -0.2);
  for (const [from, turn, length] of SIDE_LEAVES) leaf(FORM.twig, from, turn, length, true);
  stem(FORM.needles, -0.5, 0.4);
  for (let i = 0; i < NEEDLE_PAIRS; i++) {
    const from = -0.4 + (0.8 * i) / NEEDLE_PAIRS;
    for (const side of [1, -1])
      triangle(
        FORM.needles,
        side === 1 ? LIGHT : DARK,
        [from, 0, 0],
        [from + 0.13, 0, 0],
        [from + 0.22, 0.03, side * 0.24],
      );
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.setAttribute("part", new Float32BufferAttribute(parts, 1));
  geometry.computeVertexNormals();
  return geometry;
}
