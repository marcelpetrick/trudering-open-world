// SPDX-License-Identifier: GPL-3.0-or-later
// The texture atlas of the plate faces (REQ-016): packing, texture coordinates, the border line
// and the text positions, all in canvas pixels. index.ts draws it.
import { CORNER_RADIUS } from "./geometry";
import type { PlateLayout } from "./layout";

/** Twice the resolution of the first plates, so the text stays crisp up close. */
export const PIXELS_PER_METRE = 512;
/** Free pixels around each plate, so the smaller mipmap levels do not mix plates. */
const GUTTER = 8;
const WIDTHS = [1024, 2048, 4096] as const;
const LINE_PITCH = 1.2;
const TEXT_MARGIN = 0.06 * PIXELS_PER_METRE;
const BORDER_INSET = 0.012 * PIXELS_PER_METRE;
const BORDER_LINE = 0.007 * PIXELS_PER_METRE;

export type UvRect = readonly [number, number, number, number];

export interface AtlasSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  uv: UvRect;
}

export interface Atlas {
  width: number;
  height: number;
  /** One slot per plate size, in input order. */
  slots: AtlasSlot[];
}

export interface TextLine {
  text: string;
  x: number;
  y: number;
  maxWidth: number;
  fontPixels: number;
}

type Size = Pick<PlateLayout, "width" | "height">;

function shelves(sizes: { w: number; h: number }[], order: number[], width: number) {
  const places: { x: number; y: number }[] = [];
  let [x, y, row] = [0, 0, 0];
  for (const i of order) {
    const { w, h } = sizes[i] as { w: number; h: number };
    if (x > 0 && x + w + 2 * GUTTER > width) [x, y, row] = [0, y + row, 0];
    places[i] = { x: x + GUTTER, y: y + GUTTER };
    x += w + 2 * GUTTER;
    row = Math.max(row, h + 2 * GUTTER);
  }
  return { places, height: y + row };
}

/**
 * Shelf packing: the tallest plates first, in rows from the top left. The atlas takes the
 * narrowest width of 1024, 2048 and 4096 px whose packing is not taller than wide (else 4096).
 */
export function packAtlas(plates: readonly Size[]): Atlas {
  const sizes = plates.map(({ width, height }) => ({
    w: Math.round(width * PIXELS_PER_METRE),
    h: Math.round(height * PIXELS_PER_METRE),
  }));
  const tall = (i: number) => (sizes[i] as { h: number }).h;
  const order = sizes.map((_, i) => i).sort((a, b) => tall(b) - tall(a));
  const width = WIDTHS.find((w) => shelves(sizes, order, w).height <= w) ?? 4096;
  const { places, height } = shelves(sizes, order, width);
  const slots = sizes.map(({ w, h }, i) => {
    const { x, y } = places[i] as { x: number; y: number };
    const uv: UvRect = [
      (x + 0.5) / width,
      1 - (y + h - 0.5) / height,
      (w - 1) / width,
      (h - 1) / height,
    ];
    return { x, y, w, h, uv };
  });
  return { width, height, slots };
}

/** Centre points of the text lines on a plate. */
export function plateText(slot: AtlasSlot, layout: PlateLayout): TextLine[] {
  const fontPixels = layout.fontSize * PIXELS_PER_METRE;
  const pitch = LINE_PITCH * fontPixels;
  const middle = (layout.lines.length - 1) / 2;
  return layout.lines.map((text, line) => ({
    text,
    x: slot.x + slot.w / 2,
    y: slot.y + slot.h / 2 + (line - middle) * pitch,
    maxWidth: slot.w - TEXT_MARGIN,
    fontPixels,
  }));
}

/** The centre line of the white border: 12 mm inside the plate edge, 7 mm wide. */
export function plateFrame(slot: AtlasSlot) {
  const inset = BORDER_INSET + BORDER_LINE / 2;
  return {
    x: slot.x + inset,
    y: slot.y + inset,
    w: slot.w - 2 * inset,
    h: slot.h - 2 * inset,
    radius: CORNER_RADIUS * PIXELS_PER_METRE - inset,
    lineWidth: BORDER_LINE,
  };
}
