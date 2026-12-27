// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: who sees that the player breaks something: distance, view, houses, and one at a time.
import { describe, expect, it } from "vitest";
import { createIncidents, type Incident } from "../../../../src/npc/street/incidents";
import { createWitnesses, openSight, type Bystander } from "../../../../src/npc/street/witness";

const open = () => false;
const DEGREE = Math.PI / 180;

/** Somebody at a distance from (0, 0) along +z who looks so many degrees past it. */
const person = (id: number, distance: number, change: Partial<Bystander> = {}): Bystander => ({
  ...{ id, x: 0, z: distance, heading: Math.PI, state: "walk" },
  ...change,
});

/** A broken hedge at (0, 0). */
const broken = (): Incident =>
  createIncidents().harm({ what: "hedge", x: 0, z: 0, by: "vehicle" }, 0);

const sees = (one: Bystander, inside: (x: number, z: number) => boolean = open) =>
  createWitnesses().find(broken(), 0, [one], inside) === one;

describe("REQ-088 a witness", () => {
  it("sees 35 m far", () => {
    expect([sees(person(1, 34.9)), sees(person(1, 35.1))]).toEqual([true, false]);
  });

  it.each([
    [99, true],
    [101, false],
    [-99, true],
    [-101, false],
    [180, false],
  ])("who looks %i degrees past it sees it: %s", (degrees, seen) => {
    // Whatever the way to the damage is, also where the angle jumps from 180 to -180 degrees.
    for (const way of [0, 90, 170, 180, 270, 350]) {
      const [x, z] = [-10 * Math.sin(way * DEGREE), -10 * Math.cos(way * DEGREE)];
      const heading = (way + degrees) * DEGREE;
      expect([way, sees(person(1, 0, { x, z, heading }))]).toEqual([way, seen]);
      expect(sees(person(1, 0, { x, z, heading: heading - 2 * Math.PI }))).toBe(seen);
    }
  });

  it("sees nothing through a house, and a house behind them does not matter", () => {
    const house = (from: number, to: number) => (_: number, z: number) => z > from && z < to;
    expect(sees(person(1, 20), house(9.4, 10.6))).toBe(false);
    expect(sees(person(1, 20), house(20.5, 30))).toBe(true);
    expect(sees(person(1, 20), house(-5, -0.5))).toBe(true);
  });

  it("neither runs away nor stands on a crossing", () => {
    const states = ["walk", "wait", "look", "greet", "flee", "cross"] as const;
    expect(states.map((state) => sees(person(1, 5, { state })))).toEqual([
      ...[true, true, true, true, false, false],
    ]);
  });
});

describe("REQ-088 the line of sight", () => {
  it("is looked at once each metre between the ends, on the straight line", () => {
    const points: [number, number][] = [];
    openSight({ x: 1, z: 1 }, { x: 4, z: 5 }, (x, z) => points.push([x, z]) < 0);
    expect(points.map((one) => one.map((n) => Number(n.toFixed(6))))).toEqual([
      ...[
        [1.6, 1.8],
        [2.2, 2.6],
        [2.8, 3.4],
        [3.4, 4.2],
      ],
    ]);
  });
});

describe("REQ-088 the choice of a witness", () => {
  it("is the nearest one who sees it, and the incident knows them", () => {
    const incident = broken();
    const people = [person(1, 20), person(2, 5, { heading: 0 }), person(3, 10), person(4, 15)];
    expect(createWitnesses().find(incident, 0, people, open)?.id).toBe(3);
    expect(incident.who).toBe(3);
  });

  it("is one for each incident", () => {
    const [witnesses, incident] = [createWitnesses(), broken()];
    expect(witnesses.find(incident, 0, [person(1, 5)], open)?.id).toBe(1);
    expect(witnesses.find(incident, 60, [person(2, 5)], open)).toBeUndefined();
    expect(incident.who).toBe(1);
  });

  it("can come with a later part of the pass, when nobody saw the first one", () => {
    const [witnesses, incident] = [createWitnesses(), broken()];
    expect(witnesses.find(incident, 0, [person(1, 40)], open)).toBeUndefined();
    expect(incident.who).toBeUndefined();
    incident.z = 10;
    expect(witnesses.find(incident, 0.1, [person(1, 40)], open)?.id).toBe(1);
  });

  it("tests the nearest eight for a house, not more", () => {
    const people = Array.from({ length: 9 }, (_, id) => person(id, 2 + id));
    /** The nearest `count` people stand behind a house: each needs one look at the line. */
    const find = (count: number) => {
      let looks = 0;
      return createWitnesses().find(broken(), 0, people, () => ++looks <= count)?.id;
    };
    expect([find(7), find(8)]).toEqual([7, undefined]);
  });

  it("leaves 6 s between two witnesses", () => {
    const people = [person(1, 5), person(2, 6)];
    const at = (time: number) => {
      const witnesses = createWitnesses();
      witnesses.find(broken(), 0, people, open);
      return witnesses.find(broken(), time, people, open)?.id;
    };
    expect([at(5.9), at(6)]).toEqual([undefined, 2]);
  });

  it("takes the same one again after 20 s, or before when nobody else saw it", () => {
    const again = (time: number, people: readonly Bystander[]) => {
      const witnesses = createWitnesses();
      witnesses.find(broken(), 0, [person(1, 5)], open);
      return witnesses.find(broken(), time, people, open)?.id;
    };
    const [near, far] = [person(1, 5), person(2, 30)];
    expect([again(19.9, [near, far]), again(20, [near, far])]).toEqual([2, 1]);
    expect(again(6, [near])).toBe(1);
    expect(again(6, [near, person(2, 40)])).toBe(1);
  });
});
