// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: the rooms of a house, found from its facts and its seed: the same house always gets the
 * same rooms. Every plan is a strip from the front door (hall, corridor or staircase) with rooms at
 * its sides, or one big room. All lengths are in metres in the frame of the house (facts.ts).
 */
import { createRng, mixSeed, type Rng } from "../rng";
import type { FacadeWindow, HouseFacts, Side } from "./facts";

/** From floor to floor, from floor to ceiling, and the walls between rooms and to the outside. */
export const STOREY = 3;
export const CEILING = 2.7;
export const WALL = 0.12;
export const OUTER = 0.3;
/** An inner door. A person of 0.6 m walks through with 0.15 m on each side. */
export const DOOR = 0.9;
export const DOOR_HEIGHT = 2.05;

export interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

export type RoomKind =
  | "hall"
  | "stairwell"
  | "landing"
  | "corridor"
  | "living"
  | "kitchen"
  | "bath"
  | "bedroom"
  | "child"
  | "study"
  | "studio"
  | "classroom"
  | "office"
  | "meeting"
  | "shop"
  | "nave"
  | "shed";

/** A hole in a side of a room: its middle and half width along the side, its lower and upper edge. */
export interface Opening {
  /** "front" is the front door, and "shut" the closed door of a neighbour. */
  readonly kind: "door" | "window" | "front" | "shut";
  readonly at: number;
  readonly half: number;
  readonly low: number;
  readonly high: number;
}

export interface Room extends Rect {
  readonly kind: RoomKind;
  readonly level: 0 | 1;
  readonly ceiling: number;
  readonly openings: Readonly<Record<Side, Opening[]>>;
}

/** Straight stairs up along +z; the side to the hall is open. */
export interface Stairs extends Rect {
  readonly open: "low" | "high";
}

/** A door way through a wall between two rooms of a level. */
export interface Passage extends Rect {
  readonly level: 0 | 1;
}

export interface Plan {
  readonly facts: HouseFacts;
  readonly rooms: readonly Room[];
  readonly stairs: Stairs | undefined;
  readonly passages: readonly Passage[];
}

/** Steps up: 17 of 17.6 cm each, over this length. */
export const RISERS = 17;
export const STAIR_RUN = 4;
export const STAIR_WIDTH = 0.95;
/** The stairs begin this far behind the front door, so that the door is free. */
const STAIR_START = 1.45;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The part of the house that gets rooms: at least and at most so wide and deep. */
function site(facts: HouseFacts, wide: readonly [number, number], deep: readonly [number, number]) {
  // The space of the facts is measured outside, and z starts at the inner face of the front wall.
  const [low, high] = [facts.low + OUTER, facts.high - OUTER];
  const width = clamp(high - low, ...wide);
  const depth = clamp(facts.depth - 2 * OUTER, ...deep);
  // A narrower part keeps one of the side walls; a wider one grows on both sides.
  const spare = high - low - width;
  const from = spare > 0 ? clamp(-width / 2, low, high - width) : low + spare / 2;
  // The front door never stands in a corner.
  const reach = facts.door.width / 2 + 0.15;
  const x0 = clamp(from, reach - width, -reach);
  return { x0, x1: x0 + width, z0: 0, z1: depth };
}

interface Draft extends Rect {
  kind: RoomKind;
  level: 0 | 1;
}

/** Cuts a length into parts with walls between them; the shares need not add up to 1. */
function slices(from: number, to: number, shares: readonly number[]): [number, number][] {
  const free = to - from - WALL * (shares.length - 1);
  const sum = shares.reduce((a, b) => a + b, 0);
  let at = from;
  return shares.map((share) => {
    const part: [number, number] = [at, at + (free * share) / sum];
    at = part[1] + WALL;
    return part;
  });
}

