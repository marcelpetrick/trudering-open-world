// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-065: the camera in a house: over the shoulder of the player, and never in a wall. */
import type { Orbit, Vec3 } from "../game/orbitCamera";

/** Height of the point it looks at above the feet (m). */
const EYE = 1.5;
/** Its distance is this share of the distance outside, within these limits (m). */
const SHARE = 0.42;
const NEAREST = 1;
const FARTHEST = 4.5;
/** To the right of the player (m). */
const SHOULDER = 0.3;
/** Nearer than this (m) the figure would fill the picture, so it is hidden. */
export const HIDE = 0.65;
const STEP = 0.05;
/** How fast it moves back out (1/s); it comes in at once. */
const EASE = 3.5;

export function createRoomCamera(airAt: (x: number, y: number, z: number) => boolean) {
  let distance: number | undefined;
  /** The free way from a point along a direction, at most `most`. */
  function free(from: Vec3, dx: number, dy: number, dz: number, most: number): number {
    let way = 0;
    while (way < most) {
      const next = Math.min(most, way + STEP);
      if (!airAt(from.x + dx * next, from.y + dy * next, from.z + dz * next)) return way;
      way = next;
    }
    return way;
  }
  return {
    /** Where the camera stands for a player with the feet at `feet`; the yaw is that of the house. */
    place({ yaw, pitch, distance: outside }: Orbit, feet: Vec3, seconds: number) {
      const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
      const head = { x: feet.x, y: feet.y + EYE, z: feet.z };
      const aside = free(head, -cos, 0, sin, SHOULDER);
      const look = { x: head.x - cos * aside, y: head.y, z: head.z + sin * aside };
      const flat = Math.cos(pitch);
      const wish = Math.min(FARTHEST, Math.max(NEAREST, outside * SHARE));
      let most = free(look, -sin * flat, Math.sin(pitch), -cos * flat, wish);
      // It must see the head as well, not only the point beside it.
      const rise = Math.sin(pitch);
      /** Only for a way above 0, so the camera is never in the head itself. */
      const sees = (way: number) => {
        const from = {
          x: look.x - sin * flat * way,
          y: look.y + rise * way,
          z: look.z - cos * flat * way,
        };
        const [dx, dy, dz] = [head.x - from.x, head.y - from.y, head.z - from.z];
        const far = Math.hypot(dx, dy, dz);
        return free(from, dx / far, dy / far, dz / far, far) >= far;
      };
      while (most > STEP && !sees(most)) most -= STEP * 2;
      most = Math.max(0, most);
      const eased =
        distance === undefined
          ? most
          : distance + (most - distance) * (1 - Math.exp(-EASE * seconds));
      distance = Math.min(most, eased);
      return {
        x: look.x - sin * flat * distance,
        y: look.y + rise * distance,
        z: look.z - cos * flat * distance,
        look,
        distance,
        hidden: distance < HIDE,
      };
    },
  };
}
