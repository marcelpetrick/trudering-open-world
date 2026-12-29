// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the switch between day and night. The night loads when it is chosen for the first time.
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DAY, light } from "../../../src/look/light";
import { createTimeOfDay, startTime } from "../../../src/night/timeOfDay";

afterEach(() => {
  light.set(DAY);
});

const NIGHT_LIGHT = { ...DAY, sun: 0.2, lamps: 1, haze: 0x101828 };

function setUp() {
  const steps: string[] = [];
  const lamps = { light: vi.fn(), rest: vi.fn(), off: vi.fn() };
  const night = { sky: new Group(), light: NIGHT_LIGHT, lamps };
  const open = vi.fn(() => Promise.resolve(night));
  const missing = vi.fn();
  const keep = vi.fn();
  const time = createTimeOfDay({
    ...{ open, missing, keep },
    compile: () => {
      steps.push(`compile, lamps ${light.now.lamps}`);
      return Promise.resolve();
    },
    cover: (sky, shining) => {
      // The lamps come and go with the sky of the night.
      expect(shining).toBe(sky && lamps);
      steps.push(sky ? "night sky" : "day sky");
    },
  });
  return { time, open, missing, keep, steps, night };
}

describe("REQ-075 the time in the address", () => {
  const night = { start: "night", menu: true };
  const day = { start: "day", menu: true };

  it("wins over the choice of the last visit", () => {
    expect(startTime("?time=night", "day")).toEqual(night);
    expect(startTime("?a=1&time=day", "night")).toEqual(day);
  });

  it("opens the menu row without a value, and starts as the last visit ended", () => {
    expect(startTime("?time", "night")).toEqual(night);
    expect(startTime("?time=noon", "day")).toEqual(day);
  });

  it("is not needed: every player has the choice, and it holds", () => {
    expect(startTime("", "night")).toEqual(night);
    expect(startTime("", "day")).toEqual(day);
  });

  it("can keep the night closed while a part of it is missing", () => {
    expect(startTime("", "night", false)).toEqual({ start: "day", menu: false });
  });
});

describe("REQ-075 the switch", () => {
  it("starts with the day and changes nothing for it", async () => {
    const { time, open, steps } = setUp();
    const { version } = light;
    expect(await time.set("day")).toBe(true);
    expect([light.version, steps, open.mock.calls.length]).toEqual([version, [], 0]);
  });

  it("has the shaders of the night built before it shows, and loads it once", async () => {
    const { time, open, steps } = setUp();
    expect(time.now).toBe("day");
    expect(await time.set("night")).toBe(true);
    expect(time.now).toBe("night");
    expect(light.now).toEqual(NIGHT_LIGHT);
    expect(await time.set("day")).toBe(true);
    expect(light.now).toEqual(DAY);
    expect(await time.set("night")).toBe(true);
    expect(await time.set("night")).toBe(true);
    expect(light.now).toEqual(NIGHT_LIGHT);
    expect(steps).toEqual(["compile, lamps 0", "night sky", "day sky", "night sky"]);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("stays day when the player goes back before the night is here", async () => {
    const { time, steps } = setUp();
    const night = time.set("night");
    expect(await time.set("day")).toBe(true);
    // That is no failure, and the night is not shown behind the player's back.
    expect(await night).toBe(true);
    expect([time.now, light.now, steps]).toEqual(["day", DAY, ["compile, lamps 0"]]);
  });

  it("REQ-080 stays day when the night does not load, says so, and tries again at the next choice", async () => {
    const { time, open, missing, night } = setUp();
    open.mockRejectedValueOnce(new Error("offline"));
    expect(await time.set("night")).toBe(false);
    expect(light.now).toEqual(DAY);
    expect(missing).toHaveBeenCalledExactlyOnceWith(
      "The night did not load; the game starts without: offline",
    );
    open.mockResolvedValueOnce(night);
    expect(await time.set("night")).toBe(true);
    expect(light.now).toEqual(NIGHT_LIGHT);
  });

  it("says nothing about a failure when the player went back to the day meanwhile", async () => {
    const { time, open } = setUp();
    open.mockRejectedValueOnce(new Error("offline"));
    const night = time.set("night");
    await time.set("day");
    expect(await night).toBe(true);
  });

  it("keeps what the player chose in the menu, once it shows", async () => {
    const { time, open, keep } = setUp();
    await time.set("night");
    expect(keep).not.toHaveBeenCalled();
    expect(await time.choose("day")).toBe(true);
    expect(keep.mock.calls).toEqual([["day"]]);
    expect(await time.choose("night")).toBe(true);
    expect(keep.mock.calls).toEqual([["day"], ["night"]]);
    const other = setUp();
    other.open.mockRejectedValueOnce(new Error("offline"));
    expect(await other.time.choose("night")).toBe(false);
    expect(other.keep).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("keeps the last of two quick choices", async () => {
    const { time, keep } = setUp();
    const night = time.choose("night");
    await time.choose("day");
    await night;
    expect(keep.mock.lastCall).toEqual(["day"]);
  });
});
