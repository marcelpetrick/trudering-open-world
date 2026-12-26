// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: furniture stands on free floor, blocks no door and leaves a way through each room.
import { describe, expect, it } from "vitest";
import {
  furnish,
  type Furnished,
  leafOf,
  meets,
  openingBox,
  walkable,
  WAY,
} from "../../../src/inside/furnish";
import { THINGS } from "../../../src/inside/catalogue";
import type { Side } from "../../../src/inside/facts";
import { createPlan, type Plan, type RoomKind } from "../../../src/inside/plan";
import { KINDS, someHouse } from "./plans";

const SEEDS = Array.from({ length: 40 }, (_, i) => i);

function faults(plan: Plan, { placed }: Furnished): string[] {
  const found: string[] = [];
  const say = (text: string) => found.push(`${plan.facts.kind} ${plan.facts.seed}: ${text}`);
  for (const room of plan.rooms) {
    const here = placed.filter((one) => one.room === room);
    for (const [i, { thing, box }] of here.entries()) {
      for (const other of here.slice(i + 1))
        if (meets(box, other.box)) say(`${thing.name} in ${other.thing.name}`);
      if (
        box.x0 < room.x0 - 0.01 ||
        box.x1 > room.x1 + 0.01 ||
        box.z0 < room.z0 - 0.01 ||
        box.z1 > room.z1 + 0.01
      )
        say(`${thing.name} in a wall`);
      if (box.y1 > room.ceiling) say(`${thing.name} in the ceiling`);
    }
    const solids = here.flatMap((one) => one.solids);
    const doors: { x: number; z: number }[] = [];
    for (const [side, openings] of Object.entries(room.openings))
      for (const { kind, at, half } of openings) {
        if (kind === "window") continue;
        const zone = { ...openingBox(room, side as Side, at, half, 0.8), y0: 0, y1: 2 };
        for (const { thing, box } of here)
          if (meets(box, zone)) say(`${thing.name} in a door way of the ${room.kind}`);
        const near = openingBox(room, side as Side, at, 0, 0.45);
        if (kind !== "shut")
          doors.push({
            x: side === "low" ? near.x1 : near.x0,
            z: side === "front" ? near.z1 : near.z0,
          });
      }
    const { stairs } = plan;
    const { joined } = walkable(
      room,
      [
        ...solids,
        ...(stairs && ["hall", "landing", "stairwell"].includes(room.kind) ? [stairs] : []),
      ],
      doors.length > 0 ? doors : [{ x: (stairs?.x0 ?? 0) + 0.4, z: (stairs?.z1 ?? 0) + 0.45 }],
    );
    if (!joined) say(`no way of ${WAY} m through the ${room.kind}`);
  }
  return found;
}

