// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: who waits at the bus stops, and when the next ones come.
import { describe, expect, it } from "vitest";
import { MOST_GUESTS } from "../../../src/npc/places";
import {
  createWaves,
  groupOf,
  WAIT,
  type WaitingStop,
  type WavesView,
} from "../../../src/riders/waves";

/** A stop with `places` places in a row. */
const stop = (x: number, places = 6): WaitingStop => ({
  x,
  z: 0,
  waiting: Array.from({ length: places }, (_, i) => ({ x: x + i, z: 1 })),
});
const at = (x: number, now = 0, changes: Partial<WavesView> = {}): WavesView => ({
  player: { x, z: 0 },
  now,
  others: 0,
  canSee: () => true,
  ...changes,
});
const unseen = { canSee: () => false };
/** The first wave of this seed is a group at stop 0 (or nobody). */
const seedWith = (full: boolean) => {
  for (let seed = 1; ; seed++) if (groupOf(seed, 0, 0, 6).length > 0 === full) return seed;
};
const start = (sites: readonly WaitingStop[], seed = seedWith(true)) => {
  let id = 100;
  return createWaves({ seed, stops: sites, newId: () => id++ });
};
const all = (waves: ReturnType<typeof start>, count: number) =>
  Array.from({ length: count }, (_, i) => waves.at(i)).flat();
/** Moves the player in steps that are no jump. */
const walk = (waves: ReturnType<typeof start>, from: number, to: number, view = at(0)) => {
  const steps = Math.ceil(Math.abs(to - from) / 10);
  for (let i = 1; i <= steps; i++)
    waves.step({ ...view, player: { x: from + ((to - from) * i) / steps, z: 0 } });
};

describe("a group (REQ-090)", () => {
  const groups = Array.from({ length: 4000 }, (_, i) => groupOf(7, i % 80, Math.floor(i / 80), 6));

  it("has 3 to 6 people, and 30 % of the stops have none", () => {
    const sizes = groups.map(({ length }) => length);
    expect(new Set(sizes)).toEqual(new Set([0, 3, 4, 5, 6]));
    expect(sizes.filter((size) => size === 0).length / sizes.length).toBeCloseTo(WAIT.empty, 1);
    for (const size of [3, 4, 5, 6])
      expect(sizes.filter((other) => other === size).length).toBeGreaterThan(4000 * 0.7 * 0.2);
  });

  it("is never bigger than the places of its stop, and nobody shares one", () => {
    for (let wave = 0; wave < 200; wave++) {
      for (const places of [0, 1, 2, 4, 6]) {
        const group = groupOf(3, 5, wave, places);
        expect(group.length).toBeLessThanOrEqual(places);
        expect(new Set(group.map(({ place }) => place)).size).toBe(group.length);
        for (const { place } of group) expect(place).toBeLessThan(places);
      }
    }
  });

  it("is the same for the same seed, stop and wave, and another one otherwise", () => {
    const looks = (seed: number, index: number, wave: number) =>
      groupOf(seed, index, wave, 6).map(({ look }) => look);
    const [seed] = [seedWith(true)];
    expect(looks(seed, 0, 0)).toEqual(looks(seed, 0, 0));
    // Each stop and each wave has numbers of its own: wave 64 of stop 0 is not wave 0 of stop 1.
    const keys = new Set<string>();
    let filled = 0;
    for (let index = 0; index < 20; index++) {
      for (let wave = 0; wave < 130; wave++) {
        const group = looks(seed, index, wave);
        if (group.length === 0) continue;
        filled += 1;
        keys.add(group.join());
      }
    }
    expect(keys.size).toBe(filled);
  });
});

