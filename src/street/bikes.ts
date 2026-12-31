// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: where the bicycles to borrow stand. Pure rule on the data of the map, so the places are the
 * same each time. First come the places where people leave bicycles: the station, schools, churches,
 * play equipment, sports grounds, shops, bus stops and benches. Then single ones fill the gaps, beside
 * front doors and along the walks, until nobody who walks past houses is far from one (bikeWays.ts).
 * Each stands where nothing is in the way, and in nobody's way. The game reads the places once after
 * its first picture, in small steps (src/game/borrowBike.ts).
 */
import type { Steps } from "../guard/steps";
import type { HouseDoor } from "../inside/doors";
import type { Place } from "../missions/places";
import type { WalkGraph } from "../npc/graph";
import type { RoadSurface } from "../roads/height";
import { layWalks, openPoints, type WalkPoint, type Walks } from "./bikeWays";
import { createCells, type Cells, type Spot } from "./cells";
import type { BarrierRecord, StreetLifeData } from "./furniture";
import { nearWalk } from "./ramps";

/** Where a bicycle stands. The heading is that of a car: 0 faces +z, a quarter turn faces +x. */
export interface BikePlace {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** It leans so much more on its stand than the model does (radians). */
  readonly lean: number;
  readonly at: BikeSpotKind;
}
export type BikeSpotKind =
  "station" | "school" | "church" | "playground" | "sport" | "shop" | "stop" | "park" | "house";

type Door = Pick<HouseDoor, "x" | "z" | "heading" | "garage" | "width">;