/** Where the strip lies: it holds the front door and leaves rooms of at least `least` at the sides. */
export function placeStrip({ x0, x1 }: Rect, width: number, least: number, door: number) {
  const reach = door / 2 + 0.15;
  const from = Math.max(x0, reach - width);
  const to = Math.min(x1 - width, -reach);
  let best = { low: x0, high: x0 + width, score: -Infinity };
  const starts = [x0, x1 - width, -width / 2, from, to];
  for (let start = from; start <= to; start += 0.1) starts.push(start);
  for (const low of starts) {
    if (low < from - 1e-9 || low > to + 1e-9) continue;
    const sides = [low - x0, x1 - low - width].map((size) => size - WALL);
    // A side that is too narrow for a room is lost to the hall.
    const score = sides.reduce(
      (sum, size) => sum + (size >= least ? size + 1.5 : -Math.max(0, size)),
      0,
    );
    if (score > best.score) best = { low, high: low + width, score };
  }
  return {
    low: best.low - x0 - WALL >= least ? best.low : x0,
    high: x1 - best.high - WALL >= least ? best.high : x1,
  };
}

/** The rooms of a flat or a storey by their number, the biggest first; the last is the smallest. */
const GROUND: readonly (readonly RoomKind[])[] = [
  ["studio"],
  ["studio", "bath"],
  ["studio", "bedroom", "bath"],
  ["living", "bedroom", "kitchen", "bath"],
  ["living", "bedroom", "kitchen", "child", "bath"],
  ["living", "bedroom", "kitchen", "child", "study", "bath"],
];
const BELOW: readonly (readonly RoomKind[])[] = [
  ["studio"],
  ["studio", "bath"],
  ["living", "kitchen", "bath"],
  ["living", "kitchen", "study", "bath"],
  ["living", "kitchen", "study", "study", "bath"],
  ["living", "kitchen", "study", "child", "study", "bath"],
];
const ABOVE: readonly (readonly RoomKind[])[] = [
  ["bedroom"],
  ["bedroom", "bath"],
  ["bedroom", "child", "bath"],
  ["bedroom", "child", "study", "bath"],
  ["bedroom", "child", "child", "study", "bath"],
  ["bedroom", "child", "child", "bedroom", "study", "bath"],
];

const areaOf = ({ x0, x1, z0, z1 }: Rect) => (x1 - x0) * (z1 - z0);

function name(rects: readonly Rect[], level: 0 | 1, table: readonly (readonly RoomKind[])[]) {
  const kinds = table[rects.length - 1] as readonly RoomKind[];
  return rects
    .toSorted((a, b) => areaOf(b) - areaOf(a))
    .map((rect, i): Draft => ({ ...rect, level, kind: kinds[i] as RoomKind }));
}

/** Shares of the rooms behind each other on one side of a hall: one of them is the bath. */
const shares = (count: number, small: boolean, rng: Rng) => {
  if (count === 2) return small ? (rng.next() < 0.5 ? [2, 1.1] : [1.1, 2]) : [1.15, 1];
  return small ? [1.7, 1, 1.5] : [1.2, 1, 1.2];
};

interface Layout {
  drafts: Draft[];
  stairs?: Stairs;
}

/** A house for one family: a hall with rooms at its sides, and the same again upstairs. */
function home(facts: HouseFacts, rng: Rng): Layout {
  const upstairs = facts.storeys >= 2;
  // So wide that a room fits beside the hall when the door is in the middle.
  const area = site(facts, [4.8 + facts.door.width, 13], [upstairs ? 6.8 : 5.6, 12]);
  const strip = placeStrip(area, upstairs ? 2.2 : 1.7, 2.1, facts.door.width);
  const depth = area.z1;
  const most = depth < 8.8 ? 2 : 3;
  const left = strip.low > area.x0 ? strip.low - WALL - area.x0 : 0;
  const right = strip.high < area.x1 ? area.x1 - strip.high - WALL : 0;
  // The stairs take the side with the narrower rooms; a room behind their middle would have no door.
  const open = left <= right ? "high" : "low";
  const counts = [left, right].map((width, i) => {
    if (width === 0) return 0;
    const beside = upstairs && (i === 0) === (open === "high");
    return beside ? Math.min(2, most) : most;
  });
  const bath = (counts[1] as number) >= (counts[0] as number) ? 1 : 0;
  const rects = [
    [area.x0, strip.low - WALL],
    [strip.high + WALL, area.x1],
  ].flatMap(([x0, x1], i) =>
    counts[i]
      ? slices(0, depth, shares(counts[i], i === bath, rng)).map(([z0, z1]): Rect => ({
          x0: x0 as number,
          x1: x1 as number,
          z0,
          z1,
        }))
      : [],
  );
  const hall: Rect = { x0: strip.low, x1: strip.high, z0: 0, z1: depth };
  if (!upstairs)
    return { drafts: [{ ...hall, kind: "hall", level: 0 }, ...name(rects, 0, GROUND)] };
  const from = open === "high" ? hall.x0 : hall.x1 - STAIR_WIDTH;
  return {
    drafts: [
      { ...hall, kind: "hall", level: 0 },
      ...name(rects, 0, BELOW),
      { ...hall, kind: "landing", level: 1 },
      ...name(rects, 1, ABOVE),
    ],
    stairs: {
      ...{ x0: from, x1: from + STAIR_WIDTH, z0: STAIR_START, z1: STAIR_START + STAIR_RUN },
      open,
    },
  };
}

