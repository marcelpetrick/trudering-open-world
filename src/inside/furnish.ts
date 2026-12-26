// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: puts the furniture into the rooms. Each room has a list of wishes, the most important
 * first. A thing stands only where it overlaps nothing, blocks no door and no window, and leaves a
 * way of 0.8 m from each door of the room to all the others and to most of the free floor.
 */
import { createRng, mixSeed, type Rng } from "../rng";
import { THINGS, type Thing } from "./catalogue";
import type { Side } from "./facts";
import { DOOR, DOOR_HEIGHT, type Opening, type Plan, type Rect, type Room } from "./plan";

/** The free way through each room (m). */
export const WAY = 0.8;
/** The free floor inside a door way (m). */
const DOOR_ZONE = 0.95;
/** Edge of a square of the search for a way (m). */
const CELL = 0.1;
/** A thing that blocks the way in so many places finds none. */
const MAX_TRIES = 14;

export interface Box extends Rect {
  readonly y0: number;
  readonly y1: number;
}

export interface Placed {
  readonly thing: Thing;
  readonly room: Room;
  /** The middle of its back edge. */
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly box: Box;
  /** What it blocks for a person on foot. */
  readonly solids: readonly Box[];
}

/** A place for a person: a seat, or a free place to stand. */
export interface Stay {
  readonly room: Room;
  readonly x: number;
  readonly z: number;
  /** Height of the seat above the floor, or 0. */
  readonly seat: number;
  readonly heading: number;
}

export interface Furnished {
  readonly placed: readonly Placed[];
  readonly stays: readonly Stay[];
}

/** The heading of a thing with its back to a side. */
const HEADING: Readonly<Record<Side, number>> = {
  front: 0,
  back: Math.PI,
  low: Math.PI / 2,
  high: -Math.PI / 2,
};
const SIDES: readonly Side[] = ["front", "back", "low", "high"];

/** A point of a thing in the frame of the house. */
function moved(at: { x: number; z: number; heading: number }, x: number, z: number) {
  const [sin, cos] = [Math.round(Math.sin(at.heading)), Math.round(Math.cos(at.heading))];
  return { x: at.x + x * cos + z * sin, z: at.z + z * cos - x * sin };
}

function movedRect(at: { x: number; z: number; heading: number }, rect: Rect): Rect {
  const [a, b] = [moved(at, rect.x0, rect.z0), moved(at, rect.x1, rect.z1)];
  return {
    x0: Math.min(a.x, b.x),
    x1: Math.max(a.x, b.x),
    z0: Math.min(a.z, b.z),
    z1: Math.max(a.z, b.z),
  };
}

const GAP = 0.004;
export const meets = (a: Box, b: Box) =>
  a.x0 < b.x1 - GAP &&
  b.x0 < a.x1 - GAP &&
  a.z0 < b.z1 - GAP &&
  b.z0 < a.z1 - GAP &&
  a.y0 < b.y1 - GAP &&
  b.y0 < a.y1 - GAP;

/** The part of a room in front of a hole in its wall: free floor at a door, air at a window. */
export function openingBox(room: Room, side: Side, at: number, half: number, deep: number): Rect {
  const [low, high] = [at - half, at + half];
  return {
    front: { x0: low, x1: high, z0: room.z0, z1: room.z0 + deep },
    back: { x0: low, x1: high, z0: room.z1 - deep, z1: room.z1 },
    low: { x0: room.x0, x1: room.x0 + deep, z0: low, z1: high },
    high: { x0: room.x1 - deep, x1: room.x1, z0: low, z1: high },
  }[side];
}

/** The width of a door leaf (m), and how far it stands off the wall when it lies flat on it. */
const LEAF = { width: DOOR - 0.02, off: 0.18 } as const;

export interface Leaf {
  /** The hinges are at the higher (1) or the lower (-1) end of the door way along the wall. */
  readonly end: 1 | -1;
  /** Folded back on the wall; else it stands at right angles to it. */
  readonly flat: boolean;
  readonly box: Box;
}

/**
 * The open leaf of a door as it hangs in this room; undefined in the hall on the other side. It lies
 * flat on the wall where the wall has the room for it, so that it hides nothing.
 */
