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
  /** Shops and schools, where their marks stand: their names come first. */
  readonly places: readonly (Spot & { readonly name: string })[];
  /** Marks that no name may cover, with half of their size in pixels. */
  readonly marks?: readonly (Spot & { readonly half: number })[];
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
/**
 * The middle of a place name stands this many text heights below its mark, or else above it. Where
 * both are taken, it starts this far right of the middle of the mark, or ends this far left of it.
 */
const BESIDE = 1.75;
const SIDES = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
] as const;
/** A street name that has no room moves along its street by these distances (pixels). */
const ALONG = [0, -60, 60, -120, 120] as const;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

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

/** The name in the middle of a stretch of its street, upright; undefined where the street bends. */
function onStreet(
  { name, points, along }: { name: string; points: StreetLine["points"]; along: number[] },
  middle: number,
  half: number,
): Label | undefined {
  const from = placeAt(points, along, middle - half);
  const to = placeAt(points, along, middle + half);
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  if (Math.hypot(dx, dz) < 2 * half * STRAIGHT) return undefined;
  const upright = dx < 0 || (dx === 0 && dz < 0) ? Math.PI : 0;
  const angle = Math.atan2(dz, dx) + (dz < 0 ? upright : -upright);
  return { name, x: (from.x + to.x) / 2, z: (from.z + to.z) / 2, angle };
}

/** All labels of the world at one scale. */
export function layoutLabels(options: LabelOptions): Label[] {
  const { streets, places, marks = [], scale, height, measure } = options;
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

  function take(circle: readonly [x: number, y: number]): void {
    const key = square(...circle).join(" ");
    const there = taken.get(key);
    if (there) there.push(circle);
    else taken.set(key, [circle]);
  }

  /** Adds the label when it covers nothing, and says if it did. */
  function add(label: Label, width: number): boolean {
    const [cos, sin] = [Math.cos(label.angle), Math.sin(label.angle)];
    const steps = Math.ceil(width / height);
    const circles = Array.from({ length: steps + 1 }, (_, k) => {
      const along = (k / steps - 0.5) * width;
      return [label.x * scale + along * cos, label.z * scale + along * sin] as const;
    });
    if (!circles.every(([x, y]) => isFree(x, y))) return false;
    labels.push(label);
    circles.forEach(take);
    return true;
  }

  for (const { x, z, half } of marks) {
    // Five circles cover a mark: one in the middle and one in each corner.
    const corner = half - gap / 2;
    take([x * scale, z * scale]);
    for (const [right, below] of CORNERS) {
      take([x * scale + right * corner, z * scale + below * corner]);
    }
  }
  for (const { name, x, z } of places) {
    const width = measure(name);
    const beside = BESIDE * height;
    SIDES.some(([right, below]) => {
      const [dx, dy] = [right * (beside + width / 2), below * beside];
      return add({ name, x: x + dx / scale, z: z + dy / scale, angle: 0 }, width);
    });
  }

  const lines = streets
    .map(({ name, points }) => ({ name, points, along: lengths(points) }))
    .map((line) => ({ ...line, length: line.along.at(-1) as number }))
    .sort((one, other) => other.length - one.length);
  for (const line of lines) {
    const { name, length } = line;
    const width = measure(name);
    if (length * scale < width) continue;
    const half = width / scale / 2;
    const count = Math.max(1, Math.floor((length * scale) / REPEAT));
    for (let k = 0; k < count; k++) {
      ALONG.some((shift) => {
        const middle = ((k + 0.5) / count) * length + shift / scale;
        if (shift !== 0 && (middle < half || middle > length - half)) return false;
        const label = onStreet(line, middle, half);
        if (!label) return false;
        const near = labels.some(
          ({ name: other, x, z }) =>
            other === name && Math.hypot(label.x - x, label.z - z) * scale < APART,
        );
        return !near && add(label, width);
      });
    }
  }
  return labels;
}
