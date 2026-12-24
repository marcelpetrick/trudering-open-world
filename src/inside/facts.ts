// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: what the data knows of a house, read when its door opens: the walls and windows of the
 * drawn facade, the OpenStreetMap tag and the shop or school in it. The result is in the frame of
 * the house: the door is at (0, 0), +z leads into the house and +x is on the left of a person who
 * walks in, as the frame of the walker and the vehicles.
 */
import type { BufferAttribute, Mesh } from "three";
import { STOREY_HEIGHT } from "../look/facade";
import type { Place } from "../missions/places";
import type { HouseDoor } from "./doors";

/** A wall of the facade; the house lies on the left of the way from a to b seen from above. */
export interface FacadeWall {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  /** The width of a window bay (m), and how many storeys have windows. */
  readonly bay: number;
  readonly storeys: number;
  /** The wide windows of schools, halls and offices, and the French doors of the upper floors. */
  readonly concrete: boolean;
  readonly french: boolean;
  readonly shutters: boolean;
  readonly seed: number;
  /** Height of the wall (m). */
  readonly height: number;
}

export type Side = "front" | "back" | "low" | "high";
/** A window on the outline of the rooms: its middle along the side, half its width, its storey. */
export interface FacadeWindow {
  readonly side: Side;
  readonly at: number;
  readonly half: number;
  readonly storey: number;
  /** It reaches down to the floor. */
  readonly french: boolean;
}

export type HouseKind = "home" | "flats" | "school" | "shop" | "church" | "shed" | "office";
export type Goods = "bakery" | "supermarket" | "pharmacy" | "workshop";

export interface HouseFacts {
  readonly kind: HouseKind;
  /** What a shop sells; undefined for all the others. */
  readonly goods: Goods | undefined;
  /** The shop or school of the errands (REQ-050) in this house. */
  readonly place: Place | undefined;
  readonly seed: number;
  /** The biggest rectangle in the footprint behind the front wall: x from low to high, z to depth. */
  readonly low: number;
  readonly high: number;
  readonly depth: number;
  readonly storeys: number;
  readonly door: { readonly width: number; readonly height: number; readonly garage: boolean };
  readonly windows: readonly FacadeWindow[];
  /** The direction into the house in the world. */
  readonly heading: number;
}

/** The walls of one building in the flattened wall mesh. */
export function readWalls(mesh: Mesh, building: number): FacadeWall[] {
  const { position, _building, _wall, lookFacadeLayout, lookWallStyle } = mesh.geometry
    .attributes as unknown as Record<string, BufferAttribute>;
  if (!position || !_building || !_wall || !lookFacadeLayout || !lookWallStyle) return [];
  const ids = _building.array;
  const walls = new Map<number, FacadeWall & { u0: number; u1: number }>();
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] !== building) continue;
    const number = _wall.getX(i);
    // The number -1 marks the parapets.
    if (number < 0) continue;
    const [u, v] = [lookFacadeLayout.getX(i), lookFacadeLayout.getY(i)];
    const [x, z] = [position.getX(i), position.getZ(i)];
    const known = walls.get(number) ?? {
      ...{ ax: x, az: z, bx: x, bz: z, u0: u, u1: u, height: v },
      bay: lookFacadeLayout.getZ(i),
      storeys: Math.round(lookFacadeLayout.getW(i)),
      concrete: Math.round(lookWallStyle.getX(i)) === 4,
      shutters: lookWallStyle.getY(i) > 0.5,
      french: lookWallStyle.getZ(i) > 0.5,
      seed: Math.round(lookWallStyle.getW(i)),
    };
    walls.set(number, {
      ...known,
      height: Math.max(known.height, v),
      ...(u < known.u0 && { ax: x, az: z, u0: u }),
      ...(u > known.u1 && { bx: x, bz: z, u1: u }),
    });
  }
  return [...walls.values()];
}

/** The area inside the walls (m²); all of them run the same way round. */
export function areaOf(walls: readonly FacadeWall[]): number {
  return Math.abs(walls.reduce((sum, { ax, az, bx, bz }) => sum + (ax * bz - bx * az) / 2, 0));
}

function wallDistance({ ax, az, bx, bz }: FacadeWall, x: number, z: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const share = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
  const t = Math.min(1, Math.max(0, share));
  return Math.hypot(ax + t * dx - x, az + t * dz - z);
}

/** The sign of a shop hangs this close to the wall of its house (m). */
const SIGN_GAP = 0.6;