export function leafOf(plan: Plan, room: Room, side: Side, one: Opening): Leaf | undefined {
  if (one.kind !== "door") return undefined;
  if (
    plan.rooms.findLast(
      ({ openings }) => openings[side].includes(one) || openings[OTHER[side]].includes(one),
    ) !== room
  )
    return undefined;
  const along = side === "front" || side === "back";
  const [from, to] = along ? [room.x0, room.x1] : [room.z0, room.z1];
  const others = room.openings[side].filter((other) => other !== one && other.low < DOOR_HEIGHT);
  /** The free wall beside an end of the door way. */
  const beside = (end: 1 | -1) =>
    Math.min(
      end > 0 ? to - one.at : one.at - from,
      ...others
        .filter(({ at }) => (at - one.at) * end > 0)
        .map(({ at, half }) => Math.abs(at - one.at) - half),
    ) - one.half;
  // The corner that is nearer is the one where a leaf is less in the way.
  const near = one.at - from < to - one.at ? -1 : 1;
  const ends = [near, -near] as (1 | -1)[];
  const fits = ends.find((end) => beside(end) > LEAF.width + 0.1);
  const end = fits ?? near;
  const [at, half, deep] = fits
    ? [one.at + end * (one.half + 0.05 + LEAF.width / 2), LEAF.width / 2, LEAF.off]
    : [one.at + end * (one.half + 0.05), 0.05, LEAF.width];
  return {
    ...{ end, flat: fits !== undefined },
    box: { ...openingBox(room, side, at, half, deep), y0: 0, y1: DOOR_HEIGHT },
  };
}
const OTHER = { front: "back", back: "front", low: "high", high: "low" } as const;

/** The places of a room that must stay free, and the ways into it. */
function openings(room: Room, plan: Plan) {
  const keep: Box[] = [];
  const doors: { x: number; z: number }[] = [];
  for (const side of SIDES) {
    for (const one of room.openings[side]) {
      const { kind, at, half, low, high } = one;
      const leaf = leafOf(plan, room, side, one);
      if (leaf) keep.push(leaf.box);
      if (kind === "window") {
        keep.push({ ...openingBox(room, side, at, half + 0.12, 0.3), y0: low, y1: high + 0.1 });
        continue;
      }
      const zone = openingBox(room, side, at, half + 0.06, DOOR_ZONE);
      keep.push({ ...zone, y0: 0, y1: high + 0.1 });
      if (kind === "shut") continue;
      const near = openingBox(room, side, at, 0, WAY / 2 + 0.05);
      doors.push({
        x: side === "low" ? near.x1 : near.x0,
        z: side === "front" ? near.z1 : near.z0,
      });
    }
  }
  const { stairs } = plan;
  if (stairs && meets({ ...room, y0: 0, y1: 1 }, { ...stairs, y0: 0, y1: 1 })) {
    const x = (stairs.x0 + stairs.x1) / 2;
    // Below them one walks up from the front, above them one arrives at the back.
    const lower = room.level === 0;
    const z = lower ? stairs.z0 - WAY / 2 - 0.05 : stairs.z1 + WAY / 2 + 0.05;
    doors.push({ x, z });
    keep.push({ ...stairs, y0: 0, y1: 9 });
    const reach = lower
      ? { z0: stairs.z0 - 1, z1: stairs.z0 }
      : { z0: stairs.z1, z1: stairs.z1 + 1 };
    keep.push({ x0: stairs.x0 - 0.1, x1: stairs.x1 + 0.1, ...reach, y0: 0, y1: 9 });
  }
  return { keep, doors };
}

/**
 * The floor where a person with a free way of 0.8 m stands, as squares: 1 for free, 2 for reached
 * from the first door.
 */