describe("the furniture (REQ-065)", () => {
  it.each(KINDS)(
    "stands free, off the door ways and with a way of 0.8 m, in every %s",
    (kind) => {
      expect(
        SEEDS.flatMap((seed) => {
          const plan = createPlan(someHouse(kind, seed));
          return faults(plan, furnish(plan));
        }),
      ).toEqual([]);
    },
    120_000,
  );

  it("gives each kind of room what it needs", () => {
    const count: Record<string, number> = {};
    const has: Record<string, number> = {};
    for (const kind of KINDS)
      for (const seed of SEEDS) {
        const plan = createPlan(someHouse(kind, seed));
        const { placed } = furnish(plan);
        for (const room of plan.rooms) {
          count[room.kind] = (count[room.kind] ?? 0) + 1;
          for (const name of new Set(
            placed.filter((one) => one.room === room).map(({ thing }) => thing.name),
          ))
            has[`${room.kind}: ${name}`] = (has[`${room.kind}: ${name}`] ?? 0) + 1;
        }
      }
    const share = (room: RoomKind, name: string) =>
      (has[`${room}: ${name}`] ?? 0) / (count[room] ?? 1);
    const most: [RoomKind, string, number][] = [
      ["living", "sofa", 0.95],
      ["living", "bookcase", 0.7],
      ["living", "television", 0.7],
      ["kitchen", "kitchen", 0.98],
      ["kitchen", "dining table", 0.6],
      ["bath", "toilet", 0.95],
      ["bath", "basin", 0.9],
      ["bedroom", "bed", 0.98],
      ["bedroom", "wardrobe", 0.8],
      ["classroom", "blackboard", 0.98],
      ["classroom", "school desk", 0.98],
      ["corridor", "coat hooks", 0.9],
      ["shop", "counter", 1],
      ["nave", "altar", 1],
      ["nave", "pew", 1],
      ["office", "desk", 0.95],
      ["shed", "bicycle", 0.7],
      ["hall", "coat hooks", 0.7],
    ];
    expect(
      most
        .filter(([room, name, least]) => share(room, name) < least)
        .map(([room, name]) => `${room}: ${name} ${share(room, name).toFixed(2)}`),
    ).toEqual([]);
  }, 240_000);

  it("keeps the open leaves of the doors off the furniture, most of them flat on the wall", () => {
    const wrong: string[] = [];
    const leaves = { all: 0, flat: 0 };
    for (const kind of KINDS)
      for (const seed of SEEDS.slice(0, 15)) {
        const plan = createPlan(someHouse(kind, seed));
        const { placed } = furnish(plan);
        for (const room of plan.rooms)
          for (const side of ["front", "back", "low", "high"] as const)
            for (const one of room.openings[side]) {
              const leaf = leafOf(plan, room, side, one);
              if (!leaf) continue;
              leaves.all++;
              if (leaf.flat) leaves.flat++;
              for (const { thing, box } of placed.filter((other) => other.room === room))
                if (meets(box, leaf.box))
                  wrong.push(`${kind} ${seed}: ${thing.name} in a door leaf`);
            }
      }
    expect(wrong).toEqual([]);
    expect(leaves.flat / leaves.all).toBeGreaterThan(0.75);
  }, 120_000);

  it("turns a door leaf away from a window beside the door", () => {
    const plan = createPlan(someHouse("home", 3, { low: -4, high: 4, depth: 12, storeys: 1 }));
    const door = { kind: "door", at: 3, half: 0.45, low: 0, high: 2.05 } as const;
    const leafBeside = (at: number | undefined) => {
      const window = { kind: "window", at: at ?? 0, half: 0.5, low: 0.9, high: 2.2 } as const;
      const room = {
        ...{ kind: "study", level: 0, ceiling: 2.7, x0: 0, x1: 7, z0: 0, z1: 4 },
        openings: {
          front: at === undefined ? [door] : [door, window],
          back: [],
          low: [],
          high: [],
        },
      } as unknown as Plan["rooms"][number];
      return leafOf({ ...plan, rooms: [room] }, room, "front", door);
    };
    // The nearer corner is at the lower end, unless a window is in the way there.
    expect(leafBeside(undefined)).toMatchObject({ end: -1, flat: true });
    expect(leafBeside(1.4)).toMatchObject({ end: 1, flat: true });
    expect(leafBeside(4.6)).toMatchObject({ end: -1, flat: true });
  });

  it("lets nobody stand in the way through a room", () => {
    const wrong: string[] = [];
    for (const kind of KINDS)
      for (const seed of SEEDS.slice(0, 15)) {
        const plan = createPlan(someHouse(kind, seed));
        const { placed, stays } = furnish(plan);
        for (const { room, x, z, seat } of stays) {
          if (seat > 0 || kind === "shop") continue;
          const person = { x0: x - 0.3, x1: x + 0.3, z0: z - 0.3, z1: z + 0.3 };
          const doors = Object.entries(room.openings).flatMap(([side, openings]) =>
            openings
              .filter(({ kind }) => kind === "door" || kind === "front")
              .map(({ at }) => {
                const near = openingBox(room, side as Side, at, 0, 0.45);
                return {
                  x: side === "low" ? near.x1 : near.x0,
                  z: side === "front" ? near.z1 : near.z0,
                };
              }),
          );
          const solids = placed.filter((one) => one.room === room).flatMap((one) => one.solids);
          if (!walkable(room, [...solids, person], doors).joined)
            wrong.push(`${kind} ${seed}: ${room.kind}`);
        }
      }
    expect(wrong).toEqual([]);
  }, 120_000);

  it("puts a small bed into a corner of a bedroom without room for a bigger one", () => {
    const plan = createPlan(someHouse("home", 241, { storeys: 2 }));
    const { placed } = furnish(plan);
    const beds = placed.filter(
      ({ room, thing }) => room.kind === "bedroom" && thing.name === "bed",
    );
    const [small] = beds.filter(({ thing }) => thing.w < 1);
    if (!small) throw new Error("no small bed");
    expect(beds.filter(({ room }) => room === small.room)).toEqual([small]);
    expect(small.thing.w).toBe(0.9);
    const { box, room } = small;
    const [aside, behind] = [
      Math.min(box.x0 - room.x0, room.x1 - box.x1),
      Math.min(box.z0 - room.z0, room.z1 - box.z1),
    ];
    expect(Math.max(aside, behind)).toBeLessThan(0.11);
  });

  it("gives a classroom with windows all along its walls no board, and so no rows of desks", () => {
    const school = someHouse("school", 34);
    const { low, high, depth } = school;
    const windows = (["front", "back", "low", "high"] as const).flatMap((side) => {
      const [from, to] = side === "front" || side === "back" ? [low, high] : [0, depth];
      return Array.from({ length: 12 }, (_, i) => ({
        ...{ side, at: from + ((i + 0.5) * (to - from)) / 12 },
        ...{ half: 1, storey: 0, french: true },
      }));
    });
    const plan = createPlan({ ...school, windows });
    const { placed } = furnish(plan);
    const rooms = plan.rooms.filter(({ kind }) => kind === "classroom");
    const count = (name: string) =>
      rooms.map(
        (room) =>
          placed.filter((one) => one.room === room && one.thing === THINGS[name as "board"]).length,
      );
    const [boards, desks] = [count("board"), count("schoolDesk")];
    expect(boards.toSorted()).toEqual([0, 1]);
    expect(desks[boards.indexOf(0)]).toBe(0);
    expect(desks[boards.indexOf(1)]).toBeGreaterThan(5);
    expect(count("teacherDesk")[boards.indexOf(0)]).toBe(0);
  });

  it("reaches nothing in a room whose first door is blocked", () => {
    const room = { x0: 0, x1: 4, z0: 0, z1: 4 } as Plan["rooms"][number];
    const doors = [
      { x: 2, z: 0.45 },
      { x: 2, z: 3.5 },
    ];
    const open = walkable(room, [], doors);
    expect(open).toMatchObject({ reached: open.free, joined: true });
    expect(open.free).toBeGreaterThan(900);
    const shut = walkable(room, [{ x0: 1.5, x1: 2.5, z0: 0, z1: 1 }], doors);
    expect(shut).toMatchObject({ reached: 0, joined: false });
    expect(shut.free).toBeGreaterThan(700);
    expect(shut.to(2, 3.5)).toBe(false);
  });

  it("fills a long hall", () => {
    const plan = createPlan(someHouse("home", 3, { low: -4, high: 4, depth: 12, storeys: 1 }));
    const { placed } = furnish(plan);
    const hall = placed.filter(({ room }) => room.kind === "hall");
    expect(hall.filter(({ solids }) => solids.length > 0).length).toBeGreaterThan(3);
  });
});
