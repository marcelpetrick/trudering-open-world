// SPDX-License-Identifier: GPL-3.0-or-later
// Where the street names stand on the big map (REQ-063). The places depend only on the scale, so
// a name does not jump while the map moves.
import type { StreetLine } from "../signs/streetLookup";
import type { Spot } from "./network";

export interface Label extends Spot {
  readonly name: string;
  /** Clockwise turn of the text, at most a quarter to each side. */
  readonly angle: number;
}

export interface LabelOptions {
  readonly streets: readonly StreetLine[];
  /** Shops and schools: their names come first. */
  readonly places: readonly (Spot & { readonly name: string })[];
  /** Pixels per metre. */
  readonly scale: number;
  /** The height of the text in pixels. */
  readonly height: number;
  /** The width of a text in pixels. */
  readonly measure: (text: string) => number;
}

/** A long street has its name again after about this many pixels. */
const REPEAT = 700;
/** Two labels with one name keep at least this distance (pixels). */
const APART = 400;
/** The straight line below a name is at least this share of the name; else the street is too bent. */
const STRAIGHT = 0.94;
/** The middle of a place name stands this many text heights below its mark. */
const BELOW = 1.25;

/** The place on a line at a distance along it. */
function placeAt(points: StreetLine["points"], along: readonly number[], s: number): Spot {
  const k = Math.max(
    along.findIndex((end) => end >= s),
    1,
  );
  const [ax, az] = points[k - 1] as readonly [number, number];
  const [bx, bz] = points[k] as readonly [number, number];
  const start = along[k - 1] as number;
  const t = (s - start) / ((along[k] as number) - start || 1);
  return { x: ax + t * (bx - ax), z: az + t * (bz - az) };
}

function lengths(points: StreetLine["points"]): number[] {
  const along = [0];
  points.forEach(([x, z], k) => {
    const before = points[k - 1];
    if (before) along.push((along[k - 1] as number) + Math.hypot(x - before[0], z - before[1]));
  });
  return along;
}

/** All labels of the world at one scale. */
export function layoutLabels(options: LabelOptions): Label[] {
  const { streets, places, scale, height, measure } = options;
  const labels: Label[] = [];
  /** Two circles along labels keep this distance (pixels). */
  const gap = 1.2 * height;
  /**
   * Those circles so far, by squares: a circle too near is in the same square or in one beside it.
   * The squares are a little larger than the distance, so that rounding does not matter.
   */
  const taken = new Map<string, (readonly [x: number, y: number])[]>();
  const square = (x: number, y: number) =>
    [Math.floor(x / (1.01 * gap)), Math.floor(y / (1.01 * gap))] as const;
  const isFree = (x: number, y: number) => {
    const [column, row] = square(x, y);
    return [-1, 0, 1].every((right) =>
      [-1, 0, 1].every((below) =>
        (taken.get(`${column + right} ${row + below}`) ?? []).every(
          ([ox, oy]) => Math.hypot(x - ox, y - oy) >= gap,
        ),
      ),
    );
  };

  function add(label: Label, width: number): void {
    const [cos, sin] = [Math.cos(label.angle), Math.sin(label.angle)];
    const steps = Math.ceil(width / height);
    const circles = Array.from({ length: steps + 1 }, (_, k) => {
      const along = (k / steps - 0.5) * width;
      return [label.x * scale + along * cos, label.z * scale + along * sin] as const;
    });
    if (!circles.every(([x, y]) => isFree(x, y))) return;
    labels.push(label);
    for (const circle of circles) {
      const key = square(...circle).join(" ");
      const there = taken.get(key);
      if (there) there.push(circle);
      else taken.set(key, [circle]);
    }
  }

  for (const { name, x, z } of places) {
    add({ name, x, z: z + (BELOW * height) / scale, angle: 0 }, measure(name));
  }

  const lines = streets
    .map(({ name, points }) => ({ name, points, along: lengths(points) }))
    .map((line) => ({ ...line, length: line.along.at(-1) as number }))
    .sort((one, other) => other.length - one.length);
  for (const { name, points, along, length } of lines) {
    const width = measure(name);
    if (length * scale < width) continue;
    const count = Math.max(1, Math.floor((length * scale) / REPEAT));
    for (let k = 0; k < count; k++) {
      const s = ((k + 0.5) / count) * length;
      const half = width / scale / 2;
      const from = placeAt(points, along, s - half);
      const to = placeAt(points, along, s + half);
      const [dx, dz] = [to.x - from.x, to.z - from.z];
      if (Math.hypot(dx, dz) < 2 * half * STRAIGHT) continue;
      const [x, z] = [(from.x + to.x) / 2, (from.z + to.z) / 2];
      const near = labels.some(
        (label) => label.name === name && Math.hypot(label.x - x, label.z - z) * scale < APART,
      );
      if (near) continue;
      const upright = dx < 0 || (dx === 0 && dz < 0) ? Math.PI : 0;
      const angle = Math.atan2(dz, dx) + (dz < 0 ? upright : -upright);
      add({ name, x, z, angle }, width);
    }
  }
  return labels;
}
