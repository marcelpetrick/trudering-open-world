// SPDX-License-Identifier: GPL-3.0-or-later
/** Where the player stands after a flight (REQ-057). */

/** Largest distance from the point below the airplane, and the gap between two rings, in metres. */
export const LANDING_RANGE = 60;
const RING = 1;

/** The nearest free place around the point below the plane; undefined if there is none in range. */
export function landingSpot(
  below: { readonly x: number; readonly z: number },
  isFree: (x: number, z: number) => boolean,
): { x: number; z: number } | undefined {
  if (isFree(below.x, below.z)) return { x: below.x, z: below.z };
  for (let ring = RING; ring <= LANDING_RANGE; ring += RING) {
    // About one place per metre of the ring.
    const places = Math.ceil(2 * Math.PI * ring);
    for (let i = 0; i < places; i++) {
      const angle = (2 * Math.PI * i) / places;
      const x = below.x + ring * Math.sin(angle);
      const z = below.z + ring * Math.cos(angle);
      if (isFree(x, z)) return { x, z };
    }
  }
  return undefined;
}
