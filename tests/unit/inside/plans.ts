// SPDX-License-Identifier: GPL-3.0-or-later
import type { FacadeWindow, HouseFacts, HouseKind, Side } from "../../../src/inside/facts";
import { DOOR, type Plan, type Rect, type Room } from "../../../src/inside/plan";
import { createRng } from "../../../src/npc/rng";

export const KINDS: readonly HouseKind[] = [
  "home",
  "flats",
  "school",
  "shop",
  "church",
  "shed",
  "office",
];

/** A house of a kind with a size, storeys and windows from its seed. */
export function someHouse(
  kind: HouseKind,
  seed: number,
  more: Partial<HouseFacts> = {},
): HouseFacts {
  const rng = createRng(seed * 7919 + 13);
  const garage = kind === "shed" && rng.next() < 0.5;
  const width = garage ? 2.4 : 1;
  const low = -width / 2 - rng.range(0.1, 9);
  const high = width / 2 + rng.range(0.1, 9);
  const depth = rng.range(2, 14);
  const storeys = kind === "shed" ? 0 : 1 + rng.int(4);
  const windows: FacadeWindow[] = [];
  for (const side of ["front", "back", "low", "high"] as Side[]) {
    const [from, to] = side === "front" || side === "back" ? [low, high] : [0, depth];
    for (let at = from + 1.2; at < to - 1; at += 2.4)
      for (let storey = 0; storey < storeys; storey++)
        windows.push({ side, at, half: 0.6, storey, french: storey > 0 && seed % 3 === 0 });
  }
  return {
    kind,
    goods:
      kind === "shop"
        ? (["bakery", "supermarket", "pharmacy", "workshop"] as const)[seed % 4]
        : undefined,
    place: undefined,
    seed,
    low,
    high,
    depth,
    storeys,
    door: { width, height: garage ? 2.1 : 2.2, garage },
    windows,
    heading: 0,
    ...more,
  };
}

const overlap = (a: Rect, b: Rect) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 &&
  Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.01;
const touches = (a: Rect, b: Rect) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > -0.01 &&
  Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > -0.01;

/** What is wrong with a plan, in words. */
export function faults(plan: Plan): string[] {
  const { rooms, passages, stairs, facts } = plan;
  const found: string[] = [];
  const say = (text: string) => found.push(`${facts.kind} ${facts.seed}: ${text}`);
  for (const [i, room] of rooms.entries()) {
    const [w, d] = [room.x1 - room.x0, room.z1 - room.z0];
    if (Math.min(w, d) < 1.35) say(`${room.kind} of ${w.toFixed(2)} x ${d.toFixed(2)} m`);
    for (const other of rooms.slice(i + 1))
      if (other.level === room.level && overlap(room, other)) say(`${room.kind} in ${other.kind}`);
    for (const [side, openings] of Object.entries(room.openings)) {
      const [from, to] =
        side === "front" || side === "back" ? [room.x0, room.x1] : [room.z0, room.z1];
      for (const [j, one] of openings.entries()) {
        if (one.at - one.half < from + 0.02 || one.at + one.half > to - 0.02)
          say(`${one.kind} in a corner of ${room.kind}`);
        if (openings.slice(j + 1).some((two) => Math.abs(one.at - two.at) < one.half + two.half))
          say("two openings in one place");
      }
    }
  }
  // Everything is reached from the front door.
  const seen = new Set<Room>([rooms[0] as Room]);
  // Each round reaches at least one more room.
  rooms.forEach(() => {
    for (const passage of passages) {
      const joined = rooms.filter((room) => room.level === passage.level && touches(room, passage));
      if (joined.length !== 2) say(`a door way with ${joined.length} rooms`);
      if (joined.some((room) => seen.has(room))) joined.forEach((room) => seen.add(room));
    }
    if (stairs) rooms.filter(({ kind }) => kind === "landing").forEach((room) => seen.add(room));
  });
  if (seen.size < rooms.length) say(`${rooms.length - seen.size} rooms without a way`);
  if (stairs) {
    const well = rooms[0] as Room;
    if (stairs.x0 < well.x0 - 0.01 || stairs.x1 > well.x1 + 0.01 || stairs.z1 > well.z1 - DOOR)
      say("stairs outside the hall");
    if (well.x1 - well.x0 - (stairs.x1 - stairs.x0) < 1) say("no way beside the stairs");
    // The wall at the stairs has no door beside the steps.
    const closed = stairs.open === "low" ? "high" : "low";
    for (const room of rooms.filter(
      ({ kind }) => kind === "hall" || kind === "landing" || kind === "stairwell",
    ))
      if (room.x0 === well.x0)
        for (const one of room.openings[closed])
          if (one.kind === "door" && one.at + one.half > stairs.z0 && one.at - one.half < stairs.z1)
            say("a door behind the stairs");
  }
  return found;
}
