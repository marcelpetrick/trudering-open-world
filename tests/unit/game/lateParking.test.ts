// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-071, REQ-073: the search for a free place and the drive of a called car load beside the start.
import { describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { createLateParking, type LateParkingOptions } from "../../../src/game/lateParking";
import * as places from "../../../src/game/places";
import { straight } from "../npc/fixtures";
import { flatParking } from "./flatParking";
import { heightAt } from "./flatGame";

const grid = createCarCollisionGrid([]);
const world = {
  ...{ heightAt, area: { circles: [[0, 0, 900]] as const } },
  collider: { insideFootprint: () => false },
};
const STREETS = [
  {
    name: "Am Mitterfeld",
    points: [
      [100, 0],
      [200, 0],
    ] as const,
  },
];

function setup(options: Partial<LateParkingOptions> = {}) {
  const [show, missing] = [vi.fn(), vi.fn()];
  const parking = createLateParking(
    { world },
    {
      ...{ graph: straight(), grid: () => grid, streets: STREETS, notes: { show }, missing },
      ...{ now: () => 0, ...options },
    },
  );
  return { parking, show, missing };
}

describe("the search that loads beside the start", () => {
  it("loads at once, without being asked, and only once", async () => {
    const code = vi.fn(() => Promise.resolve(places));
    const { parking, missing } = setup({ code });
    expect(parking.now).toBeUndefined();
    expect(code).toHaveBeenCalledOnce();
    expect(await parking.load()).toBe(true);
    expect(await parking.load()).toBe(true);
    expect(code).toHaveBeenCalledOnce();
    expect(missing).not.toHaveBeenCalled();
  });

  it("is the search of the game: the same place, the street in the note, and the drive", async () => {
    const { parking, show } = setup();
    expect(await parking.load()).toBe(true);
    const { now } = parking;
    const wish = { from: { x: 3, z: -200 }, size: { long: 2, wide: 0.9 }, bodies: () => [] };
    const place = now?.find(wish, () => true);
    expect(place).toBeDefined();
    expect(place).toEqual(flatParking({ graph: straight(), heightAt }).find(wish, () => true));
    expect(now?.tell({ x: 0, z: 0 }, { x: 150, z: 5 })).toBe(true);
    const text = show.mock.calls[0]?.[1] as () => string;
    expect(text()).toContain("Am Mitterfeld");
    expect(now?.createCarCaller).toBe(places.createCarCaller);
  });

  it("works without the lanes of the streets", async () => {
    const { parking } = setup({ graph: undefined });
    expect(await parking.load()).toBe(true);
    expect(parking.now?.world.lanes).toEqual([]);
  });

  it("says once that it did not load, and the next wish loads it again (REQ-080)", async () => {
    const code = vi.fn(() => Promise.resolve(places));
    code.mockRejectedValueOnce(new Error("offline"));
    const { parking, missing } = setup({ code });
    expect(await parking.load()).toBe(false);
    expect(parking.now).toBeUndefined();
    expect(missing).toHaveBeenCalledExactlyOnceWith(
      "The search for a free place does not load: offline",
    );
    expect(await parking.load()).toBe(true);
    expect(parking.now).toBeDefined();
    expect(code).toHaveBeenCalledTimes(2);
  });
});
