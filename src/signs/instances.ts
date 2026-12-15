// SPDX-License-Identifier: GPL-3.0-or-later
import { Matrix4, Object3D } from "three";
import { MAX_PLATE_WIDTH, TWO_LINE_HEIGHT } from "./layout";
import type { PlateLayout, SignPosition } from "./layout";

const FIRST_PLATE_HEIGHT = 2.5;
const PLATE_GAP = 0.04;
export const POLE_RADIUS = 0.03;
const FACE_OFFSET = POLE_RADIUS + 0.002;
const PIXELS_PER_METRE = 256;
const GUTTER = 2;
// Cells hold the widest plate and the two-line plate height plus gutters.
const CELL_WIDTH = Math.round(MAX_PLATE_WIDTH * PIXELS_PER_METRE) + 2 * GUTTER;
const CELL_HEIGHT = Math.round(TWO_LINE_HEIGHT * PIXELS_PER_METRE) + 2 * GUTTER;
const LINE_PITCH = 1.2;
const TEXT_MARGIN = 16;

export interface StreetSignRecord {
  readonly x: number;
  readonly z: number;
  /** Radians measured from local +X toward +Z. */
  readonly plates: readonly { name: string; heading: number }[];
}

export type HeightAt = (x: number, z: number) => number;
export type UvRect = readonly [number, number, number, number];

export interface AtlasGrid {
  columns: number;
  width: number;
  height: number;
}

export interface AtlasSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  uv: UvRect;
}

export interface AtlasLabel extends PlateLayout {
  uv: UvRect;
}

export interface TextLine {
  text: string;
  x: number;
  y: number;
  maxWidth: number;
  fontPixels: number;
}

export interface SignInstance {
  position: SignPosition;
  pole: Matrix4;
  faces: { matrix: Matrix4; uv: UvRect }[];
}

/** A near-square grid of cells, one per label, in canvas pixels. */
export function atlasGrid(labelCount: number): AtlasGrid {
  const columns = Math.max(1, Math.ceil(Math.sqrt((labelCount * CELL_HEIGHT) / CELL_WIDTH)));
  return {
    columns,
    width: columns * CELL_WIDTH,
    height: Math.ceil(labelCount / columns) * CELL_HEIGHT,
  };
}

/** The pixel rectangle of label index and its texture coordinates, half a pixel inside. */
export function atlasSlot(index: number, grid: AtlasGrid, layout: PlateLayout): AtlasSlot {
  const x = (index % grid.columns) * CELL_WIDTH + GUTTER;
  const y = Math.floor(index / grid.columns) * CELL_HEIGHT + GUTTER;
  const w = Math.round(layout.width * PIXELS_PER_METRE);
  const h = Math.round(layout.height * PIXELS_PER_METRE);
  return {
    x,
    y,
    w,
    h,
    uv: [
      (x + 0.5) / grid.width,
      1 - (y + h - 0.5) / grid.height,
      (w - 1) / grid.width,
      (h - 1) / grid.height,
    ],
  };
}

/** Centre points of the text lines on a plate, in canvas pixels. */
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

/** Plate centres above the ground, lowest first, and the pole height that reaches the top plate. */
export function stackPlates<T extends { height: number }>(
  plates: readonly T[],
): { plates: (T & { centre: number })[]; poleHeight: number } {
  let top = FIRST_PLATE_HEIGHT;
  const stacked = plates.map((plate, level) => {
    const centre = level === 0 ? FIRST_PLATE_HEIGHT : top + PLATE_GAP + plate.height / 2;
    top = centre + plate.height / 2;
    return { ...plate, centre };
  });
  return { plates: stacked, poleHeight: top };
}

export function createSignInstances(
  signs: readonly StreetSignRecord[],
  heightAt: HeightAt,
  labelFor: (name: string) => AtlasLabel,
): SignInstance[] {
  const local = new Object3D();
  return signs.map(({ x, z, plates }) => {
    const y = heightAt(x, z);
    const stack = stackPlates(
      plates.map(({ name, heading }) => {
        const label = labelFor(name);
        return { heading, label, height: label.height };
      }),
    );
    const faces = stack.plates.flatMap(({ heading, label, centre }) =>
      [-heading, Math.PI - heading].map((yaw) => {
        local.position.set(
          x + Math.sin(yaw) * FACE_OFFSET,
          y + centre,
          z + Math.cos(yaw) * FACE_OFFSET,
        );
        local.rotation.y = yaw;
        local.scale.set(label.width, label.height, 1);
        local.updateMatrix();
        return { matrix: local.matrix.clone(), uv: label.uv };
      }),
    );
    local.position.set(x, y + stack.poleHeight / 2, z);
    local.rotation.y = 0;
    local.scale.set(1, stack.poleHeight, 1);
    local.updateMatrix();
    return { position: { x, y, z }, pole: local.matrix.clone(), faces };
  });
}
