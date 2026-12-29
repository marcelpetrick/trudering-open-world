// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  type BufferAttribute,
  type Material,
} from "three";
import { sortByCell } from "../look/cells";
import { cullRanges } from "../look/ranges";
import { ROAD_FADE } from "../roads/materials";
import { castCovers, coverCorners, hasIronCovers } from "./covers";

export type XZ = readonly [number, number];
export type HeightAt = (x: number, z: number) => number;
/** The drawn road surface at (x, z), or undefined off the road (the roads' RoadHeight). */
export type RoadHeight = (x: number, z: number) => number | undefined;

/** Where street life stands: the drawn terrain, and the road surface where there is one. */
export interface StreetGround {
  readonly terrain: HeightAt;
  readonly road?: RoadHeight;
}

/** The road surface where there is one, else the terrain. */
export function groundHeight({ terrain, road }: StreetGround): HeightAt {
  return road ? (x, z) => road(x, z) ?? terrain(x, z) : terrain;
}

/** A marking line from streetlife.json: width, optional [dash, gap] and its points. */
export interface MarkingRecord {
  readonly w: number;
  readonly d?: readonly [number, number];
  readonly p: readonly XZ[];
}

// Lifts above the road surface; the material also uses a polygon offset.
const LINE_LIFT = 0.02;
const COVER_LIFT = 0.01;
const COVER_RADIUS = 0.3;
const COVER_SIDES = 6;
const MAX_STEP = 2;
const WHITE = [0.92, 0.92, 0.9];
const COVER = [0.2, 0.2, 0.21];
/** Edge of the squares that are drawn or left out together, in metres. */
const TILE_SIZE = 32;

function cumulative(points: readonly XZ[]): number[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1] as XZ;
    const [bx, bz] = points[i] as XZ;
    lengths.push((lengths[i - 1] as number) + Math.hypot(bx - ax, bz - az));
  }
  return lengths;
}

function pointAt(points: readonly XZ[], lengths: readonly number[], s: number): XZ {
  let i = 0;
  while ((lengths[i + 1] as number) < s || lengths[i + 1] === lengths[i]) i++;
  const [ax, az] = points[i] as XZ;
  const [bx, bz] = points[i + 1] as XZ;
  const t = (s - (lengths[i] as number)) / ((lengths[i + 1] as number) - (lengths[i] as number));
  return [ax + (bx - ax) * t, az + (bz - az) * t];
}

/** Cuts a line into dashes from its start. Dashes that would be cut short at the end are left out. */
export function dashPieces(points: readonly XZ[], dash?: readonly [number, number]): XZ[][] {
  if (!dash) return [[...points]];
  const lengths = cumulative(points);
  const total = lengths[lengths.length - 1] as number;
  const pieces: XZ[][] = [];
  for (let start = 0; start + dash[0] <= total; start += dash[0] + dash[1]) {
    const end = start + dash[0];
    const inner = points.filter(
      (_, i) => (lengths[i] as number) > start && (lengths[i] as number) < end,
    );
    pieces.push([pointAt(points, lengths, start), ...inner, pointAt(points, lengths, end)]);
  }
  return pieces;
}

/** Adds points so no segment is longer than `step`; drops repeated points. */
export function subdivide(points: readonly XZ[], step: number): XZ[] {
  const result: XZ[] = [points[0] as XZ];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1] as XZ;
    const [bx, bz] = points[i] as XZ;
    const parts = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
    for (let k = 1; k <= parts; k++)
      result.push([ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts]);
  }
  return result;
}

class Strips {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  /** For the shader of the iron covers; only high quality has it. */
  readonly across: number[] = [];

  vertex(x: number, y: number, z: number, color: readonly number[]) {
    this.positions.push(x, y, z);
    this.colors.push(...color);
    return this.positions.length / 3 - 1;
  }

