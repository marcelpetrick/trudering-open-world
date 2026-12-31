// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: the bicycles that nobody rides, on a flat map: which ones are solid, and how often somebody
// looks for them. borrowBike.test.ts has them in the game.
import { Matrix4, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import type { Player } from "../../../src/players/player";
import { CHECK } from "../../../src/police/checks/checks";
import { CHECKS } from "../../../src/police/checks/sites";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { boxAt, createStandingBikes, SOLID, type Bike } from "../../../src/game/standingBikes";
import { flatGame, heightAt } from "./flatGame";
import { fakePlayer } from "./players";

const looks = vi.hoisted(() => vi.fn());
vi.mock(import("../../../src/street/cells"), async (original) => {
  const { createCells } = await original();
  return {
    createCells<T>(size: number) {
      const cells = createCells<T>(size);
      return {
        ...cells,
        near(spot, reach) {
          looks(spot, reach);
          return cells.near(spot, reach);
        },
      };
    },
  };
});

const bikeAt = (x: number, z = 0): Bike => {
  const home = { x, z, heading: 0, lean: 0, at: "shop" } as const;
  return {
    ...{ home, at: home, box: boxAt(home), name: `bicycle:${x}`, hex: 0 },
    ...{ matrix: new Matrix4().makeTranslation(x, 0, z), center: new Vector3(x, 0, z), radius: 1 },
    ...{ down: false, since: 0, clear: undefined },
  };
};

function setup(xs: readonly number[]) {
  const breakables = createBreakables({
    ...{ grid: createCarCollisionGrid([]), street: emptyStreetLife(), trees: [] },
    groundAt: heightAt,
  });
  const { play } = flatGame();
  const player: Player = fakePlayer(0, {
    play,
    place: () => ({ ...(play.mode.ground === "car" ? play.car : play.walker), state: "foot" }),
  });
  const bikes = xs.map((x) => bikeAt(x));
  const changed = vi.fn();
  const standBike = vi.spyOn(breakables, "standBike");
  const standing = createStandingBikes({
    ...{ bikes, players: [player], breakables, groundAt: heightAt, now: () => 7, changed },
  });
  const put = (walker: number, car: number) => {
    play.walker = { ...play.walker, x: walker, z: 0 };
    play.session = { ...play.session, car: { ...play.car, x: car, z: 0 } };
    looks.mockClear();
    standing.surround();
    return looks.mock.calls.map(([spot]) => (spot as { x: number }).x);
  };
  /** Something hits the bicycle that came into the grid last. */
  const hitLast = () => standBike.mock.lastCall?.[2](new Matrix4());
  const solid = () => breakables.standingCars().map(({ x }) => x);
  return { play, bikes, changed, standing, put, solid, hitLast };
}

describe("REQ-101 which bicycles are solid", () => {
  it("those round the player and round their own vehicle (REQ-058)", () => {
    const { put, solid } = setup([-1000, 0, 284, 286, 1000]);
    put(0, 5000);
    expect(solid()).toEqual([0, 284]);
    put(0, 1000);
    expect(solid()).toEqual([0, 284, 1000]);
    put(-1000, 1000);
    expect(solid()).toEqual([1000, -1000]);
  });

  it("looks for them only when the player or the vehicle has moved 20 m", () => {
    const { put } = setup([0]);
    expect(put(0, 1000)).toEqual([0, 1000]);
    expect(put(0, 1000)).toEqual([]);
    expect(put(19.9, 980.1)).toEqual([]);
    expect(put(20, 1000)).toEqual([20, 1000]);
    expect(put(20, 1020)).toEqual([20, 1020]);
  });

  it("looks once for a player in or beside their own vehicle", () => {
    const { put, play } = setup([0]);
    expect(put(3, 0)).toEqual([3]);
    play.mode = { ground: "car", flying: false };
    expect(put(500, 500)).toEqual([500]);
  });

  it("each one is in the grid once where two places overlap, and goes as a whole", () => {
    const { put, solid, standing, bikes } = setup([0, 50, 100]);
    put(0, 100);
    expect(solid()).toEqual([0, 50, 100]);
    // One place goes away: the other one still holds all three.
    put(0, 5000);
    expect(solid()).toEqual([0, 50, 100]);
    standing.lend(bikes[1] as Bike);
    expect(solid()).toEqual([0, 100]);
    put(5000, 5000);
    expect(solid()).toEqual([]);
  });

  it("one that somebody left stays solid until it goes home, and so does one that comes back", () => {
    const { put, solid, standing, bikes, changed } = setup([0, 50]);
    const [first, second] = bikes as [Bike, Bike];
    put(0, 0);
    standing.lend(first);
    expect(first.gone).toBe(true);
    standing.leave(first, { x: 400, z: 0, heading: 1 });
    expect([standing.moved, first.gone, first.since]).toEqual([[first], false, 7]);
    standing.lend(second);
    standing.leave(second, undefined);
    expect(standing.moved).toEqual([first]);
    put(5000, 5000);
    expect(solid()).toEqual([400]);
    standing.goHome(first);
    expect([standing.moved, solid(), first.at]).toEqual([[], [0], first.home]);
    expect(changed).toHaveBeenLastCalledWith(first);
    standing.clear();
    expect(solid()).toEqual([]);
  });

  it("one that somebody left and that falls then counts once, as the last one that moved", () => {
    const { put, standing, bikes, hitLast } = setup([0, 50]);
    const [first, second] = bikes as [Bike, Bike];
    put(0, 0);
    standing.lend(second);
    standing.lend(first);
    standing.leave(second, { x: 60, z: 0, heading: 1 });
    standing.leave(first, { x: 70, z: 0, heading: 1 });
    expect(standing.moved).toEqual([second, first]);
    expect(first.down).toBe(false);
    hitLast();
    expect([standing.moved, first.down]).toEqual([[second, first], true]);
    // The next picture of the same fall changes nothing in the list.
    hitLast();
    expect(standing.moved).toEqual([second, first]);
  });

  it("reach as far as the patrol car of a speed check, which looks for room there", () => {
    const { ahead, right } = CHECKS.car;
    // A player can have moved nearly `again` since the last look.
    expect(SOLID.reach - SOLID.again).toBeGreaterThanOrEqual(
      CHECK.opens + Math.hypot(ahead, right),
    );
  });
});