/** The shop or school whose sign hangs on one of the walls; the nearest one to the door. */
export function placeAt(
  walls: readonly FacadeWall[],
  places: readonly Place[],
  door: { readonly x: number; readonly z: number },
): Place | undefined {
  const away = ({ sign }: Place) => Math.hypot(sign.x - door.x, sign.z - door.z);
  return places
    .filter(({ sign }) => walls.some((wall) => wallDistance(wall, sign.x, sign.z) < SIGN_GAP))
    .sort((a, b) => away(a) - away(b))[0];
}

const TAGS: Readonly<Record<string, HouseKind>> = {
  apartments: "flats",
  dormitory: "flats",
  school: "school",
  kindergarten: "school",
  church: "church",
  chapel: "church",
  retail: "shop",
  supermarket: "shop",
  kiosk: "shop",
  commercial: "office",
  office: "office",
  industrial: "office",
  warehouse: "office",
  sports_centre: "office",
  hotel: "flats",
  civic: "office",
  public: "office",
};
const SHEDS = new Set(
  "garage garages shed carport hut roof service greenhouse farm_auxiliary parking parking_entrance barn".split(
    " ",
  ),
);
const GOODS: Readonly<Record<Place["kind"], Goods | undefined>> = {
  bakery: "bakery",
  supermarket: "supermarket",
  pharmacy: "pharmacy",
  car_repair: "workshop",
  school: undefined,
};

/** Buildings below this area (m²) hold one room, whatever their tag. */
const ROOM_AREA = 34;
/** From this area on, a house with three storeys is a block of flats. */
const BLOCK_AREA = 130;

/** The kind by the sign, else by the tag, else by the size: most houses have no useful tag. */
export function kindOf(house: {
  readonly tag: string | null | undefined;
  readonly place: Place | undefined;
  readonly garage: boolean;
  readonly storeys: number;
  readonly area: number;
}): Pick<HouseFacts, "kind" | "goods"> {
  const { tag, place, garage, storeys, area } = house;
  const goods = place && GOODS[place.kind];
  if (goods) return { kind: "shop", goods };
  if (place) return { kind: "school", goods };
  if (garage || SHEDS.has(tag ?? "")) return { kind: "shed", goods };
  const tagged = TAGS[tag ?? ""];
  if (tagged && area >= ROOM_AREA)
    return { kind: tagged, goods: tagged === "shop" ? "supermarket" : goods };
  // A house without windows is a shed. A small one with windows may be a narrow terraced house.
  if (area < ROOM_AREA && storeys < 2) return { kind: "shed", goods };
  if (storeys === 0) return { kind: "shed", goods };
  if (storeys >= 3 && area >= BLOCK_AREA) return { kind: "flats", goods };
  return { kind: storeys >= 5 || area >= 420 ? "flats" : "home", goods };
}

/** A place of the world in the frame of the house. */
export function toHouse(door: Pick<HouseDoor, "x" | "z" | "heading">, x: number, z: number) {
  const [sin, cos] = [Math.sin(door.heading), Math.cos(door.heading)];
  const [dx, dz] = [x - door.x, z - door.z];
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
}

/** A place in the frame of the house in the world. */
export function toWorld(door: Pick<HouseDoor, "x" | "z" | "heading">, x: number, z: number) {
  const [sin, cos] = [Math.sin(door.heading), Math.cos(door.heading)];
  return { x: door.x + x * cos + z * sin, z: door.z - x * sin + z * cos };
}

/** The walls in the frame of the house. */
const localWalls = (walls: readonly FacadeWall[], door: HouseDoor): FacadeWall[] =>
  walls.map((wall) => {
    const a = toHouse(door, wall.ax, wall.az);
    const b = toHouse(door, wall.bx, wall.bz);
    return { ...wall, ax: a.x, az: a.z, bx: b.x, bz: b.z };
  });

/** Walls less than this (m) out of line still count as straight. */
const FLAT = 0.35;
/** No room is wider or deeper than this (m) on each side of the door. */
const MAX_REACH = 26;

/** How deep the house is behind the front wall between two places on it. */
function depthBetween(walls: readonly FacadeWall[], low: number, high: number): number {
  let depth = MAX_REACH;
  for (const { ax, az, bx, bz } of walls) {
    const [x0, z0, x1, z1] = ax < bx ? [ax, az, bx, bz] : [bx, bz, ax, az];
    const from = Math.max(x0, low + 0.05);
    const to = Math.min(x1, high - 0.05);
    if (from >= to) continue;
    const at = (x: number) => z0 + ((z1 - z0) * (x - x0)) / (x1 - x0);
    const [near, far] = [Math.min(at(from), at(to)), Math.max(at(from), at(to))];
    if (far > FLAT) depth = Math.min(depth, Math.max(0, near));
  }
  return depth;
}

