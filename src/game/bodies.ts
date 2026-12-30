// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The one list of everything solid that is no part of the map's houses and trees: cars, people, the
 * player and the picnic. Whoever asks names the kinds that do not count for them, so a new kind
 * counts everywhere until somebody leaves it out. Pure.
 */
import type { CarPose } from "../car/session";
import type { VehicleSpec } from "../car/spec";
import {
  boxContact,
  circleOutOfBox,
  type Box,
  type CarBox,
  type Velocity,
} from "../cars/collision";
import { PICNIC_HALF_SIZE } from "../picnic/placement";
import type { PicnicState } from "../picnic/state";
import { landingSpot } from "../plane/landing";
import { clearOfBoxes, peopleBoxes, type Solid } from "../police/space";
import { RADIUS } from "./walker";
import type { Footing } from "./walkerPlace";

export type Body = Box & Velocity & Pick<Solid, "round"> & Partial<Pick<CarBox, "height">>;

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** The vehicle of the player, driven or left. */
export interface OwnVehicle {
  readonly car: CarPose & { readonly speed: number };
  readonly spec: Pick<VehicleSpec, "length" | "width">;
}

/** Where each kind is now. */
export interface BodySources {
  /** The traffic cars on their lanes. */
  readonly traffic: () => readonly Body[];
  /** The thrown cars; `low` is false while one flies over the others. A `flat` one stops nobody. */
  readonly wrecks: () => readonly (Body & { readonly low: boolean; readonly flat?: boolean })[];
  readonly vehicle: () => OwnVehicle;
  /** The parked cars that stand, and the railings of bridges. The car grid has them too. */
  readonly parked: () => readonly Box[];
  readonly police: () => readonly Body[];
  /** The people in the streets, and the drivers of hit cars. */
  readonly people: () => readonly Spot[];
  /** The player's figure. */
  readonly walker: () => Spot;
  readonly picnic: () => PicnicState;
  /** REQ-104: the vehicles and the figures of the other players (others.ts). */
  readonly others?: () => readonly Body[];
}

export type BodyKind = keyof BodySources;
export type BodiesNow = (options?: { readonly without: readonly BodyKind[] }) => Body[];

/** The blanket of a picnic while it lies there. */
export function blanketOf(picnic: PicnicState): Box | undefined {
  if (picnic.phase === "idle") return undefined;
  const { x, z, yaw } = picnic.site;
  return { x, z, heading: yaw, halfLength: PICNIC_HALF_SIZE, halfWidth: PICNIC_HALF_SIZE };
}

const standing = (box: Box): Body => ({ ...box, speed: 0 });
export const vehicleBox = ({ car: { x, z, heading, speed }, spec }: OwnVehicle): Body => ({
  ...{ x, z, heading, speed, halfLength: spec.length / 2, halfWidth: spec.width / 2 },
});
export const figureBox = ({ x, z }: Spot): Body => ({
  ...{ x, z, heading: 0, speed: 0, halfLength: RADIUS, halfWidth: RADIUS },
});

export function createBodies(sources: BodySources): BodiesNow {
  const kinds: Record<BodyKind, () => readonly Body[]> = {
    traffic: sources.traffic,
    wrecks: () => sources.wrecks().filter(({ low, flat }) => low && !flat),
    vehicle: () => [vehicleBox(sources.vehicle())],
    parked: () => sources.parked().map(standing),
    police: sources.police,
    people: () => peopleBoxes(sources.people()),
    walker: () => [figureBox(sources.walker())],
    picnic() {
      const blanket = blanketOf(sources.picnic());
      return blanket ? [standing(blanket)] : [];
    },
    others: sources.others ?? (() => []),
  };
  return ({ without } = { without: [] }) =>
    (Object.keys(kinds) as BodyKind[])
      .filter((kind) => !without.includes(kind))
      .flatMap((kind) => kinds[kind]());
}

/** A round thing moved out of each body in turn; the same place when it touches none. */
export function outOfBodies(place: Spot, radius: number, bodies: readonly Box[]): Spot {
  return bodies.reduce((at, body) => circleOutOfBox(at.x, at.z, radius, body) ?? at, place);
}

/** A place that a body would only just touch counts as clear of it (m). */
const TOUCH = 1e-6;

/** True when a round thing at a place touches none of the bodies. */
export const clearOfBodies = ({ x, z }: Spot, radius: number, bodies: readonly Box[]): boolean =>
  !bodies.some((body) => {
    // Most bodies are far away: that takes no angles.
    const reach = radius + body.halfLength + body.halfWidth;
    if (Math.abs(x - body.x) >= reach || Math.abs(z - body.z) >= reach) return false;
    return circleOutOfBox(x, z, radius - TOUCH, body) !== undefined;
  });

/** True when the straight way between two places crosses a railing or a fence: only they have no width. */
export function overRailing(from: Spot, to: Spot, bodies: readonly Box[]): boolean {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const way: Box = {
    ...{ x: from.x + dx / 2, z: from.z + dz / 2, heading: Math.atan2(dx, dz) },
    ...{ halfLength: Math.hypot(dx, dz) / 2, halfWidth: 0 },
  };
  return bodies.some((body) => body.halfWidth === 0 && boxContact(way, body) !== undefined);
}

/** Half the square that the figure needs (m). */
const FIGURE = { long: RADIUS, wide: RADIUS };

/** Tells where the figure of the player fits between everything that is there now. */
export function figureFits(bodiesNow: BodiesNow): (x: number, z: number) => boolean {
  const bodies = bodiesNow({ without: ["walker"] });
  return (x, z) => clearOfBoxes(bodies, { x, z, heading: 0 }, 0, FIGURE);
}

/**
 * Out of a house (REQ-065): at its door, or on the nearest free place when something is there or a
 * fence is too near, but not behind that fence (CR-09).
 */
export function stepOut(
  door: Spot,
  bodiesNow: BodiesNow,
  { isClear, canReach }: Pick<Footing, "isClear" | "canReach">,
): Spot {
  const fits = figureFits(bodiesNow);
  if (fits(door.x, door.z) && isClear(door.x, door.z)) return door;
  const isFree = canReach(door);
  return landingSpot(door, (x, z) => isFree(x, z) && fits(x, z)) ?? door;
}
