// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: where the bicycles to borrow stand. Pure rule on the data of the map, so the places are
 * the same each time: at the station, the schools, the churches, the play equipment, the shops and
 * the benches in the green. A group stands in a row beside a walk, across it, where nothing is in the
 * way. The game reads it once after its first picture, in small steps (src/game/borrowBike.ts).
 */
import type { Steps } from "../guard/steps";
import type { HouseDoor } from "../inside/doors";
import type { Place } from "../missions/places";
import type { WalkGraph } from "../npc/graph";
import type { RoadSurface } from "../roads/height";
import type { BarrierRecord, StreetLifeData } from "./furniture";
import { nearWalk } from "./ramps";

/** Where a bicycle stands. The heading is that of a car: 0 faces +z, a quarter turn faces +x. */
export interface BikePlace {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly at: BikeSpotKind;
}
export type BikeSpotKind = "station" | "school" | "church" | "playground" | "shop" | "park";

export interface BikeSites {
  readonly street: Pick<StreetLifeData, "benches" | "fences" | "play">;
  readonly places: readonly Pick<Place, "kind" | "x" | "z" | "visit">[];
  readonly doors: readonly Pick<HouseDoor, "x" | "z" | "heading" | "garage" | "width">[];
  readonly walk: Pick<WalkGraph, "xs" | "zs" | "edges">;
  /** All trees and bushes; a car drives through a bush, but a bicycle does not stand in one. */
  readonly plants: readonly Spot[];
  /** Nobody finds a bicycle right where the game starts. */
  readonly start: Spot;
  readonly contains: (x: number, z: number) => boolean;
  readonly surfaceAt: (x: number, z: number) => RoadSurface;
  /** True when a box with this middle, heading, length and width touches nothing solid. */
  readonly isFree: (
    x: number,
    z: number,
    heading: number,
    length: number,
    width: number,
  ) => boolean;
}

interface Spot {
  readonly x: number;
  readonly z: number;
}
/** What is near a place of the map. */
type Around = Pick<BikeSites, "doors" | "plants" | "walk">;
interface Anchor extends Spot {
  readonly at: BikeSpotKind;
}

/** The size of the bicycle on the ground (m); it is that of src/car/bicycleSpec.ts. */
export const BIKE = { length: 1.5, width: 0.56, height: 1 } as const;
/**
 * The station and the churches are in no list of the game. These are their forecourts (m), from the
 * places in docs/research.md; the bicycle stands of the map are there too.
 */
const LANDMARKS: readonly Anchor[] = [
  { at: "station", x: -2404, z: -1370 },
  { at: "station", x: -2334, z: -1329 },
  { at: "church", x: -314, z: 130 },
  { at: "church", x: -1228, z: -368 },
  { at: "church", x: -2048, z: 250 },
  { at: "church", x: -1932, z: -1568 },
];
/** How many groups each kind of place gets at most, and how many bicycles stand in each. */
const GROUPS: Readonly<Record<BikeSpotKind, { readonly most: number; readonly sizes: number[] }>> =
  {
    station: { most: 2, sizes: [4, 3] },
    school: { most: 3, sizes: [4, 3] },
    church: { most: 4, sizes: [2, 1] },
    playground: { most: 3, sizes: [2, 1] },
    shop: { most: 6, sizes: [2, 3, 1] },
    park: { most: 5, sizes: [1, 2] },
  };
/** From group to group, and from the start to the place of a group (m): less REACH it is 45 m. */
const APART = 90;
/** A group is at most so far from its place, and the way along the walks is looked at every so far (m). */
const REACH = 45;
const EVERY = 1.5;
/** From the middle line of the walk to the middle of the bicycle (m), the nearest first. */
const BESIDE = [1.9, 2.3, 2.8, 3.4, 4];
/** The middle of a bicycle is at least so far (m) from every walk, so people pass its wheel. */
const FROM_WALK = 1.8;
/** From one bicycle of a row to the next (m). */
const ROW = 0.75;
/** Free room round a bicycle (m), and ahead of the whole row, so that it can ride off. */
const ROOM = 0.35;
const AHEAD = 5;
/** No bicycle so near (m) to these. */
const FROM = { door: 3, visit: 4, gate: 3.5, plant: 1.8 } as const;
/** A garage has its drive ahead of it, so long and so much wider than the door (m). */
const DRIVE = { length: 14, beside: 1 } as const;

const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** The middle of each gate of a fence. */
function gatesOf({ p, gates = [] }: BarrierRecord): Spot[] {
  return gates.flatMap(([along]) => {
    let left = along;
    for (const [i, [bx, bz]] of p.slice(1).entries()) {
      const [ax, az] = p[i] as readonly [number, number];
      const length = Math.hypot(bx - ax, bz - az);
      const share = left / length;
      if (length > 0 && share <= 1)
        return [{ x: ax + (bx - ax) * share, z: az + (bz - az) * share }];
      left -= length;
    }
    return [];
  });
}

/** True on the drive before a garage. */
function onDrive({ x, z }: Spot, door: BikeSites["doors"][number]): boolean {
  const [sin, cos] = [Math.sin(door.heading), Math.cos(door.heading)];
  const [dx, dz] = [x - door.x, z - door.z];
  // The heading goes into the house.
  const out = -(dx * sin + dz * cos);
  const aside = Math.abs(dx * cos - dz * sin);
  return out > 0 && out < DRIVE.length && aside < door.width / 2 + DRIVE.beside;
}

