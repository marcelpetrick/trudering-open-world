// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092, CR-21.1: walks on two mapped ways through the shipped woods, with the herd as in the game.
import { describe, expect, it } from "vitest";
import { RUN_SPEED } from "../../../src/game/walker";
import { loadWoods } from "./realWoods";
import { createWalks, type Sighting } from "./walks";

const walk = createWalks(loadWoods());
const seeds = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
const written = (walks: readonly Sighting[]) =>
  walks.map(({ fawns, wolves }) => `${fawns}/${wolves}`).join(" ");

describe("REQ-092 a walk through the wood", () => {
  // Fawns/wolves seen with the seeds 1 to 20: the record of CR-21.1.
  it.each([
    [
      "A",
      "13/0 12/0 13/1 9/0 13/0 17/0 11/1 7/0 9/0 14/0 7/0 18/0 13/0 6/0 9/1 12/0 8/1 13/0 18/0 13/1",
    ],
    [
      "B",
      "6/0 10/0 8/0 6/0 9/0 8/0 12/0 11/0 4/0 8/0 10/0 14/0 5/0 8/0 16/0 12/0 14/0 12/0 9/0 12/0",
    ],
  ] as const)(
    "on way %s meets fawns with each seed, and more than wolves",
    (route, record) => {
      const walks = seeds(20).map((seed) => walk(route, seed));
      expect(written(walks)).toBe(record);
      for (const { fawns, wolves } of walks) {
        expect(fawns).toBeGreaterThanOrEqual(4);
        expect(fawns).toBeGreaterThan(wolves);
      }
      // In the middle, the first fawn comes within two minutes.
      const first = walks.map((one) => one.first ?? Infinity).sort((a, b) => a - b);
      expect(first[10]).toBeLessThan(120);
    },
    120_000,
  );

  it("meets a wolf now and then: in 5 to 25 % of 200 walks", () => {
    // Running takes a third of the time, and shows as many animals.
    const walks = seeds(100).flatMap((seed) => [
      walk("A", seed, RUN_SPEED),
      walk("B", seed, RUN_SPEED),
    ]);
    const share = (test: (one: Sighting) => boolean) => walks.filter(test).length / walks.length;
    const wolves = share((one) => one.wolves > 0);
    expect(wolves).toBeGreaterThanOrEqual(0.05);
    expect(wolves).toBeLessThanOrEqual(0.25);
    expect(share(({ fawns }) => fawns === 0)).toBeLessThanOrEqual(0.01);
    expect(share((one) => one.wolves >= one.fawns)).toBeLessThanOrEqual(0.01);
  }, 120_000);
});
