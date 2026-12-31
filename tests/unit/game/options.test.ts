// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-052, A-49: the choices of the options menu, their defaults and their storage.
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DISPLAY,
  DEFAULT_OPTIONS,
  DISPLAY_STORAGE_KEYS,
  OPTION_STORAGE_KEYS,
  createDisplayOptions,
  createOptions,
  readOptions,
  type GameOptions,
} from "../../../src/game/options";

/** A storage in memory with the two calls that the options use. */
function memory(start: Record<string, string> = {}) {
  const values = new Map(Object.entries(start));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const blocked = (): never => {
  throw new Error("SecurityError: storage is blocked");
};

describe("the stored options (REQ-052)", () => {
  it("has car damage, police chases, the arrest scene, the turning map, the speedometer and the smooth picture on by default", () => {
    const all = {
      carDamage: true,
      policeChases: true,
      arrestScene: true,
      mapTurns: true,
      speedometer: true,
      smoothPicture: true,
    };
    expect(DEFAULT_OPTIONS).toEqual(all);
    expect(Object.keys(DEFAULT_OPTIONS)).toEqual(Object.keys(all));
    expect(readOptions(() => memory())).toEqual(all);
  });

  it("uses one key of the game per option", () => {
    expect(OPTION_STORAGE_KEYS).toEqual({
      carDamage: "trudering-open-world.car-damage",
      policeChases: "trudering-open-world.police-chases",
      arrestScene: "trudering-open-world.arrest-scene",
      mapTurns: "trudering-open-world.map-turns",
      speedometer: "trudering-open-world.speedometer",
      smoothPicture: "trudering-open-world.smooth-picture",
    });
  });

  const cases: [string, Record<string, string>, GameOptions][] = [
    [
      "all off",
      {
        ...{ carDamage: "0", policeChases: "0", arrestScene: "0", mapTurns: "0", speedometer: "0" },
        smoothPicture: "0",
      },
      {
        carDamage: false,
        policeChases: false,
        arrestScene: false,
        mapTurns: false,
        speedometer: false,
        smoothPicture: false,
      },
    ],
    [
      "all on",
      {
        ...{ carDamage: "1", policeChases: "1", arrestScene: "1", mapTurns: "1", speedometer: "1" },
        smoothPicture: "1",
      },
      { ...DEFAULT_OPTIONS },
    ],
    [
      "arrest scene off only (REQ-061)",
      { arrestScene: "0" },
      { ...DEFAULT_OPTIONS, arrestScene: false },
    ],
    ["damage off only", { carDamage: "0" }, { ...DEFAULT_OPTIONS, carDamage: false }],
    ["police off only", { policeChases: "0" }, { ...DEFAULT_OPTIONS, policeChases: false }],
    ["turning map off only", { mapTurns: "0" }, { ...DEFAULT_OPTIONS, mapTurns: false }],
    ["speedometer off only", { speedometer: "0" }, { ...DEFAULT_OPTIONS, speedometer: false }],
    [
      "smooth picture off only (REQ-073)",
      { smoothPicture: "0" },
      { ...DEFAULT_OPTIONS, smoothPicture: false },
    ],
    ["broken values", { carDamage: "false", policeChases: "🚓" }, { ...DEFAULT_OPTIONS }],
  ];
  it.each(cases)("reads %s", (_name, stored, expected) => {
    const storage = memory(
      Object.fromEntries(
        Object.entries(stored).map(([name, value]) => [
          OPTION_STORAGE_KEYS[name as keyof GameOptions],
          value,
        ]),
      ),
    );
    expect(readOptions(() => storage)).toEqual(expected);
  });

  it("falls back to the defaults when the browser blocks the storage or a read", () => {
    expect(readOptions(blocked)).toEqual(DEFAULT_OPTIONS);
    expect(readOptions(() => ({ getItem: blocked }))).toEqual(DEFAULT_OPTIONS);
  });
});

describe("createOptions (REQ-052)", () => {
  it("applies a change at once, stores it and keeps the other option", () => {
    const storage = memory();
    const options = createOptions(() => storage);
    expect(options.current).toEqual({ ...DEFAULT_OPTIONS });

    options.set("carDamage", false);
    expect(options.current).toEqual({ ...DEFAULT_OPTIONS, carDamage: false });
    expect([...storage.values]).toEqual([["trudering-open-world.car-damage", "0"]]);

    options.set("policeChases", false);
    options.set("carDamage", true);
    expect(options.current).toEqual({ ...DEFAULT_OPTIONS, policeChases: false });
    expect([...storage.values]).toEqual([
      ["trudering-open-world.car-damage", "1"],
      ["trudering-open-world.police-chases", "0"],
    ]);
  });

  it("starts with the stored choices, as after a reload", () => {
    const storage = memory();
    createOptions(() => storage).set("policeChases", false);
    expect(createOptions(() => storage).current).toEqual({
      ...DEFAULT_OPTIONS,
      policeChases: false,
    });
  });

  it("still applies a change when the storage is blocked or full", () => {
    const setItem = vi.fn(blocked);
    for (const storage of [blocked, () => ({ getItem: () => null, setItem })]) {
      const options = createOptions(storage);
      expect(options.current).toEqual(DEFAULT_OPTIONS);
      options.set("carDamage", false);
      expect(options.current).toEqual({ ...DEFAULT_OPTIONS, carDamage: false });
    }
    expect(setItem).toHaveBeenCalledExactlyOnceWith("trudering-open-world.car-damage", "0");
  });
});

describe("the choices of the display (REQ-072)", () => {
  it("has Automatic text and the small frame rate box (REQ-029) by default, each under a key of the game", () => {
    expect(DEFAULT_DISPLAY).toEqual({ textSize: "auto", fpsBox: "small", time: "day" });
    expect(DISPLAY_STORAGE_KEYS).toEqual({
      textSize: "trudering-open-world.text-size",
      fpsBox: "trudering-open-world.fps-box",
      time: "trudering-open-world.time-of-day",
    });
    expect(createDisplayOptions(() => memory()).current).toEqual(DEFAULT_DISPLAY);
  });

  it.each(["off", "small", "large"])(
    "REQ-029 keeps the frame rate box %s for a player who chose it, and stores nothing by itself",
    (chosen) => {
      const [old, fresh] = [memory({ "trudering-open-world.fps-box": chosen }), memory()];
      expect(createDisplayOptions(() => old).current.fpsBox).toBe(chosen);
      expect(createDisplayOptions(() => fresh).current.fpsBox).toBe("small");
      expect([...old.values]).toEqual([["trudering-open-world.fps-box", chosen]]);
      expect([...fresh.values]).toEqual([]);
    },
  );

  it("applies a choice at once and keeps it after a reload", () => {
    const storage = memory();
    const options = createDisplayOptions(() => storage);
    options.set("textSize", 150);
    expect(options.current).toEqual({ textSize: 150, fpsBox: "small", time: "day" });
    options.set("fpsBox", "large");
    expect(options.current).toEqual({ textSize: 150, fpsBox: "large", time: "day" });
    expect([...storage.values]).toEqual([
      ["trudering-open-world.text-size", "150"],
      ["trudering-open-world.fps-box", "large"],
    ]);
    expect(createDisplayOptions(() => storage).current).toEqual({
      textSize: 150,
      fpsBox: "large",
      time: "day",
    });
    options.set("textSize", "auto");
    expect(createDisplayOptions(() => storage).current.textSize).toBe("auto");
  });

  it("REQ-075 keeps the night for the next visit", () => {
    const storage = memory();
    const options = createDisplayOptions(() => storage);
    options.set("time", "night");
    expect(options.current.time).toBe("night");
    expect([...storage.values]).toEqual([["trudering-open-world.time-of-day", "night"]]);
    expect(createDisplayOptions(() => storage).current.time).toBe("night");
    options.set("time", "day");
    expect(createDisplayOptions(() => storage).current.time).toBe("day");
  });

  it("takes the default for an unknown value and a blocked storage", () => {
    const storage = memory({
      "trudering-open-world.text-size": "110",
      "trudering-open-world.fps-box": "🚓",
      "trudering-open-world.time-of-day": "dusk",
    });
    expect(createDisplayOptions(() => storage).current).toEqual(DEFAULT_DISPLAY);
    const options = createDisplayOptions(blocked);
    options.set("fpsBox", "large");
    expect(options.current).toEqual({ textSize: "auto", fpsBox: "large", time: "day" });
  });
});
