// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045: the one list of the features, which main.ts goes through once.
import { expect, it, vi } from "vitest";
import { FEATURES, installFeatures, type Game } from "../../../src/game/features";

it("gives the same game to each feature, once and in the order of the list", () => {
  const game = {} as Game;
  const order: string[] = [];
  const first = vi.fn(() => void order.push("first"));
  const second = vi.fn(() => void order.push("second"));
  installFeatures(game, [first, second]);
  expect(order).toEqual(["first", "second"]);
  expect(first.mock.calls).toEqual([[game]]);
  expect(second.mock.calls).toEqual([[game]]);
});

it("takes the list of the game when it gets no other", () => {
  // No feature is there yet. The first one that comes changes this line.
  expect(FEATURES).toEqual([]);
  expect(() => installFeatures({} as Game)).not.toThrow();
});