export interface BikeSites {
  readonly street: Pick<
    StreetLifeData,
    "benches" | "busStops" | "fences" | "goals" | "hoops" | "play" | "tables"
  >;
  readonly places: readonly Pick<Place, "kind" | "x" | "z" | "visit">[];
  readonly doors: readonly Door[];
  readonly walk: Pick<WalkGraph, "xs" | "zs" | "edges">;
  /** All trees and bushes; a car drives through a bush, but a bicycle does not stand in one. */
  readonly plants: readonly Spot[];
  /** Where a race or another part of the game needs the ground (src/modes/bikeGrounds.ts). */
  readonly grounds: readonly Ground[];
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
/**
 * The groups at each place of a kind: how many bicycles stand in each one, how far from the place at
 * most (m), and from another group at least (m). The first group of a place with others near it is
 * left out.
 */
const NAMED: Readonly<
  Record<
    Exclude<BikeSpotKind, "house">,
    { readonly sizes: readonly number[]; readonly reach: number; readonly apart: number }
  >
> = {
  station: { sizes: [8, 7, 6, 5], reach: 60, apart: 4 },
  school: { sizes: [6, 5, 4], reach: 50, apart: 5 },
  church: { sizes: [4, 2], reach: 45, apart: 6 },
  playground: { sizes: [3, 2], reach: 45, apart: 20 },
  sport: { sizes: [5, 3], reach: 60, apart: 30 },
  shop: { sizes: [3, 2], reach: 40, apart: 8 },
  stop: { sizes: [2], reach: 38, apart: 12 },
  park: { sizes: [2], reach: 30, apart: 60 },
};
/**
 * The gaps between them: nobody on foot has a longer way than `within` (m) to a bicycle, where one
 * fits. This number alone decides how many fill the gaps beside houses: 58 gives about 950, 66 about
 * 850, 74 about 730 and 82 about 640. With 66 half of the way is within 30 m, and 95 % within 60 m.
 */
const GAPS = [
  { at: "house", within: 66 },
  { at: "park", within: 110 },
] as const;
/** The next one stands at most `within` less this (m) ahead, as it seldom fits right there. */
const SLACK = 14;
/** So near (m) to the place where one is wanted it is looked for. */
const ROUND = 22;
/** Where no walk leads to one of these, its bicycles stand so far (m) round it. */
const OPEN: readonly BikeSpotKind[] = ["shop", "stop"];
const RINGS = [6, 10, 14, 18, 22, 26, 30];
/** Where none fits, none fits so near to it either (m). */
const BARREN = 8;
/** The first look goes to a front door at so many places, else to the edge of the walk. */
const AT_DOORS = 0.6;

/** From the middle line of the walk to the middle of the bicycle (m), the nearest first. */
const BESIDE = [1.9, 2.3, 2.8, 3.4, 4];
/** The middle of a bicycle is at least so far (m) from every walk, so people pass its wheel. */
const FROM_WALK = 1.8;
/** From one bicycle of a row to the next (m). */
const ROW = 0.75;
/** Free room round a bicycle (m), and ahead of the whole row, so that it can ride off. */
const ROOM = 0.35;
const AHEAD = 5;
/** People leave them a little askew: one in a row, and one that stands alone (radians). */
const ASKEW = { row: 0.1, alone: 0.35 } as const;
const LEAN = 0.09;
/** No bicycle so near (m) to these. */
const FROM = { door: 3, visit: 4, gate: 3.5, plant: 1.8, stop: 5, start: 40 } as const;
/** A garage has its drive ahead of it, so long and so much wider than the door (m). */
const DRIVE = { length: 14, beside: 1 } as const;
/**
 * Beside a front door: so far along the wall from its middle and out of the wall (m). The door is at
 * most `reach` from the walk.
 */
const AT_DOOR = { along: [3.1, 3.8, 4.6], out: 0.8, reach: 14 } as const;
/** A front door so near (m) makes a walk one along houses. */
const HOME = 25;
/** A square of the lists (m), and so many things go into them in one step. */
const CELL = 16;
const SLICE = 400;

/** Ground that a part of the game needs: no bicycle stands within `radius` (m), at most `WIDEST`. */
export interface Ground extends Spot {
  readonly radius: number;
}
export const WIDEST = 20;

const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const direction = (heading: number) => [Math.sin(heading), Math.cos(heading)] as const;

/** Always the same number from 0 to 1 for a place; `which` gives it another one. */
function chance({ x, z }: Spot, which: number): number {
  let mixed =
    Math.imul(Math.round(x * 10), 374_761_393) ^ Math.imul(Math.round(z * 10), 668_265_263);
  mixed = Math.imul(mixed ^ (mixed >>> 13) ^ Math.imul(which, 974_711), 1_274_126_177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 2 ** 32;
}
/** From -1 to 1. */
const either = (spot: Spot, which: number) => 2 * chance(spot, which) - 1;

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
function onDrive({ x, z }: Spot, door: Door): boolean {
  const [sin, cos] = direction(door.heading);
  const [dx, dz] = [x - door.x, z - door.z];
  // The heading goes into the house.
  const out = -(dx * sin + dz * cos);
  const aside = Math.abs(dx * cos - dz * sin);
  return out > 0 && out < DRIVE.length && aside < door.width / 2 + DRIVE.beside;
}

/** The places where people leave bicycles, the most important kinds first. */
function anchorsOf({ places, street }: BikeSites): Anchor[] {
  const of = (at: BikeSpotKind, spots: readonly Spot[]) =>
    spots.map(({ x, z }): Anchor => ({ at, x, z }));
  const sites = (at: BikeSpotKind, list: readonly (readonly [number, number, ...unknown[]])[]) =>
    list.map(([x, z]): Anchor => ({ at, x, z }));
  const visits = (wanted: (kind: Place["kind"]) => boolean) =>
    places.filter(({ kind }) => wanted(kind)).map(({ visit }) => visit);
  return [
    ...LANDMARKS,
    ...of(
      "school",
      visits((kind) => kind === "school"),
    ),
    ...sites("playground", street.play ?? []),
    ...sites("sport", [...street.goals, ...street.hoops, ...street.tables]),
    ...of(
      "shop",
      visits((kind) => kind !== "school" && kind !== "car_repair"),
    ),
    ...of("stop", street.busStops),
    ...sites("park", street.benches),
  ];
}

/** The points round a place that no walk leads to, the nearest first; `way` goes round it. */
const roundOf = ({ x, z }: Spot) =>
  RINGS.flatMap((far) =>
    Array.from({ length: 8 }, (_, eighth) => {
      const way = (eighth * Math.PI) / 4;
      return { x: x + far * Math.cos(way), z: z - far * Math.sin(way), way };
    }),
  );

/** The map in lists that answer fast. */
interface Around {
  readonly doors: Cells<Door>;
  readonly plants: Cells<Spot>;
  readonly gates: Cells<Spot>;
  readonly visits: Cells<Spot>;
  readonly stops: Cells<Spot>;
  readonly grounds: Cells<Ground>;
  readonly edges: Cells<BikeSites["walk"]["edges"][number]>;
}

function* listsOf({ doors, plants, street, places, walk, grounds }: BikeSites): Steps<Around> {
  function* fill<T extends Spot>(items: readonly T[]): Steps<Cells<T>> {
    const cells = createCells<T>(CELL);
    for (const [index, item] of items.entries()) {
      cells.add(item, item);
      if (index % SLICE === SLICE - 1) yield;
    }
    return cells;
  }
  const edges: Around["edges"] = createCells(CELL);
  for (const [index, edge] of walk.edges.entries()) {
    const [ax, az] = [walk.xs[edge.a] as number, walk.zs[edge.a] as number];
    const [dx, dz] = [(walk.xs[edge.b] as number) - ax, (walk.zs[edge.b] as number) - az];
    // A walk is in the list at each of its ends and every few metres between them.
    const count = Math.ceil(edge.length / EDGE);
    for (let i = 0; i <= count; i++)
      edges.add(edge, { x: ax + (dx * i) / count, z: az + (dz * i) / count });
    if (index % SLICE === SLICE - 1) yield;
  }
  return {
    edges,
    doors: yield* fill(doors),
    plants: yield* fill(plants),
    gates: yield* fill(street.fences.flatMap(gatesOf)),
    visits: yield* fill(places.map(({ visit }) => visit)),
    stops: yield* fill(street.busStops),
    grounds: yield* fill(grounds),
  };
}
/** From one entry of a walk in the list to the next (m). */
const EDGE = 4;

/** Finds the places, each one in a step of its own. */
export function* placeBikes(sites: BikeSites): Steps<readonly BikePlace[]> {
  const { contains, surfaceAt, isFree, start, walk } = sites;
  const around = yield* listsOf(sites);
  const isHome = (spot: Spot) => around.doors.near(spot, HOME).some(({ garage }) => !garage);
  const walks: Walks = yield* layWalks(walk, isHome);
  const found: BikePlace[] = [];
  const standing = createCells<BikePlace>(CELL);

  /** Nothing is in the way of this bicycle, and it is in the way of nobody. */
  function fits(bike: BikePlace): boolean {
    const { x, z, heading } = bike;
    const isNear = (spots: Cells<Spot>, room: number) => spots.near(bike, room).length > 0;
    const near = {
      ...walk,
      edges: around.edges.near(bike, FROM_WALK + EDGE),
    };
    if (
      gap(bike, start) < FROM.start ||
      nearWalk(near)(x, z, FROM_WALK) ||
      isNear(around.doors, FROM.door) ||
      isNear(around.plants, FROM.plant) ||
      isNear(around.gates, FROM.gate) ||
      isNear(around.visits, FROM.visit) ||
      isNear(around.stops, FROM.stop) ||
      around.grounds.near(bike, WIDEST).some((ground) => gap(ground, bike) < ground.radius) ||
      around.doors.near(bike, 2 * CELL).some((door) => door.garage && onDrive(bike, door))
    )
      return false;
    const [sin, cos] = direction(heading);
    const { length, width } = BIKE;
    for (const along of [-1, 0, 1])
      for (const across of [-1, 1]) {
        const px = x + (along * sin * length) / 2 + (across * cos * width) / 2;
        const pz = z + (along * cos * length) / 2 - (across * sin * width) / 2;
        if (!contains(px, pz) || surfaceAt(px, pz) !== "other") return false;
      }
    const ahead = AHEAD / 2;
    return isFree(x + sin * ahead, z + cos * ahead, heading, length + AHEAD, width + 2 * ROOM);
  }

  /** The bicycles of a row beside a point of a walk; they face the walk. */
  function rowAt(spot: Spot, way: number, size: number, at: BikeSpotKind, apart: number) {
    for (const side of [1, -1])
      for (const beside of BESIDE) {
        const facing = way - (side * Math.PI) / 2;
        const [[sin, cos], [ahead, aside]] = [direction(facing), direction(way)];
        const middle = { x: spot.x - sin * beside, z: spot.z - cos * beside };
        if (standing.near(middle, apart + (size * ROW) / 2).length > 0) continue;
        const bikes = Array.from({ length: size }, (_, index): BikePlace => {
          const along = (index - (size - 1) / 2) * ROW;
          const place = { x: middle.x + ahead * along, z: middle.z + aside * along };
          return askew({ ...place, heading: facing, at }, size > 1 ? ASKEW.row : ASKEW.alone);
        });
        if (bikes.every(fits)) return bikes;
      }
    return undefined;
  }

  /** The row that is nearest to a place, with a step for each point of a walk that it tries. */
  function* rowNear(
    place: Spot,
    reach: number,
    size: number,
    at: BikeSpotKind,
    apart: number,
  ): Steps<readonly BikePlace[] | undefined> {
    const beside = walks
      .near(place, reach)
      .filter(({ crossing }) => !crossing)
      .flatMap(({ x, z, way, piece }) => {
        const [sin, cos] = direction(way);
        return [-1, 0, 1].map((third) => {
          const along = (third * piece) / 3;
          const spot = { x: x + along * sin, z: z + along * cos };
          return { ...spot, way, far: gap(spot, place) };
        });
      })
      .sort((one, other) => one.far - other.far);
    const spots = beside.length === 0 && OPEN.includes(at) ? roundOf(place) : beside;
    for (const spot of spots) {
      const row = rowAt(spot, spot.way, size, at, apart);
      if (row) return row;
      yield;
    }
    return undefined;
  }

  /** One at the wall beside a front door, which is open to the walk. */
  function atDoor(point: WalkPoint): BikePlace[] | undefined {
    for (const door of around.doors.near(point, AT_DOOR.reach)) {
      const [sin, cos] = direction(door.heading);
      for (const side of door.garage ? [] : [1, -1])
        for (const along of AT_DOOR.along) {
          const spot = {
            x: door.x - sin * AT_DOOR.out + side * cos * along,
            z: door.z - cos * AT_DOOR.out - side * sin * along,
          };
          const way = gap(spot, point);
          const to = Math.atan2(point.x - spot.x, point.z - spot.z);
          const middle = [(spot.x + point.x) / 2, (spot.z + point.z) / 2] as const;
          if (standing.near(spot, 2).length > 0 || !isFree(...middle, to, way, 2 * ROOM)) continue;
          for (const turn of [1, -1]) {
            const heading = door.heading + (turn * Math.PI) / 2;
            const bike = askew({ ...spot, heading, at: "house" }, ASKEW.row);
            if (fits(bike)) return [bike];
          }
        }
    }
    return undefined;
  }

  function put(bikes: readonly BikePlace[]) {
    for (const bike of bikes) {
      found.push(bike);
      standing.add(bike, bike);
    }
    walks.serve(bikes[0] as BikePlace);
  }

  for (const anchor of anchorsOf(sites)) {
    const { sizes, reach, apart } = NAMED[anchor.at as keyof typeof NAMED];
    if (standing.near(anchor, apart).length > 0) continue;
    for (const size of sizes) {
      let row: readonly BikePlace[] | undefined;
      // Where there is no room for all of them, some stand there.
      for (let some = size; !row && some > 0; some = Math.floor(some / 2)) {
        row = yield* rowNear(anchor, reach, some, anchor.at, apart);
      }
      if (row) put(row);
      yield;
    }
  }
  for (const { at, within } of GAPS) {
    const open = openPoints(walks, at === "house", within);
    for (let from = open.next(); from; from = open.next()) {
      let row: readonly BikePlace[] | undefined;
      for (let point; !row && (point = walks.ahead(from, within - SLACK)); yield) {
        const doorFirst = at === "house" && chance(point, 1) < AT_DOORS;
        row = (doorFirst ? atDoor(point) : undefined) ?? (yield* rowNear(point, ROUND, 1, at, 3));
        if (row) put(row);
        else for (const near of walks.near(point, BARREN)) near.barren = true;
      }
      // Nothing fits, or it stands a little too far away: a second one there helps nobody.
      from.givenUp = true;
    }
  }
  return found;
}

/** As somebody has left it: a little turned, and not quite upright. */
const askew = (bike: Omit<BikePlace, "lean">, most: number): BikePlace => {
  const heading = bike.heading + most * either(bike, 2);
  return { ...bike, heading: Math.atan2(...direction(heading)), lean: LEAN * chance(bike, 3) };
};