/** A block of flats: the staircase, and the flat on the ground floor beside it. */
function flats(facts: HouseFacts, rng: Rng): Layout {
  const area = site(facts, [10.5, 14], [8, 12]);
  const width = 2.5;
  // The staircase stands at the side of the door with less room.
  const right = area.x1 >= -area.x0;
  const half = Math.min(width / 2, right ? -area.x0 : area.x1);
  const well: Rect = right
    ? { x0: -half, x1: width - half, z0: 0, z1: area.z1 }
    : { x0: half - width, x1: half, z0: 0, z1: area.z1 };
  const least = 7;
  const [x0, x1] = right
    ? [well.x1 + WALL, Math.max(area.x1, well.x1 + WALL + least)]
    : [Math.min(area.x0, well.x0 - WALL - least), well.x0 - WALL];
  const corridor = 1.4;
  const middle = clamp(area.z1 * rng.range(0.44, 0.52), 3, area.z1 - corridor - 3);
  const flat: Rect = { x0, x1, z0: middle, z1: middle + corridor };
  const front = x1 - x0 > 8.5 && rng.next() < 0.6 ? [1.6, 1] : [1, 1];
  const rows = [
    slices(x0, x1, right ? front : front.toReversed()).map(([a, b]): Rect => ({
      x0: a,
      x1: b,
      z0: 0,
      z1: middle - WALL,
    })),
    slices(x0, x1, right ? [1, 1.8] : [1.8, 1]).map(([a, b]): Rect => ({
      x0: a,
      x1: b,
      z0: flat.z1 + WALL,
      z1: area.z1,
    })),
  ];
  const from = right ? well.x0 : well.x1 - STAIR_WIDTH;
  return {
    drafts: [
      { ...well, kind: "stairwell", level: 0 },
      { ...flat, kind: "hall", level: 0 },
      ...name(rows.flat(), 0, GROUND),
      { ...well, kind: "landing", level: 1 },
    ],
    stairs: {
      ...{ x0: from, x1: from + STAIR_WIDTH, z0: STAIR_START, z1: STAIR_START + STAIR_RUN },
      open: right ? "high" : "low",
    },
  };
}

/** A corridor with a big room on each side: the classrooms of a school, or offices. */
function wings(facts: HouseFacts, rng: Rng): Layout {
  const school = facts.kind === "school";
  const width = school ? 2.8 : 1.8;
  const least = school ? 6 : 3.4;
  const area = site(
    facts,
    [width + 2 * (least + WALL), school ? 19 : 14],
    school ? [7.5, 9.5] : [6, 11],
  );
  const start = clamp(-width / 2, area.x0 + least + WALL, area.x1 - least - WALL - width);
  // The strip must hold the door, so the wings move with it.
  const low = clamp(start, facts.door.width / 2 + 0.15 - width, -facts.door.width / 2 - 0.15);
  const [x0, x1] = [
    Math.min(area.x0, low - WALL - least),
    Math.max(area.x1, low + width + WALL + least),
  ];
  const rooms: Draft[] = [
    [x0, low - WALL],
    [low + width + WALL, x1],
  ].flatMap(([a, b], side) =>
    slices(0, area.z1, !school && area.z1 > 7.5 ? [1, 1.2] : [1]).map(([z0, z1], i): Draft => ({
      ...{ x0: a as number, x1: b as number, z0, z1, level: 0 },
      kind: school ? "classroom" : side + i === 1 && rng.next() < 0.7 ? "meeting" : "office",
    })),
  );
  return {
    drafts: [
      { x0: low, x1: low + width, z0: 0, z1: area.z1, kind: "corridor", level: 0 },
      ...rooms,
    ],
  };
}

