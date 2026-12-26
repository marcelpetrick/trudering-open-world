// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-076: fibres of torn wood and bark, drawn by code. A light grey that tiles in both directions. */
import type { DataTexture } from "three";
import { fraction } from "./random";
import { FIBRE_PIXELS } from "./woundMesh";

/** Waves of the fibres: how many across and along the picture, and how strong. */
const WAVES = [
  [16, 2, 0.5],
  [32, 4, 0.35],
  [64, 16, 0.15],
] as const;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smooth noise from 0 to 1 that repeats after `columns` and `rows` cells. */
function noise(u: number, v: number, columns: number, rows: number): number {
  const [x, y] = [u * columns, v * rows];
  const [left, low] = [Math.floor(x), Math.floor(y)];
  const at = (i: number, j: number) =>
    fraction(((left + i) % columns) + 1000 * ((low + j) % rows), columns);
  const [sx, sy] = [smooth(x - left), smooth(y - low)];
  const lower = at(0, 0) + (at(1, 0) - at(0, 0)) * sx;
  const upper = at(0, 1) + (at(1, 1) - at(0, 1)) * sx;
  return lower + (upper - lower) * sy;
}

/** Draws the fibres into the empty texture of the wounds. */
export function drawFibres(texture: DataTexture): void {
  const pixels = texture.image.data as Uint8Array;
  for (let i = 0; i < FIBRE_PIXELS ** 2; i++) {
    const [u, v] = [(i % FIBRE_PIXELS) / FIBRE_PIXELS, Math.floor(i / FIBRE_PIXELS) / FIBRE_PIXELS];
    const fibre = WAVES.reduce((sum, [across, along, part]) => {
      return sum + part * noise(u, v, across, along);
    }, 0);
    const tone = Math.round(255 * (0.25 + 0.75 * Math.min(1, 1.7 * fibre)));
    pixels.set([tone, tone, tone, 255], 4 * i);
  }
  texture.needsUpdate = true;
}
