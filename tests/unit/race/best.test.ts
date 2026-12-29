// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: the best times stay after a reload, one for each track and vehicle.
import { describe, expect, it } from "vitest";
import { createBestTimes, RACE_TIMES_KEY } from "../../../src/race/best";

function memory(start?: string) {
  const kept = new Map(start === undefined ? [] : [[RACE_TIMES_KEY, start]]);
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

describe("the best times", () => {
  it("keep the better time and tell the one before", () => {
    const storage = memory();
    const best = createBestTimes(() => storage);
    expect(best.get("short", "bus")).toBeUndefined();
    expect(best.add("short", "bus", 80.5)).toBeUndefined();
    expect(best.add("short", "bus", 80.5)).toBe(80.5);
    expect(best.add("short", "bus", 90)).toBe(80.5);
    expect(best.get("short", "bus")).toBe(80.5);
    expect(best.add("short", "bus", 70.1)).toBe(80.5);
    expect(best.add("long", "bus", 200)).toBeUndefined();
    expect(best.add("short", "tank", 100)).toBeUndefined();
    expect(storage.getItem(RACE_TIMES_KEY)).toBe(
      '{"short.bus":70.1,"long.bus":200,"short.tank":100}',
    );
    // A reload.
    expect(createBestTimes(() => storage).get("short", "bus")).toBe(70.1);
  });

  it("take the times that another window stored meanwhile", () => {
    const storage = memory();
    const [one, two] = [createBestTimes(() => storage), createBestTimes(() => storage)];
    one.add("short", "bus", 60);
    expect(two.add("short", "bus", 70)).toBe(60);
    expect(two.get("short", "bus")).toBe(60);
  });

  it.each([
    ["broken JSON", "{"],
    ["no object", "null"],
    ["times that are none", '{"short.bus":"9","short.tank":-1,"short.buggy":0,"long.bus":1e999}'],
  ])("start empty with %s", (_name, stored) => {
    const best = createBestTimes(() => memory(stored));
    for (const vehicle of ["bus", "tank", "buggy"])
      expect(best.get("short", vehicle)).toBeUndefined();
    expect(best.get("long", "bus")).toBeUndefined();
  });

  it("hold until the page closes when the storage is blocked", () => {
    const best = createBestTimes(() => {
      throw new Error("blocked");
    });
    expect(best.add("short", "bus", 80)).toBeUndefined();
    expect(best.add("short", "bus", 70)).toBe(80);
    expect(best.get("short", "bus")).toBe(70);
  });
});