describe("groups near the player (REQ-090)", () => {
  it("are there at once after the start or a jump, within 300 m", () => {
    const waves = start([stop(0)]);
    waves.step(at(301));
    expect(waves.at(0)).toEqual([]);
    const other = start([stop(0)]);
    other.step(at(299));
    expect(other.at(0).length).toBeGreaterThanOrEqual(3);
    const jumped = start([stop(0)]);
    jumped.step(at(1000));
    jumped.step(at(20));
    expect(jumped.at(0).length).toBeGreaterThanOrEqual(3);
  });

  it("come within 300 m and go beyond 340 m, with the same people on the way back", () => {
    const waves = start([stop(0)]);
    waves.step(at(400));
    walk(waves, 400, 301);
    expect(waves.at(0)).toEqual([]);
    walk(waves, 301, 299);
    const group = waves.at(0);
    expect(group.length).toBeGreaterThanOrEqual(3);
    walk(waves, 299, 339);
    expect(waves.at(0)).toEqual(group);
    walk(waves, 339, 341);
    expect(waves.at(0)).toEqual([]);
    walk(waves, 341, 299);
    expect(waves.at(0)).toEqual(group);
  });

  it("do not appear in view when they come into a running game", () => {
    let id = 0;
    const options = { seed: seedWith(true), stops: [stop(0)], newId: () => id++ };
    const waves = createWaves({ ...options, start: { x: 20, z: 0 } });
    waves.step(at(20));
    expect(waves.at(0)).toEqual([]);
    waves.step(at(20, 1, unseen));
    expect(waves.at(0).length).toBeGreaterThanOrEqual(3);
    // A jump on the way there puts them there at once, as ever.
    const other = createWaves({ ...options, start: { x: 900, z: 0 } });
    other.step(at(20));
    expect(other.at(0).length).toBeGreaterThanOrEqual(3);
  });

  it("come once their places are found", () => {
    const site = { ...stop(0), waiting: [] as WaitingStop["waiting"] };
    const waves = start([site]);
    waves.step(at(20));
    expect(waves.at(0)).toEqual([]);
    site.waiting = stop(0).waiting;
    waves.step(at(20, 1, unseen));
    expect(waves.at(0).length).toBeGreaterThanOrEqual(3);
  });

  it("have ids of their own", () => {
    const waves = start([stop(0), stop(50), stop(100)]);
    waves.step(at(50));
    const ids = all(waves, 3).map(({ id }) => id);
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("are never more than the places for guests, with the others who are out", () => {
    const sites = Array.from({ length: 60 }, (_, i) => stop(i));
    for (const others of [0, 40, 89, 90]) {
      const waves = start(sites);
      waves.step(at(0, 0, { others }));
      const count = all(waves, 60).length;
      expect(count + others).toBeLessThanOrEqual(MOST_GUESTS);
      expect(count + others).toBeGreaterThan(MOST_GUESTS - WAIT.most);
    }
  });

  it("wait for a moment out of view when there was no room for them before", () => {
    const waves = start([stop(0)]);
    waves.step(at(20, 0, { others: 90 }));
    waves.step(at(20, 1));
    expect(waves.at(0)).toEqual([]);
    waves.step(at(20, 2, unseen));
    expect(waves.at(0).length).toBeGreaterThanOrEqual(3);
  });
});

describe("the next group (REQ-090)", () => {
  /** Everybody at stop 0 has got on at `now`. */
  const pickUp = (waves: ReturnType<typeof start>, now: number) => {
    const group = waves.at(0);
    for (const { id } of group) expect(waves.take(id, now)?.id).toBe(id);
    expect(waves.at(0)).toEqual([]);
    return group;
  };

  it("comes 90 s after the pickup, and never in view", () => {
    // A seed with somebody in the first two waves.
    let seed = 1;
    while (groupOf(seed, 0, 0, 6).length === 0 || groupOf(seed, 0, 1, 6).length === 0) seed += 1;
    const waves = start([stop(0)], seed);
    waves.step(at(20, 0));
    const first = pickUp(waves, 10);
    waves.step(at(20, 99.9, unseen));
    expect(waves.at(0)).toEqual([]);
    waves.step(at(20, 100));
    expect(waves.at(0)).toEqual([]);
    // One place in view is enough.
    waves.step(at(20, 101, { canSee: (x) => x === 5 }));
    expect(waves.at(0)).toEqual([]);
    waves.step(at(20, 102, unseen));
    const second = waves.at(0);
    expect(second).toHaveLength(groupOf(seed, 0, 1, 6).length);
    expect(second.map(({ id }) => id)).not.toContain(first[0]?.id);
  });

  it("counts the time also while the player is away", () => {
    let seed = 1;
    while (groupOf(seed, 0, 0, 6).length === 0 || groupOf(seed, 0, 1, 6).length === 0) seed += 1;
    const waves = start([stop(0)], seed);
    waves.step(at(20, 0));
    pickUp(waves, 0);
    waves.step(at(900, 1));
    waves.step(at(200, 80));
    expect(waves.at(0)).toEqual([]);
    waves.step(at(900, 81));
    waves.step(at(200, 91));
    expect(waves.at(0).length).toBeGreaterThanOrEqual(3);
  });

  it("leaves those there who found no seat until it comes", () => {
    const waves = start([stop(0)]);
    waves.step(at(20, 0));
    const [first, ...rest] = waves.at(0);
    waves.take(first?.id ?? -1, 5);
    waves.step(at(20, 6, unseen));
    expect(waves.at(0)).toEqual(rest);
    waves.step(at(400, 7));
    waves.step(at(20, 8));
    expect(waves.at(0)).toEqual(rest);
  });

  it("also comes to a stop without people, so none stays empty for ever", () => {
    let seed = 1;
    while (groupOf(seed, 0, 0, 6).length > 0 || groupOf(seed, 0, 1, 6).length === 0) seed += 1;
    const waves = start([stop(0)], seed);
    waves.step(at(20, 0, unseen));
    waves.step(at(20, WAIT.again - 0.1, unseen));
    expect(waves.at(0)).toEqual([]);
    waves.step(at(20, WAIT.again, unseen));
    expect(waves.at(0).length).toBeGreaterThanOrEqual(3);
  });

  it("knows nobody else and no stop without places", () => {
    const waves = start([stop(0, 0)]);
    waves.step(at(0));
    expect(waves.at(0)).toEqual([]);
    expect(waves.at(9)).toEqual([]);
    expect(waves.take(100, 0)).toBeUndefined();
  });

  it("begins with the first group again after a reset", () => {
    const waves = start([stop(0)]);
    waves.step(at(20, 0));
    const looks = waves.at(0).map(({ look }) => look);
    pickUp(waves, 1);
    waves.reset();
    expect(waves.at(0)).toEqual([]);
    waves.step(at(20, 2));
    expect(waves.at(0).map(({ look }) => look)).toEqual(looks);
  });
});