export function walkable(
  room: Room,
  solids: readonly Rect[],
  doors: readonly { x: number; z: number }[],
) {
  const [w, d] = [room.x1 - room.x0, room.z1 - room.z0];
  const [nx, nz] = [Math.max(1, Math.round(w / CELL)), Math.max(1, Math.round(d / CELL))];
  const cells = new Uint8Array(nx * nz).fill(1);
  const reach = WAY / 2 - 0.01;
  const block = (x0: number, x1: number, z0: number, z1: number) => {
    // The middles of the squares inside the rectangle.
    const from = (value: number, low: number) => Math.max(0, Math.ceil((value - low) / CELL - 0.5));
    const to = (value: number, low: number, n: number) =>
      Math.min(n - 1, Math.floor((value - low) / CELL - 0.5));
    for (let j = from(z0, room.z0); j <= to(z1, room.z0, nz); j++)
      for (let i = from(x0, room.x0); i <= to(x1, room.x0, nx); i++) cells[j * nx + i] = 0;
  };
  block(-Infinity, room.x0 + reach, -Infinity, Infinity);
  block(room.x1 - reach, Infinity, -Infinity, Infinity);
  block(-Infinity, Infinity, -Infinity, room.z0 + reach);
  block(-Infinity, Infinity, room.z1 - reach, Infinity);
  for (const { x0, x1, z0, z1 } of solids) block(x0 - reach, x1 + reach, z0 - reach, z1 + reach);
  const cellOf = ({ x, z }: { x: number; z: number }) => {
    const i = Math.min(nx - 1, Math.max(0, Math.floor((x - room.x0) / CELL)));
    const j = Math.min(nz - 1, Math.max(0, Math.floor((z - room.z0) / CELL)));
    return j * nx + i;
  };
  let free = 0;
  for (const cell of cells) free += cell;
  const start = cellOf(doors[0] as { x: number; z: number });
  let reached = 0;
  const open = cells[start] ? [start] : [];
  if (cells[start]) cells[start] = 2;
  for (let cell = open.pop(); cell !== undefined; cell = open.pop()) {
    reached++;
    // The squares at the walls are never free, so each free one has all its neighbours.
    for (const next of [cell - 1, cell + 1, cell - nx, cell + nx]) {
      if (cells[next] !== 1) continue;
      cells[next] = 2;
      open.push(next);
    }
  }
  return {
    free,
    reached,
    /** True when each door is reached. */
    joined: doors.every((door) => cells[cellOf(door)] === 2),
    /** True when a person walks from the first door to a place. */
    to: (x: number, z: number) => cells[cellOf({ x, z })] === 2,
  };
}

type Where = "wall" | "corner" | "middle" | "centre" | "opposite";

/** Puts things into one room and remembers what is taken. */
class RoomSetter {
  readonly placed: Placed[] = [];
  private readonly keep: Box[];
  readonly doors: { x: number; z: number }[];
  private readonly empty: number;
  /** How many more places the search for a way may look at. */
  private tries = 0;

  constructor(
    readonly room: Room,
    plan: Plan,
    readonly rng: Rng,
  ) {
    const { keep, doors } = openings(room, plan);
    this.keep = keep;
    this.doors = doors;
    this.empty = this.ways([]).reached;
  }

  /** The free floor with all the furniture so far, and some more. */
  ways(more: readonly Rect[]) {
    const { room, placed, keep, doors } = this;
    const stairs = keep.filter(({ y1 }) => y1 === 9).slice(0, 1);
    return walkable(room, [...stairs, ...placed.flatMap(({ solids }) => solids), ...more], doors);
  }

  /** Puts a thing there when it fits. */
  try(thing: Thing, x: number, z: number, heading: number): Placed | undefined {
    const { room, placed, keep } = this;
    const at = { x, z, heading };
    const full = { x0: -thing.w / 2, x1: thing.w / 2, z0: 0, z1: thing.d };
    const box: Box = { ...movedRect(at, full), y0: thing.y ?? 0, y1: thing.h };
    if (box.x0 < room.x0 - GAP || box.x1 > room.x1 + GAP) return undefined;
    if (box.z0 < room.z0 - GAP || box.z1 > room.z1 + GAP || box.y1 > room.ceiling) return undefined;
    if (keep.some((one) => meets(one, box)) || placed.some((one) => meets(one.box, box)))
      return undefined;
    const solids = (thing.y === undefined ? (thing.solids ?? [full]) : []).map((rect): Box => ({
      ...movedRect(at, rect),
      y0: 0,
      y1: thing.h,
    }));
    if (solids.length > 0) {
      this.tries--;
      const { free, reached, joined } = this.ways(solids);
      // Free floor that nobody reaches is a hole in the room.
      if (!joined || reached < free * 0.93 || reached < this.empty * 0.3) return undefined;
    }
    const one = { thing, room, x, z, heading, box, solids };
    placed.push(one);
    return one;
  }