/** The biggest rectangle behind the front wall that has the door in its front side. */
export function roomSpace(walls: readonly FacadeWall[], width: number) {
  const half = width / 2 + 0.1;
  const corners = [...new Set(walls.flatMap(({ ax, bx }) => [ax, bx]))];
  const lows = [...corners.filter((x) => x <= -half), -half];
  const highs = [...corners.filter((x) => x >= half), half];
  let best = { low: -half, high: half, depth: 0 };
  for (const low of lows.map((x) => Math.max(x, -MAX_REACH))) {
    for (const high of highs.map((x) => Math.min(x, MAX_REACH))) {
      const depth = depthBetween(walls, low, high);
      if ((high - low) * depth > (best.high - best.low) * best.depth) best = { low, high, depth };
    }
  }
  return best;
}

const pick = (seed: number, use: number) => {
  const value = seed * 0.618034 + use * 0.7548777;
  return value - Math.floor(value);
};

/** The windows of one facade wall, by the rules of its shader (src/look/facadeMaterial.ts). */
export function wallWindows(wall: FacadeWall): { along: number; half: number; storey: number }[] {
  const { bay, storeys, seed } = wall;
  // The shader draws no window in a narrower bay.
  if (bay < 1.35) return [];
  const wide = wall.concrete && bay > 2.2;
  let half = wide ? Math.min(1.3, bay * 0.41) : Math.min(0.5 + 0.2 * pick(seed, 1), bay * 0.3);
  if (wall.shutters) half = Math.min(half, bay * 0.25 - 0.05);
  const count = Math.round(Math.hypot(wall.bx - wall.ax, wall.bz - wall.az) / bay);
  // A storey under a slanted roof has windows only where the wall is high enough.
  const floors = Math.min(storeys, Math.floor(wall.height / STOREY_HEIGHT + 0.1));
  return Array.from({ length: floors * count }, (_, i) => ({
    along: ((i % count) + 0.5) * bay,
    half,
    storey: Math.floor(i / count),
  }));
}

/** The windows on the four sides of the rooms, where a facade wall runs along the side. */
function windowsOf(
  walls: readonly FacadeWall[],
  { low, high, depth }: ReturnType<typeof roomSpace>,
  open: (x: number, z: number) => boolean,
): FacadeWindow[] {
  const sides = [
    { side: "front", line: 0, across: "z", out: -1 },
    { side: "back", line: depth, across: "z", out: 1 },
    { side: "low", line: low, across: "x", out: -1 },
    { side: "high", line: high, across: "x", out: 1 },
  ] as const;
  return sides.flatMap(({ side, line, across, out }) =>
    walls.flatMap((wall) => {
      const ends = across === "z" ? [wall.az, wall.bz] : [wall.ax, wall.bx];
      if (ends.some((end) => Math.abs(end - line) > FLAT)) return [];
      const length = Math.hypot(wall.bx - wall.ax, wall.bz - wall.az);
      return wallWindows(wall).flatMap(({ along, half, storey }) => {
        const share = along / length;
        const x = wall.ax + (wall.bx - wall.ax) * share;
        const z = wall.az + (wall.bz - wall.az) * share;
        const outside = across === "z" ? open(x, line + out * 0.7) : open(line + out * 0.7, z);
        if (!outside) return [];
        return [
          { side, at: across === "z" ? x : z, half, storey, french: wall.french && storey > 0 },
        ];
      });
    }),
  );
}

export interface FactsOptions {
  /** The finished wall mesh. */
  readonly mesh: Mesh;
  readonly door: HouseDoor;
  /** The OpenStreetMap tag "building" of a building, by its number. */
  readonly tagOf: (building: number) => string | null | undefined;
  readonly places: readonly Place[];
  /** True inside a house: a window onto the wall of the neighbour is none. */
  readonly inHouse: (x: number, z: number) => boolean;
}

export function readFacts({ mesh, door, tagOf, places, inHouse }: FactsOptions): HouseFacts {
  const world = readWalls(mesh, door.building);
  const walls = localWalls(world, door);
  const storeys = Math.max(0, ...walls.map((wall) => wall.storeys));
  const space = roomSpace(walls, door.width);
  const place = placeAt(world, places, door);
  return {
    ...kindOf({
      tag: tagOf(door.building),
      place,
      garage: door.garage,
      storeys,
      area: areaOf(world),
    }),
    place,
    seed: door.building,
    ...space,
    storeys,
    door: { width: door.width, height: door.height, garage: door.garage },
    windows: windowsOf(walls, space, (x, z) => {
      const spot = toWorld(door, x, z);
      return !inHouse(spot.x, spot.z);
    }),
    heading: door.heading,
  };
}