const SINGLE = {
  // Shelves fill a big room; bread and bicycles would look lost in it.
  shop: { wide: [7, 15], deep: [6.5, 11] },
  smallShop: { wide: [6, 8.5], deep: [5.5, 7] },
  church: { wide: [9, 14], deep: [15, 24] },
  shed: { wide: [2.9, 7], deep: [3.4, 7.5] },
} as const;

function single(facts: HouseFacts, kind: "shop" | "church" | "shed"): Layout {
  const small = facts.goods === "bakery" || facts.goods === "workshop";
  const { wide, deep } = SINGLE[small ? "smallShop" : kind];
  // A garage door needs more room than a house door.
  const least = Math.max(wide[0], facts.door.width + 0.5);
  // The aisle of a church runs from the door to the altar, so both halves are the same.
  const half = Math.max(wide[0], Math.min(wide[1], 2 * Math.min(-facts.low, facts.high))) / 2;
  const area = {
    ...site(facts, [least, wide[1]], deep),
    ...(kind === "church" ? { x0: -half, x1: half } : {}),
  };
  const name = ({ shop: "shop", church: "nave", shed: "shed" } as const)[kind];
  return { drafts: [{ ...area, kind: name, level: 0 }] };
}

function layout(facts: HouseFacts, rng: Rng): Layout {
  switch (facts.kind) {
    case "home":
      return home(facts, rng);
    case "flats":
      return flats(facts, rng);
    case "school":
    case "office":
      return wings(facts, rng);
    default:
      return single(facts, facts.kind);
  }
}

/** Where a door in the wall between two rooms may stand: not in a corner and not at the stairs. */
function doorPlace(from: number, to: number, stairs: Stairs | undefined, rng: Rng): number {
  const reach = DOOR / 2 + 0.12;
  const [low, high] = [from + reach, to - reach];
  if (!stairs) return rng.range(low, high);
  // In front of the stairs or behind them: a room beside them begins or ends with the house, so
  // there is a place at one end of them at least.
  const spans = [
    [low, Math.min(high, stairs.z0 - reach)],
    [Math.max(low, stairs.z1 + reach), high],
  ].filter(([a = 0, b = 0]) => b >= a) as [number, number][];
  const [a, b] = spans[rng.int(spans.length)] as [number, number];
  return rng.range(a, b);
}

const SIDES: readonly Side[] = ["front", "back", "low", "high"];
const span = (room: Rect, side: Side) =>
  side === "front" || side === "back"
    ? ([room.x0, room.x1] as const)
    : ([room.z0, room.z1] as const);

/** True when the side of a room is a wall of the house to the outside. */
function outer(room: Rect, side: Side, outline: Rect): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  return {
    front: near(room.z0, outline.z0),
    back: near(room.z1, outline.z1),
    low: near(room.x0, outline.x0),
    high: near(room.x1, outline.x1),
  }[side];
}

/** Lower and upper edge of a window above the floor. */
function windowHeight(kind: RoomKind, french: boolean): readonly [number, number] {
  if (kind === "nave") return [1.6, 4.6];
  if (kind === "bath") return [1.25, 2.1];
  return french ? [0.1, 2.15] : [0.9, 2.2];
}

/** The windows of the facade in the sides of a room, moved off the partition walls. */
function windowsOf(
  room: Draft,
  side: Side,
  taken: readonly Opening[],
  windows: readonly FacadeWindow[],
) {
  const [from, to] = span(room, side);
  const openings: Opening[] = [];
  for (const window of windows) {
    if (window.side !== side || window.storey !== room.level || window.at < from || window.at > to)
      continue;
    const half = Math.min(window.half, (to - from) / 2 - 0.2);
    const at = clamp(window.at, from + half + 0.2, to - half - 0.2);
    const free = [...taken, ...openings].every(
      (one) => Math.abs(one.at - at) >= one.half + half + 0.15,
    );
    if (!free) continue;
    const [low, high] = windowHeight(room.kind, window.french);
    openings.push({ kind: "window", at, half, low, high });
  }
  return openings;
}