  private walls() {
    const { x0, x1, z0, z1 } = this.room;
    return SIDES.map((side) => {
      const along = side === "front" || side === "back";
      const line = { front: z0, back: z1, low: x0, high: x1 }[side];
      const [from, to] = along ? [x0, x1] : [z0, z1];
      const at = (t: number) => (along ? { x: t, z: line } : { x: line, z: t });
      return { side, from, to, at };
    });
  }

  /** Puts a thing against a wall or into the room; the best free place wins. */
  put(thing: Thing, where: Where = "wall", partner?: Placed, apart = 0.3): Placed | undefined {
    const { room, rng, placed } = this;
    const spots: { x: number; z: number; heading: number; score: number }[] = [];
    if (where === "centre") {
      const [mx, mz] = [(room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2];
      const turn = rng.int(4);
      for (const quarter of [0, 1]) {
        const heading = ((turn + quarter) * Math.PI) / 2;
        for (let x = room.x0; x <= room.x1; x += 0.2)
          for (let z = room.z0; z <= room.z1; z += 0.2) {
            const middle = moved({ x, z, heading }, 0, thing.d / 2);
            spots.push({
              x,
              z,
              heading,
              score: -Math.hypot(middle.x - mx, middle.z - mz) - quarter * 0.4,
            });
          }
      }
    } else {
      for (const { side, from, to, at } of this.walls()) {
        const heading = HEADING[side];
        const [low, high] = [from + thing.w / 2, to - thing.w / 2];
        const liking = rng.range(0, 1.2);
        for (let t = low; t <= high + 0.1; t += 0.1) {
          const place = Math.min(t, high);
          const edge = Math.min(place - low, high - place);
          let score = liking + rng.range(0, 0.15);
          if (where === "corner") score -= edge * 2;
          if (where === "middle") score -= Math.abs(place - (from + to) / 2);
          if (where === "wall") score -= Math.min(edge, 0.6);
          const spot = at(place);
          if (partner) {
            // Opposite of the partner: it looks at the thing.
            const ahead = moved(partner, 0, 2);
            const facing = Math.cos(heading - partner.heading) < -0.5;
            const across = partner.heading % Math.PI === 0 ? spot.x - ahead.x : spot.z - ahead.z;
            score = (facing ? 5 : 0) - Math.abs(across);
          }
          spots.push({ ...spot, heading, score });
        }
      }
    }
    spots.sort((a, b) => b.score - a.score);
    this.tries = MAX_TRIES;
    // What stands free in the room keeps away from all the other things.
    const far = where === "centre" && thing.h > 0.1 ? apart : 0;
    const full = { x0: -thing.w / 2 - far, x1: thing.w / 2 + far, z0: -far, z1: thing.d + far };
    for (const { x, z, heading } of spots) {
      if (far > 0) {
        const wide = { ...movedRect({ x, z, heading }, full), y0: 0.1, y1: thing.h };
        if (placed.some((other) => meets(other.box, wide))) continue;
      }
      const one = this.try(thing, x, z, heading);
      if (one) return one;
      if (this.tries <= 0) return undefined;
    }
    return undefined;
  }

  /** The first of some things that fits: the big one before the small one. */
  first(
    things: readonly Thing[],
    where?: Where,
    partner?: Placed,
    apart?: number,
  ): Placed | undefined {
    for (const thing of things) {
      const one = this.put(thing, where, partner, apart);
      if (one) return one;
    }
    return undefined;
  }
}

const T = THINGS;

function lounge(set: RoomSetter, rng: Rng) {
  const sofa = set.first([T.sofa(2.3, true), T.sofa(1.8, true), T.sofa(1.8, false), T.armchair]);
  set.first([T.television(1.6), T.television(1.2)], "opposite", sofa);
  return rng.next() < 0.7 ? set.put(T.armchair, "corner") : undefined;
}

const pictures = (set: RoomSetter, rng: Rng, count: number) => {
  // No picture hangs twice in a room.
  const first = rng.int(5);
  for (let i = 0; i < count; i++) {
    const [w, h] = [
      [0.8, 0.8],
      [0.6, 0.6],
      [1, 0.75],
    ][rng.int(3)] as [number, number];
    set.put(T.picture((first + i) % 5, w, h), "middle");
  }
};

const WISHES: Readonly<Record<Room["kind"], (set: RoomSetter, rng: Rng, plan: Plan) => void>> = {
  living(set, rng) {
    lounge(set, rng);
    set.first([T.bookcase(1.6), T.bookcase(1.1), T.bookcase(0.8)]);
    set.first([T.dining(3), T.dining(2)], "centre");
    set.put(T.lamp, "corner");
    set.put(T.plant(1.3), "corner");
    set.first([T.lowcase(1.2), T.chest]);
    pictures(set, rng, 3);
  },
  kitchen(set, rng) {
    set.first(
      [3.4, 2.8, 2.3, 1.8].flatMap((w) => [T.kitchen(w, true), T.kitchen(w, false)]),
      "corner",
    );
    set.put(T.fridge, "corner");
    set.first([T.dining(3), T.dining(2), T.dining(1)], "centre");
    set.put(T.bin, "corner");
    set.put(T.clock, "middle");
    set.put(T.plant(0.9), "corner");
    pictures(set, rng, 1);
  },
  bath(set, rng) {
    set.first(rng.next() < 0.7 ? [T.bath, T.shower] : [T.shower, T.bath], "corner");
    set.put(T.toilet, "corner");
    set.put(T.basin, "wall");
    set.put(T.washer, "corner");
    set.put(T.towels, "middle");
    set.first([T.carpet(0.9, 0.6), T.carpet(0.7, 0.5)], "centre");
    set.put(T.bin, "corner");
  },
  bedroom(set, rng) {
    if (!set.first([T.bed(1.8), T.bed(1.6), T.bed(1)], "middle")) set.put(T.bed(0.9), "corner");
    set.first(
      [2.4, 1.8, 1.2, 0.9].map((w) => T.wardrobe(w)),
      "corner",
    );
    set.put(T.chest);
    set.put(T.mirror, "middle");
    set.put(T.armchair, "corner");
    set.put(T.plant(1.1), "corner");
    set.first([T.carpet(1.6, 1), T.carpet(1.1, 0.7)], "centre");
    pictures(set, rng, 2);
  },
  child(set, rng) {
    set.put(T.bed(0.95), "corner");
    set.put(T.desk(1.2, false));
    set.put(T.toys);
    set.first([T.lowcase(1.2), T.lowcase(0.8)]);
    set.first([T.wardrobe(1.2), T.wardrobe(0.9)], "corner");
    set.first([T.carpet(1.6, 1.4), T.carpet(1.2, 0.8)], "centre");
    set.put(T.picture(4, 0.7, 0.7), "middle");
    pictures(set, rng, 1);
  },
  study(set, rng) {
    set.put(T.desk(1.5, true));
    set.first([T.bookcase(2), T.bookcase(1.4), T.bookcase(0.9)]);
    set.put(T.sofa(1.8, false));
    set.put(T.bookcase(0.9));
    set.put(T.plant(1.2), "corner");
    set.put(T.lamp, "corner");
    set.first([T.carpet(1.8, 1.2), T.carpet(1.1, 0.8)], "centre");
    pictures(set, rng, 2);
  },
  studio(set, rng, plan) {
    set.first(
      [2.8, 2.3, 1.8].flatMap((w) => [T.kitchen(w, true), T.kitchen(w, false)]),
      "corner",
    );
    set.put(T.fridge, "corner");
    if (!plan.rooms.some(({ kind }) => kind === "bedroom"))
      set.first([T.bed(1.4), T.bed(1)], "corner");
    lounge(set, rng);
    set.first([T.dining(2), T.dining(1)], "centre");
    set.first([T.bookcase(1.1), T.lowcase(0.8)]);
    set.put(T.plant(1.2), "corner");
    pictures(set, rng, 2);
  },
  hall(set, rng) {
    const [w, d] = [set.room.x1 - set.room.x0, set.room.z1 - set.room.z0];
    const long = Math.max(w, d);
    set.first([T.coats(1.2, false), T.coats(0.8, false)]);
    set.put(T.shoes);
    set.put(T.mirror, "middle");
    set.put(T.plant(0.9), "corner");
    // The longer or the wider the hall, the more stands in it.
    for (let i = 0; i < Math.max(long / 3, (w * d) / 5) - 1.9; i++) {
      set.first(
        [
          [T.chest, T.lowcase(1.2)],
          [T.bookcase(1.1), T.chest],
          [T.armchair, T.plant(1.2)],
        ][i % 3] as Thing[],
      );
    }
    const carpets = [long - 3.4, 1.8]
      .filter((length) => length > 1.7)
      .map((length) => T.carpet(0.9, Math.min(length, 5)));
    set.first([...carpets, T.carpet(0.7, 1.2), T.carpet(0.6, 0.9)], "centre");
    pictures(set, rng, Math.min(5, Math.round(long / 2)));
  },
  landing(set, rng, plan) {
    if (plan.facts.kind === "flats") {
      set.put(T.plant(1.1), "corner");
      pictures(set, rng, 1);
      return;
    }
    set.first([T.lowcase(1), T.lowcase(0.7)]);
    set.put(T.plant(0.9), "corner");
    pictures(set, rng, 4);
  },
  stairwell(set, rng) {
    set.put(T.letterboxes, "middle");
    if (rng.next() < 0.7) set.first([T.pram, T.bicycle], "corner");
    set.put(T.bicycle, "corner");
    set.put(T.plant(1), "corner");
    set.put(T.picture(6, 0.9, 0.7), "middle");
  },
  corridor(set, rng, plan) {
    if (plan.facts.kind === "school") {
      for (const w of [2.4, 2.4, 1.6, 1.6, 1.2]) set.put(T.coats(w, true));
      set.put(T.picture(6, 1.4, 1), "middle");
      set.put(T.plant(1.2), "corner");
      pictures(set, rng, 4);
      return;
    }
    set.first([T.coats(0.8, false)]);
    set.put(T.plant(1.2), "corner");
    set.put(T.picture(6, 1.2, 0.9), "middle");
    pictures(set, rng, 3);
  },
  classroom(set, rng) {
    const { room } = set;
    const board = set.put(T.board, "middle");
    if (board) {
      set.first(
        [-1.2, 0].map(() => T.teacherDesk),
        "corner",
      );
      // Rows of desks that look at the board.
      const across = board.heading % Math.PI === 0 ? room.x1 - room.x0 : room.z1 - room.z0;
      const deep = board.heading % Math.PI === 0 ? room.z1 - room.z0 : room.x1 - room.x0;
      const columns = Math.min(3, Math.floor((across - 0.6) / 2.1));
      const middle =
        board.heading % Math.PI === 0
          ? { x: (room.x0 + room.x1) / 2, z: board.z, heading: board.heading }
          : { x: board.x, z: (room.z0 + room.z1) / 2, heading: board.heading };
      for (let row = 0; 2.3 + row * 1.75 + 1.05 < deep - 0.2 && row < 5; row++)
        for (let column = 0; column < columns; column++) {
          const spot = moved(middle, (column - (columns - 1) / 2) * 2.1, 2.3 + row * 1.75);
          set.try(T.schoolDesk, spot.x, spot.z, board.heading);
        }
    }
    set.first([T.wardrobe(1.5), T.lowcase(1.2)], "corner");
    set.put(T.picture(5, 1.5, 1.1), "middle");
    set.put(T.plant(1.2), "corner");
    set.put(T.bin, "corner");
    set.put(T.clock, "middle");
    pictures(set, rng, 2);
  },
  office(set, rng) {
    for (let i = 0; i < 4; i++) set.put(T.desk(1.6, true));
    set.first([T.store(1.4), T.bookcase(1)], "corner");
    set.put(T.plant(1.4), "corner");
    set.put(T.bin, "corner");
    set.put(T.clock, "middle");
    pictures(set, rng, 2);
  },
  meeting(set, rng) {
    set.first([T.conference(5), T.conference(4), T.conference(3), T.conference(2)], "centre");
    set.put(T.board, "middle");
    set.first([T.lowcase(1.4), T.lowcase(1)]);
    set.put(T.plant(1.4), "corner");
    pictures(set, rng, 2);
  },
  shop(set, rng, { facts: { goods = "supermarket" } }) {
    set.first(
      [3.6, 3, 2.4, 2].map((w) => T.counter(w, goods)),
      "middle",
    );
    if (goods === "workshop") {
      set.put(T.workbench);
      set.put(T.tyres, "corner");
      set.put(T.tyres, "corner");
      for (const w of [2, 1.6, 1.2]) set.put(T.store(w));
      set.put(T.ladder, "corner");
      for (let i = 0; i < 3; i++) set.put(T.bicycle);
      set.put(T.picture(0, 0.8, 0.8), "middle");
      return;
    }
    if (goods !== "bakery") {
      set.put(T.cooler);
      for (const w of [2.8, 2.2, 1.8, 1.4]) set.put(T.wallshelf(w));
      const rows = goods === "supermarket" ? 6 : 2;
      for (let i = 0; i < rows; i++)
        set.first([T.gondola(3), T.gondola(2.2), T.gondola(1.6)], "centre", undefined, 1);
      for (const w of [1.8, 1.4, 1]) set.put(T.wallshelf(w));
    } else {
      set.put(T.cooler);
      for (let i = 0; i < 4; i++) set.first([T.dining(2), T.dining(1)], i ? "wall" : "centre");
      set.put(T.wallshelf(1.4));
    }
    set.put(T.plant(1.3), "corner");
    set.put(T.clock, "middle");
    pictures(set, rng, 3);
  },
  nave(set, rng) {
    const { room } = set;
    const [mid, deep] = [(room.x0 + room.x1) / 2, room.z1 - room.z0];
    set.try(T.altar, mid, room.z1, Math.PI);
    set.try(T.runner(1, deep - 4.5), mid, 1.6, 0);
    set.try(T.lectern, mid + 3.1, room.z1 - 2.2, Math.PI);
    const w = Math.min(4.4, (room.x1 - room.x0) / 2 - 0.7 - 1);
    for (let row = 0; 2.4 + row * 1.6 < deep - 4.6; row++)
      for (const side of [-1, 1]) set.try(T.pew(w), mid + side * (0.7 + w / 2), 2.4 + row * 1.6, 0);
    for (let i = 0; i < 8; i++) set.put(T.station, "wall");
    set.put(T.plant(1.4), "corner");
    if (rng.next() < 0.5) set.put(T.plant(1.4), "corner");
  },
  shed(set, rng) {
    const tools = rng.next() < 0.7;
    if (tools) set.first([T.workbench, T.ladder]);
    set.put(T.bicycle);
    set.first([T.store(1.8), T.store(1.2), T.store(0.8)]);
    set.put(T.mower, "corner");
    set.put(T.tyres, "corner");
    if (!tools) set.put(T.bicycle);
    set.put(T.ladder, "corner");
    set.put(T.bin, "corner");
  },
};

/** Some free places to stand in a room, away from its doors and beside no wall, off the way. */
function standing(set: RoomSetter): Stay[] {
  const { room, doors, rng } = set;
  const stays: Stay[] = [];
  const { to } = set.ways([]);
  for (let x = room.x0 + 0.5; x <= room.x1 - 0.5; x += 0.5)
    for (let z = room.z0 + 0.5; z <= room.z1 - 0.5; z += 0.5) {
      const away = Math.min(...doors.map((door) => Math.hypot(door.x - x, door.z - z)));
      if (away < 1.3 || !to(x, z)) continue;
      const door = doors[0] as { x: number; z: number };
      stays.push({ room, x, z, seat: 0, heading: Math.atan2(door.x - x, door.z - z) });
    }
  const some = Array.from({ length: Math.min(6, stays.length) }, () =>
    stays.splice(rng.int(stays.length), 1),
  ).flat();
  return some.filter(
    ({ x, z }) => set.ways([{ x0: x - 0.3, x1: x + 0.3, z0: z - 0.3, z1: z + 0.3 }]).joined,
  );
}

export function furnish(plan: Plan): Furnished {
  const { rooms, facts } = plan;
  const placed: Placed[] = [];
  const stays: Stay[] = [];
  rooms.forEach((room, i) => {
    const rng = createRng(mixSeed(facts.seed, 2, i));
    const set = new RoomSetter(room, plan, rng);
    WISHES[room.kind](set, rng, plan);
    placed.push(...set.placed);
    const seats = set.placed.flatMap((one): Stay[] => {
      const { seat } = one.thing;
      if (!seat) return [];
      const at = moved(one, seat.x, seat.z);
      return [{ room, x: at.x, z: at.z, seat: seat.y, heading: one.heading }];
    });
    stays.push(...seats);
    if (["living", "kitchen", "studio", "shed", "office", "nave", "classroom"].includes(room.kind))
      stays.push(...standing(set));
  });
  return { placed, stays };
}
