// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the list of the players: who is nearest to a place, and who hears of whom that joins.
import { describe, expect, it, vi } from "vitest";
import { createPlayerList, nearestPlayer, soloPlayer } from "../../../src/players/player";
import { soloView, WHOLE } from "../../../src/views/view";
import { fakePlayer, fakeView } from "../game/players";

const at = (id: number, x: number, z: number) => fakePlayer(id, { place: () => ({ x, z }) });

describe("REQ-104 the player nearest to a place", () => {
  it("is the nearer one, whoever comes first in the list", () => {
    const [red, blue] = [at(0, 0, 0), at(1, 30, 40)];
    for (const players of [
      [red, blue],
      [blue, red],
    ]) {
      expect(nearestPlayer(players, { x: 14, z: 19 })).toBe(red);
      expect(nearestPlayer(players, { x: 16, z: 21 })).toBe(blue);
    }
  });

  it("is the first of two at the same distance, and the only one of one", () => {
    const [red, blue] = [at(0, -5, 0), at(1, 5, 0)];
    expect(nearestPlayer([red, blue], { x: 0, z: 9 })).toBe(red);
    expect(nearestPlayer([blue, red], { x: 0, z: 9 })).toBe(blue);
    expect(nearestPlayer([blue], { x: -900, z: 0 })).toBe(blue);
  });

  it("goes by where they are now", () => {
    const place = { x: 0, z: 0 };
    const players = [fakePlayer(0, { place: () => place }), at(1, 100, 0)];
    expect(nearestPlayer(players, { x: 20, z: 0 }).id).toBe(0);
    place.x = 200;
    expect(nearestPlayer(players, { x: 20, z: 0 }).id).toBe(1);
  });
});

describe("REQ-104 the list of the players", () => {
  it("is live, and tells each listener of everybody once: those of now at once", () => {
    const list = createPlayerList();
    const { all } = list;
    const [early, late] = [vi.fn(), vi.fn()];
    const [red, blue] = [fakePlayer(0), fakePlayer(1)];
    list.onPlayer(early);
    expect(early).not.toHaveBeenCalled();
    list.join(red);
    expect([all, early.mock.calls]).toEqual([[red], [[red]]]);
    list.onPlayer(late);
    expect(late.mock.calls).toEqual([[red]]);
    list.join(blue);
    expect(all).toEqual([red, blue]);
    expect([early.mock.calls, late.mock.calls]).toEqual([
      [[red], [blue]],
      [[red], [blue]],
    ]);
  });
});

it("REQ-104 a part that knows one player goes by the first one and their view", () => {
  const players = [fakePlayer(0), fakePlayer(1)];
  const views = players.map((player) => fakeView(player));
  expect(soloPlayer({ players })).toBe(players[0]);
  expect(soloView({ views })).toBe(views[0]);
  expect(WHOLE).toEqual({ left: 0, top: 0, width: 1, height: 1 });
});
