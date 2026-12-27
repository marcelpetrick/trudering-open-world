// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: upright shapes with a flat top (boxes and poles), and the shortest way out of them.
 * Pure. The game loads it with the balloons (REQ-096); until then only the tests use it.
 */

/** An upright box from above: its middle, the unit direction of its length and its half sizes (m). */
export interface Upright {
  readonly x: number;
  readonly z: number;
  readonly along: readonly [x: number, z: number];
  readonly halfLength: number;
  readonly halfWidth: number;
}

/** How far a place is beside a shape (m, below 0 inside it), and the level unit way out of it. */
export interface Beside {
  readonly out: number;
  readonly hx: number;
  readonly hz: number;
}

/** How far a place is from the surface of a shape (m, below 0 inside it), and the unit way out. */
export interface Away {
  readonly away: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}

/**
 * The distance to a corner of two sides, by how far a place is beyond each of them, and the share of
 * each side in the way out. Beyond one side or none, the side with more room counts alone.
 */
function corner(a: number, b: number): readonly [away: number, a: number, b: number] {
  if (a <= 0 || b <= 0) return a > b ? [a, 1, 0] : [b, 0, 1];
  const away = Math.hypot(a, b);
  return [away, a / away, b / away];
}

export function besideBox(box: Upright, x: number, z: number): Beside {
  const [ax, az] = box.along;
  const [dx, dz] = [x - box.x, z - box.z];
  const ahead = dx * ax + dz * az;
  const aside = dx * az - dz * ax;
  const [out, a, b] = corner(Math.abs(ahead) - box.halfLength, Math.abs(aside) - box.halfWidth);
  const [forward, left] = [ahead < 0 ? -a : a, aside < 0 ? -b : b];
  return { out, hx: forward * ax + left * az, hz: forward * az - left * ax };
}

export function besidePole(dx: number, dz: number, radius: number): Beside {
  const angle = Math.atan2(dz, dx);
  return { out: Math.hypot(dx, dz) - radius, hx: Math.cos(angle), hz: Math.sin(angle) };
}

/** `over` is how far the place is above the top of the shape (m), below 0 under it. */
export function fromUpright({ out, hx, hz }: Beside, over: number): Away {
  const [away, level, up] = corner(out, over);
  return { away, nx: hx * level, ny: up, nz: hz * level };
}
