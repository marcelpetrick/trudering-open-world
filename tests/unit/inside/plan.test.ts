// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: the rooms of a house.
import { describe, expect, it } from "vitest";
import { createPlan, DOOR, type Plan, type RoomKind, WALL } from "../../../src/inside/plan";
import { faults, KINDS, someHouse } from "./plans";

const SEEDS = Array.from({ length: 150 }, (_, i) => i);
describe("the rooms of a house (REQ-065)", () => {
  it.each(KINDS)("has rooms with a way to each of them, for every size of %s", (kind) => {
    expect(SEEDS.flatMap((seed) => faults(createPlan(someHouse(kind, seed))))).toEqual([]);
  });

  it.each(KINDS)("leaves wall between the holes and in each corner, in every %s", (kind) => {
    // The strips at the foot of the wall fill these gaps (shell.ts), also where a door had to stand
    // clear of the stairs.
    const gaps = SEEDS.flatMap((seed) =>
      createPlan(someHouse(kind, seed)).rooms.flatMap(({ openings, x0, x1, z0, z1 }) =>
        Object.entries(openings).flatMap(([side, holes]) => {
          const [from, to] = side === "front" || side === "back" ? [x0, x1] : [z0, z1];
          const sorted = [...holes].sort((a, b) => a.at - b.at);
          const starts = [from, ...sorted.map(({ at, half }) => at + half)];
          const ends = [...sorted.map(({ at, half }) => at - half), to];
          return ends.map((end, i) => end - (starts[i] as number));
        }),
      ),
    );
    expect(gaps.length).toBeGreaterThan(4 * SEEDS.length - 1);
    expect(gaps.filter((gap) => !(gap >= 0.12 - 1e-9))).toEqual([]);
  });

  it.each([0, 1, 2])("gives every home a room to live in, with %i more storeys", (more) => {
    const poor = SEEDS.map((seed) => createPlan(someHouse("home", seed, { storeys: 1 + more })))
      .filter(({ rooms }) => !rooms.some(({ kind }) => kind === "living" || kind === "studio"))
      .map(({ facts }) => facts.seed);
    expect(poor).toEqual([]);
  });

  it("gives the same house the same rooms, and another house others", () => {
    const [a, b, c] = [1, 1, 2].map((seed) =>
      JSON.stringify(createPlan({ ...someHouse("home", 5), seed })),
    );
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  const kindsOf = (plan: Plan, level?: number) =>
    plan.rooms
      .filter((room) => level === undefined || room.level === level)
      .map(({ kind }) => kind);
  const big = { low: -5.5, high: 5.5, depth: 11 };

  it("gives a big home a hall, a living room, a kitchen, a bath and bedrooms", () => {
    const flat = kindsOf(createPlan(someHouse("home", 1, { ...big, storeys: 1 })));
    for (const kind of ["hall", "living", "kitchen", "bath", "bedroom"] as RoomKind[])
      expect(flat).toContain(kind);
  });

  it("puts bedrooms and a bath upstairs when the house has storeys", () => {
    const plan = createPlan(someHouse("home", 1, { ...big, storeys: 2 }));
    expect(plan.stairs).toBeDefined();
    expect(kindsOf(plan, 1)).toEqual(expect.arrayContaining(["landing", "bedroom", "bath"]));
    expect(kindsOf(plan, 0)).toEqual(expect.arrayContaining(["hall", "living", "kitchen"]));
  });

  it("gives a block a staircase and one flat, a school two classrooms, a shed one room", () => {
    expect(kindsOf(createPlan(someHouse("flats", 3, big)))).toEqual(
      expect.arrayContaining(["stairwell", "hall", "living", "kitchen", "bath", "landing"]),
    );
    expect(kindsOf(createPlan(someHouse("school", 3, big)))).toEqual([
      "corridor",
      "classroom",
      "classroom",
    ]);
    expect(kindsOf(createPlan(someHouse("shed", 3)))).toEqual(["shed"]);
    expect(kindsOf(createPlan(someHouse("church", 3)))).toEqual(["nave"]);
    expect(kindsOf(createPlan(someHouse("shop", 3)))).toEqual(["shop"]);
    expect(kindsOf(createPlan(someHouse("office", 3, big)))).toEqual(
      expect.arrayContaining(["corridor", "office"]),
    );
  });

  it("keeps the windows of the facade", () => {
    const { rooms } = createPlan(someHouse("home", 1, { ...big, storeys: 2 }));
    const windows = rooms
      .flatMap(({ openings }) => Object.values(openings).flat())
      .filter(({ kind }) => kind === "window");
    expect(windows.length).toBeGreaterThan(8);
    expect(windows.every(({ low, high }) => low < high && high < 2.7)).toBe(true);
  });

  it("knows the walls between the rooms", () => {
    const { passages } = createPlan(someHouse("home", 1, big));
    for (const { x0, x1, z0, z1 } of passages)
      expect([x1 - x0, z1 - z0].map((size) => Number(size.toFixed(3))).sort()).toEqual([
        WALL,
        DOOR,
      ]);
  });
});
