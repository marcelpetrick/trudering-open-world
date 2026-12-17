// SPDX-License-Identifier: GPL-3.0-or-later
import type { Collider, Point } from "../game/collision";

export const PICNIC_HALF_SIZE = 0.8;
const WALKER_FROM_CENTER = 0.56;

export interface PicnicSite extends Point {
  readonly yaw: number;
  readonly ground: (x: number, z: number) => number;
}

export function picnicPoint(site: PicnicSite, side: number, front: number) {
  const x = site.x + side * Math.cos(site.yaw) + front * Math.sin(site.yaw);
  const z = site.z - side * Math.sin(site.yaw) + front * Math.cos(site.yaw);
  return { x, y: site.ground(x, z), z };
}

export function picnicSeats(site: PicnicSite) {
  const seat = (side: -1 | 1) => ({
    ...picnicPoint(site, side * 0.57, 0.38),
    // Look in towards the saucer and the middle of the party.
    heading: site.yaw + Math.atan2(-side * 0.17, -0.16),
  });
  return [seat(-1), seat(1)] as const;
}

export function picnicSite(
  walker: Point & { heading: number },
  ground: PicnicSite["ground"],
  collision: Collider,
): PicnicSite {
  const create = (yaw: number): PicnicSite => ({
    x: walker.x + WALKER_FROM_CENTER * Math.sin(yaw),
    z: walker.z + WALKER_FROM_CENTER * Math.cos(yaw),
    yaw,
    ground,
  });
  const forward = create(walker.heading);
  const edge = [-PICNIC_HALF_SIZE, 0, PICNIC_HALF_SIZE];
  for (const site of [
    forward,
    create(walker.heading + Math.PI / 2),
    create(walker.heading - Math.PI / 2),
    create(walker.heading + Math.PI),
  ]) {
    if (
      edge.every((side) =>
        edge.every((front) => {
          const { x, z } = picnicPoint(site, side, front);
          return !collision.insideFootprint(x, z) && collision.clearance(x, z, 0.05) >= 0.05;
        }),
      )
    ) {
      return site;
    }
  }
  return forward;
}