  ribbon(points: readonly XZ[], width: number, heightAt: HeightAt) {
    const first = this.positions.length / 3;
    points.forEach(([x, z], i) => {
      const [px, pz] = points[Math.max(i - 1, 0)] as XZ;
      const [nx, nz] = points[Math.min(i + 1, points.length - 1)] as XZ;
      // Where the line turns back on itself, lie across the incoming segment.
      const [tx, tz] = nx === px && nz === pz ? [x - px, z - pz] : [nx - px, nz - pz];
      const length = Math.hypot(tx, tz);
      const ox = (-tz / length) * (width / 2);
      const oz = (tx / length) * (width / 2);
      this.vertex(x - ox, heightAt(x - ox, z - oz) + LINE_LIFT, z - oz, WHITE);
      this.vertex(x + ox, heightAt(x + ox, z + oz) + LINE_LIFT, z + oz, WHITE);
    });
    for (let k = 0; k < points.length - 1; k++) {
      const a = first + 2 * k;
      this.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  /** REQ-079: a square, on which the shader draws the cover. */
  ironCover([x, z]: XZ, heightAt: HeightAt) {
    const first = this.positions.length / 3;
    // The corners of the lines have no place on a cover.
    while (this.across.length < 2 * first) this.across.push(0);
    for (const { at, across } of coverCorners(x, z, heightAt)) {
      // As high as the lines, because a street can bend by 1 cm below the square.
      this.vertex(at[0], at[1] + LINE_LIFT, at[2], COVER);
      this.across.push(...across);
    }
    this.indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
  }

  cover([x, z]: XZ, heightAt: HeightAt) {
    const y = heightAt(x, z) + COVER_LIFT;
    const centre = this.vertex(x, y, z, COVER);
    for (let i = 0; i < COVER_SIDES; i++) {
      const angle = (i * 2 * Math.PI) / COVER_SIDES;
      this.vertex(x + Math.cos(angle) * COVER_RADIUS, y, z + Math.sin(angle) * COVER_RADIUS, COVER);
      this.indices.push(centre, centre + 1 + ((i + 1) % COVER_SIDES), centre + 1 + i);
    }
  }
}

/**
 * One merged, vertex-coloured mesh of all lines and manhole covers. Normals point up. With `iron`
 * the covers are those of high quality (covers.ts).
 */
export function markingGeometry(
  lines: readonly MarkingRecord[],
  covers: readonly XZ[],
  heightAt: HeightAt,
  iron = hasIronCovers(),
): BufferGeometry {
  const strips = new Strips();
  for (const line of lines) {
    for (const piece of dashPieces(line.p, line.d)) {
      const points = subdivide(piece, MAX_STEP);
      // A line clipped to a few millimetres rounds to one point: nothing to draw.
      if (points.length > 1) strips.ribbon(points, line.w, heightAt);
    }
  }
  for (const cover of covers) {
    if (iron) strips.ironCover(cover, heightAt);
    else strips.cover(cover, heightAt);
  }
  const geometry = new BufferGeometry();
  const count = strips.positions.length / 3;
  geometry.setAttribute("position", new Float32BufferAttribute(strips.positions, 3));
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute(new Array(count).fill([0, 1, 0]).flat(), 3),
  );
  geometry.setAttribute("color", new Float32BufferAttribute(strips.colors, 3));
  if (strips.across.length > 0)
    geometry.setAttribute("across", new Float32BufferAttribute(strips.across, 2));
  geometry.setIndex(strips.indices);
  return geometry;
}

/** The mesh of all markings. It draws only the squares in view that have not faded out. */
export function markingMesh(geometry: BufferGeometry, material: Material): Mesh {
  const values = (geometry.getIndex() as BufferAttribute).array;
  const { index, cells } = sortByCell(geometry.getAttribute("position").array, values, TILE_SIZE);
  values.set(index);
  const mesh = new Mesh(geometry, material);
  if (geometry.hasAttribute("across")) castCovers(mesh, material);
  // Over the streets (-3) and under the marks of the tyres (-1), which are see-through too.
  mesh.renderOrder = -2;
  cullRanges(mesh, cells, ROAD_FADE.end);
  return mesh;
}
