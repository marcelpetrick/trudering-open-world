// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: what the police know of a player, and how two wanted players share the ten cars by it.
import { describe, expect, it } from "vitest";
import { createRecord, createShares, type Hunted } from "../../../src/police/record";
import { POLICE, steps } from "../../../src/police/rules";

describe("REQ-104 the record of a player at the police", () => {
  it("adds up the deeds: a police car weighs more than a hit, and the end of one the most", () => {
    const { hit, ticket, camera, theft, ram, wreck } = POLICE.deeds;
    for (const small of [ticket, camera, theft]) {
      expect(small).toBeGreaterThan(hit);
      expect(small).toBeLessThan(ram);
    }
    expect(wreck).toBeGreaterThan(ram);
    const record = createRecord();
    expect(record.points).toBe(0);
    record.count("hit");
    expect(record.points).toBe(hit);
    record.count("ram");
    record.count("wreck");
    expect(record.points).toBe(hit + ram + wreck);
  });

  it("counts the same object once within 5 s, and another one at once", () => {
    const record = createRecord();
    record.count("hit", "traffic:1");
    record.count("hit", "traffic:1");
    expect(record.points).toBe(1);
    record.count("hit", "traffic:2");
    expect(record.points).toBe(2);
    for (let i = 0; i < steps(5) - 1; i++) record.step();
    record.count("hit", "traffic:1");
    expect(record.points).toBe(2);
    record.step();
    record.count("hit", "traffic:1");
    expect(record.points).toBe(3);
  });

  it("is empty after an arrest, and the next hit counts at once", () => {
    const record = createRecord();
    record.count("hit", "traffic:1");
    record.clear();
    expect(record.points).toBe(0);
    record.count("hit", "traffic:1");
    expect(record.points).toBe(1);
  });
});

describe("REQ-104 the shares of the ten cars", () => {
  const RED = { id: 0, wanted: true };
  const BLUE = { id: 1, wanted: true };
  /** What red and blue get in the first step, for these points. */
  function shares(red: number, blue: number, changes: { red?: object; blue?: object } = {}) {
    const all = createShares().step([
      { ...RED, points: red, ...changes.red },
      { ...BLUE, points: blue, ...changes.blue },
    ]);
    return [all.get(0), all.get(1)];
  }

  it.each([
    // Equal ones share as before.
    [4, 4, 5, 5],
    [0, 0, 5, 5],
    // One point more is worse, and one and a half times as much is the last of the small step.
    [10, 9, 6, 4],
    [6, 4, 6, 4],
    [7, 4, 7, 3],
    // Never more than 7, and never less than 3 for the other one.
    [90, 1, 7, 3],
    [1, 0, 7, 3],
  ])("%i points against %i give %i cars and %i", (worse, other, most, least) => {
    const [more, less] = [most, least].map((share) => ({ share, more: Math.max(0, share - 5) }));
    expect(shares(worse, other)).toEqual([more, less]);
    expect(shares(other, worse)).toEqual([less, more]);
    expect(most + least).toBe(POLICE.most);
  });

  it("whoever is not wanted any more counts for nothing, and nobody gets cars before their time", () => {
    const off = { wanted: false };
    expect(shares(90, 4, { red: off })).toEqual([
      { share: 3, more: 0 },
      { share: 7, more: 0 },
    ]);
    expect(shares(90, 4, { red: off, blue: off })).toEqual([
      { share: 5, more: 0 },
      { share: 5, more: 0 },
    ]);
  });

  it("one alone may have all ten, and three have the same share", () => {
    const step = (...active: Hunted[]) => [...createShares().step(active)];
    const third = { id: 2, wanted: true, points: 30 };
    expect(step()).toEqual([]);
    expect(step(third)).toEqual([[2, { share: 10, more: 0 }]]);
    expect(step({ ...RED, points: 1 }, { ...BLUE, points: 2 }, third)).toEqual([
      [0, { share: 3, more: 0 }],
      [1, { share: 3, more: 0 }],
      [2, { share: 3, more: 0 }],
    ]);
  });

  it("they stay for 10 s, also when the two take turns in every step", () => {
    const all = createShares();
    const seen: (number | undefined)[] = [];
    for (let i = 0; i < steps(3 * POLICE.shareTime); i++) {
      const now = all.step([
        { ...RED, points: 10 + (i % 2) },
        { ...BLUE, points: 11 - (i % 2) },
      ]);
      seen.push(now.get(0)?.share);
      expect((now.get(0)?.share ?? 0) + (now.get(1)?.share ?? 0)).toBe(POLICE.most);
    }
    const changes = seen.filter((share, i) => i > 0 && share !== seen[i - 1]).length;
    expect(changes).toBeLessThanOrEqual(2);
  });

  it("they follow the records after 10 s, and at once when somebody is wanted or not any more", () => {
    const all = createShares();
    const red = (points: number, blue: Partial<Hunted> = {}) =>
      all
        .step([
          { ...BLUE, points: 4, ...blue },
          { ...RED, points },
        ])
        .get(0)?.share;
    expect(red(4)).toBe(5);
    for (let i = 1; i < steps(POLICE.shareTime); i++) expect(red(40)).toBe(5);
    expect(red(40)).toBe(7);
    expect(red(1)).toBe(7);
    // Blue drives off free: there is nobody to share with.
    expect(red(1, { wanted: false })).toBe(7);
    expect(red(1)).toBe(3);
    expect(all.step([{ ...RED, points: 1 }]).get(0)?.share).toBe(10);
  });
});