/** The places where people leave bicycles, the kinds in turn as in GROUPS. */
function anchorsOf({ places, street }: BikeSites): Anchor[] {
  const of = (at: BikeSpotKind, spots: readonly Spot[]) =>
    spots.map(({ x, z }): Anchor => ({ at, x, z }));
  const isSchool = ({ kind }: { readonly kind: string }) => kind === "school";
  const isShop = ({ kind }: { readonly kind: string }) =>
    !isSchool({ kind }) && kind !== "car_repair";
  return [
    ...LANDMARKS,
    ...of(
      "school",
      places.filter(isSchool).map(({ visit }) => visit),
    ),
    ...of(
      "playground",
      (street.play ?? []).map(([x, z]) => ({ x, z })),
    ),
    ...of(
      "shop",
      places.filter(isShop).map(({ visit }) => visit),
    ),
    ...of(
      "park",
      street.benches.map(([x, z]) => ({ x, z })),
    ),
  ];
}

/** The rows beside the walks near a place, the nearest to it first. */
function rowsNear(anchor: Anchor, { xs, zs, edges }: BikeSites["walk"]) {
  const found: { readonly x: number; readonly z: number; readonly way: number; far: number }[] = [];
  for (const { a, b, length, crossing } of edges) {
    const [ax, az] = [xs[a] as number, zs[a] as number];
    if (crossing || gap(anchor, { x: ax, z: az }) > REACH + length) continue;
    const [dx, dz] = [((xs[b] as number) - ax) / length, ((zs[b] as number) - az) / length];
    for (let along = EVERY / 2; along < length; along += EVERY) {
      const at = { x: ax + dx * along, z: az + dz * along };
      const far = gap(anchor, at);
      if (far <= REACH) found.push({ ...at, way: Math.atan2(dx, dz), far });
    }
  }
  return found.sort((one, other) => one.far - other.far);
}

/** Finds the places. One step for each place of the map. */
export function* placeBikes(sites: BikeSites): Steps<readonly BikePlace[]> {
  const { contains, surfaceAt, isFree, doors, plants, places, start, walk } = sites;
  const gates = sites.street.fences.flatMap(gatesOf);
  const visits = places.map(({ visit }) => visit);
  const found: BikePlace[] = [];
  const rows: Anchor[] = [];

  /** Nothing is in the way of this bicycle, and it is in the way of nobody. */
  function fits(bike: Spot, heading: number, { doors, plants, walk }: Around): boolean {
    const { x, z } = bike;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const { length, width } = BIKE;
    for (const along of [-1, 0, 1])
      for (const across of [-1, 1]) {
        const [px, pz] = [
          x + (along * sin * length) / 2 + (across * cos * width) / 2,
          z + (along * cos * length) / 2 - (across * sin * width) / 2,
        ];
        if (!contains(px, pz) || surfaceAt(px, pz) === "carriageway") return false;
      }
    const isNear = (spots: readonly Spot[], room: number) =>
      spots.some((spot) => gap(spot, bike) < room);
    const ahead = AHEAD / 2;
    return (
      !isNear(doors, FROM.door) &&
      !isNear(plants, FROM.plant) &&
      !isNear(gates, FROM.gate) &&
      !isNear(visits, FROM.visit) &&
      !nearWalk(walk)(x, z, FROM_WALK) &&
      !doors.some((door) => door.garage && onDrive(bike, door)) &&
      isFree(x + sin * ahead, z + cos * ahead, heading, length + AHEAD, width + 2 * ROOM)
    );
  }

  /** The bicycles of a row whose middle is beside this point of a walk; they face the walk. */
  function rowAt(at: Spot, way: number, size: number, kind: BikeSpotKind, near: Around) {
    for (const side of [1, -1])
      for (const beside of BESIDE) {
        const heading = way - (side * Math.PI) / 2;
        const bikes = Array.from({ length: size }, (_, index): BikePlace => {
          const along = (index - (size - 1) / 2) * ROW;
          return {
            x: at.x - Math.sin(heading) * beside + Math.sin(way) * along,
            z: at.z - Math.cos(heading) * beside + Math.cos(way) * along,
            heading: Math.atan2(Math.sin(heading), Math.cos(heading)),
            at: kind,
          };
        });
        if (bikes.every((bike) => fits(bike, bike.heading, near))) return bikes;
      }
    return undefined;
  }

  for (const anchor of anchorsOf(sites)) {
    const { most, sizes } = GROUPS[anchor.at];
    const groups = rows.filter(({ at }) => at === anchor.at).length;
    if (groups >= most || [...rows, start].some((row) => gap(row, anchor) < APART)) continue;
    const size = sizes[groups % sizes.length] as number;
    const close = (spot: Spot) => gap(spot, anchor) < REACH + DRIVE.length + ROW * size;
    const { xs, zs } = walk;
    const edges = walk.edges.filter(({ a, length }) => {
      const from = { x: xs[a] as number, z: zs[a] as number };
      return gap(from, anchor) < 2 * REACH + length;
    });
    const near = {
      ...{ doors: doors.filter(close), plants: plants.filter(close) },
      walk: { xs, zs, edges },
    };
    for (const { way, ...at } of rowsNear(anchor, near.walk)) {
      const bikes = rowAt(at, way, size, anchor.at, near);
      if (!bikes) continue;
      found.push(...bikes);
      rows.push(anchor);
      break;
    }
    yield;
  }
  return found;
}
