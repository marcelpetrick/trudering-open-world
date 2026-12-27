// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-093, REQ-086: the bell of the bicycle, which a key or a button will ring.
import { expect, it, vi } from "vitest";
import { bell, createBell } from "../../../src/car/bell";
import type { Game } from "../../../src/game/features";
import type { Seat } from "../../../src/game/play";

function riding(seat: Seat = "bicycle", held = false) {
  const ring = vi.fn();
  const ownHorn = vi.fn();
  const add = vi.fn();
  const game = {
    ...{ seat: () => seat, held: () => held, audio: { ownHorn } },
    ...{ play: { vehicle: { ring } }, view: { add } },
  } as unknown as Game;
  return { game, ring, ownHorn, add };
}

it("rings, and the cat hears it, once for each press", () => {
  const { game, ring, ownHorn } = riding();
  const one = createBell(game);
  expect(one.allowed()).toBe(true);
  one.press();
  expect(ownHorn.mock.calls).toEqual([["bicycle"]]);
  expect(ring).toHaveBeenCalledOnce();
  one.release();
  expect(ownHorn.mock.calls).toEqual([["bicycle"], [undefined]]);
  expect(ring).toHaveBeenCalledOnce();
});

it.each<[Seat, boolean]>([
  ["walk", false],
  ["bus", false],
  ["bicycle", true],
])("is silent for a player at %s, held by the police: %s", (seat, held) => {
  const { game, ring, ownHorn } = riding(seat, held);
  const one = createBell(game);
  expect(one.allowed()).toBe(false);
  one.press();
  expect(ownHorn).not.toHaveBeenCalled();
  expect(ring).not.toHaveBeenCalled();
});

it("is in the view of the tests until it has a key", () => {
  const { game, add, ring } = riding();
  bell(game);
  const [[{ bell: shown }]] = add.mock.calls as [[{ bell: { press: () => void } }]];
  shown.press();
  expect(ring).toHaveBeenCalledOnce();
});

it("is in no reference picture", () => {
  const { game, add } = riding();
  bell({ ...game, scenes: true });
  expect(add).not.toHaveBeenCalled();
});
