// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-105: the place and the size of the tank garage, from docs/split-screen-design.md (section 6).
 * All lengths are in metres. `along` counts from the middle of the house towards the door and out of
 * it, and `across` counts to the left of who looks out. Pure, and without the picture.
 */
import type { CarPose } from "../../car/session";
import { tank } from "../../car/spec";
import type { Box, CarBox } from "../../cars/collision";

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** The middle of the house. The door looks along the heading, which is that of a car. */
export const GARAGE = { x: -61.7, z: -350.1, heading: (59.7 * Math.PI) / 180 } as const;
/** The height is that of the walls; the flat roof lies on them. */
export const HOUSE = { length: 11, width: 6.2, height: 5.1, wall: 0.2 } as const;
/** The free ground before the door. */
export const FORECOURT = 12;
/** The opening. The door hangs before the wall, so the gun of the tank fits behind it. */
export const DOOR = { width: 4.6, height: 4.45, thick: 0.08 } as const;
/** E opens the door within this way to it. */
export const DOOR_REACH = 5;

/** Front and back wall are thinner than the others: the tank needs nearly the whole length. */
export const THIN_WALL = 0.14;
const FRONT = HOUSE.length / 2;
/** The middle of the tank before and after its way. */
export const TANK_IN = -1.49;
export const TANK_OUT = 10.2;
/** The tank stops for whoever is this close to its way: before its bow, and beside its tracks. */
const CARE = { from: 0.05, ahead: 0.5, beside: 0.3 } as const;

const sin = Math.sin(GARAGE.heading);
const cos = Math.cos(GARAGE.heading);

export const placeAt = (along: number, across: number): Spot => ({
  x: GARAGE.x + along * sin + across * cos,
  z: GARAGE.z + along * cos - across * sin,
});

/** The same place seen from the house. */
export function seenFromHouse({ x, z }: Spot): { readonly along: number; readonly across: number } {
  const [dx, dz] = [x - GARAGE.x, z - GARAGE.z];
  return { along: dx * sin + dz * cos, across: dx * cos - dz * sin };
}

/** From a place to the nearest point of the closed door. */
export function doorGap(from: Spot): number {
  const { along, across } = seenFromHouse(from);
  return Math.hypot(along - FRONT, Math.max(0, Math.abs(across) - DOOR.width / 2));
}

/** The floor of the house and the forecourt: no grass grows there. */
export function onGarageGround(x: number, z: number): boolean {
  const { along, across } = seenFromHouse({ x, z });
  return along >= -FRONT && along <= FRONT + FORECOURT && Math.abs(across) <= HOUSE.width / 2;
}

/** A box between two places along the house, `wide` across it. */
const between = (from: number, to: number, across: number, wide: number): Box => ({
  ...placeAt((from + to) / 2, across),
  ...{ heading: GARAGE.heading, halfLength: (to - from) / 2, halfWidth: wide / 2 },
});
const solid = (box: Box, height: number): CarBox => ({ ...box, height });

/** What a wall is on the ground: two sides, the back, and what is left of the front. */
export function wallBoxes(): readonly CarBox[] {
  const { width, wall, height } = HOUSE;
  const beside = (width - DOOR.width) / 2;
  return [
    ...[-1, 1].flatMap((side) => [
      between(-FRONT, FRONT, (side * (width - wall)) / 2, wall),
      between(FRONT - THIN_WALL, FRONT, (side * (width - beside)) / 2, beside),
    ]),
    between(-FRONT, -FRONT + THIN_WALL, 0, width),
  ].map((box) => solid(box, height));
}

export const doorBox = (): CarBox =>
  solid(between(FRONT, FRONT + DOOR.thick, 0, DOOR.width), DOOR.height);

export const tankPose = (along: number): CarPose => ({
  ...placeAt(along, 0),
  heading: GARAGE.heading,
});
export const tankBox = (along: number): CarBox => ({
  ...{ ...tankPose(along), halfLength: tank.length / 2 },
  ...{ halfWidth: tank.width / 2, height: tank.height },
});

/** The ground that the tank still needs on its way out: from its bow to the end of its place. */
export const wayOut = (along: number): Box =>
  between(
    along + tank.length / 2 + CARE.from,
    TANK_OUT + tank.length / 2 + CARE.ahead,
    0,
    tank.width + 2 * CARE.beside,
  );