export function createPlan(facts: HouseFacts): Plan {
  const rng = createRng(mixSeed(facts.seed, 1));
  const { drafts, stairs } = layout(facts, rng);
  const [first] = drafts as [Draft, ...Draft[]];
  const outline: Rect = {
    x0: Math.min(...drafts.map(({ x0 }) => x0)),
    x1: Math.max(...drafts.map(({ x1 }) => x1)),
    z0: 0,
    z1: first.z1,
  };
  const rooms = drafts.map((draft): Room => {
    const openings = { front: [], back: [], low: [], high: [] };
    return { ...draft, openings, ceiling: draft.kind === "nave" ? 6 : CEILING };
  });
  const passages: Passage[] = [];
  const front = rooms[0] as Room;
  const { width, height, garage } = facts.door;
  front.openings.front.push({
    kind: "front",
    at: 0,
    half: width / 2,
    low: 0,
    high: garage ? height : 2.1,
  });
  // Each room has one door, to the first strip of its level that it touches.
  const strips = rooms.filter(({ kind }) =>
    ["hall", "corridor", "stairwell", "landing"].includes(kind),
  );
  for (const room of rooms) {
    if (room === front || (room.kind === "landing" && room.level === 1)) continue;
    const joined = strips
      .filter((strip) => strip !== room && strip.level === room.level)
      .flatMap((strip) => {
        const beside =
          Math.abs(strip.x0 - room.x1 - WALL) < 0.01 || Math.abs(room.x0 - strip.x1 - WALL) < 0.01;
        const behind =
          Math.abs(strip.z0 - room.z1 - WALL) < 0.01 || Math.abs(room.z0 - strip.z1 - WALL) < 0.01;
        if (beside && Math.min(strip.z1, room.z1) - Math.max(strip.z0, room.z0) >= DOOR + 0.24)
          return [{ strip, across: true }];
        if (behind && Math.min(strip.x1, room.x1) - Math.max(strip.x0, room.x0) >= DOOR + 0.24)
          return [{ strip, across: false }];
        return [];
      });
    // In a flat the rooms open to its hall, not to the staircase.
    const { strip, across } = (joined.find(({ strip: { kind } }) => kind !== "stairwell") ??
      joined[0]) as (typeof joined)[number];
    const [half, low, high] = [DOOR / 2, 0, DOOR_HEIGHT];
    if (across) {
      const above = room.x0 > strip.x0;
      const besideStairs = stairs && (stairs.open === "high") !== above ? stairs : undefined;
      const at = doorPlace(
        Math.max(strip.z0, room.z0),
        Math.min(strip.z1, room.z1),
        besideStairs,
        rng,
      );
      const door: Opening = { kind: "door", at, half, low, high };
      strip.openings[above ? "high" : "low"].push(door);
      room.openings[above ? "low" : "high"].push(door);
      const x0 = above ? strip.x1 : room.x1;
      passages.push({ x0, x1: x0 + WALL, z0: at - half, z1: at + half, level: room.level });
    } else {
      const behind = room.z0 > strip.z0;
      const at = doorPlace(
        Math.max(strip.x0, room.x0),
        Math.min(strip.x1, room.x1),
        undefined,
        rng,
      );
      const door: Opening = { kind: "door", at, half, low, high };
      strip.openings[behind ? "back" : "front"].push(door);
      room.openings[behind ? "front" : "back"].push(door);
      const z0 = behind ? strip.z1 : room.z1;
      passages.push({ x0: at - half, x1: at + half, z0, z1: z0 + WALL, level: room.level });
    }
  }
  if (facts.kind === "flats" && stairs) {
    // The neighbours: a closed door at each end of the upper floor of the staircase.
    const landing = rooms.at(-1) as Room;
    const side = stairs.open;
    for (const at of [0.75, landing.z1 - 0.75])
      landing.openings[side].push({ kind: "shut", at, half: DOOR / 2, low: 0, high: DOOR_HEIGHT });
  }
  // The facade is measured outside, the rooms begin behind its wall.
  const windows = facts.windows.map((window) =>
    window.side === "low" || window.side === "high" ? { ...window, at: window.at - OUTER } : window,
  );
  for (const room of rooms) {
    for (const side of SIDES) {
      if (!outer(room, side, outline)) continue;
      // The altar and the shelves behind the counter need a whole wall.
      if (side === "back" && (room.kind === "nave" || room.kind === "shop")) continue;
      room.openings[side].push(...windowsOf(room, side, room.openings[side], windows));
    }
  }
  return { facts, rooms, stairs, passages };
}
