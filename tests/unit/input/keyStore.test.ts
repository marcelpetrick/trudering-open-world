// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: the saved keys, in every case of docs/split-screen-design.md, 5.3.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KEYS_STORAGE_KEY,
  keyNames,
  onKeys,
  openKeys,
  ownKeys,
  readKeys,
  saveKeys,
  type KeyPage,
} from "../../../src/input/keyStore";
import { STANDARD_KEYS } from "../../../src/input/keyTable";
import { keyPage } from "./keyPage";

const saved = (sets: unknown, version: unknown = 1) => JSON.stringify({ version, sets });

describe("the saved text (REQ-106)", () => {
  it("has the keys that the player chose", () => {
    const sets = { alone: { honk: ["KeyK"], call: [] }, red: { boost: ["Digit1"] } };
    expect(readKeys(saved(sets))).toEqual({ own: sets, newer: false });
  });

  it.each([
    ["nothing", null],
    ["no JSON", "{"],
    ["a number", "7"],
    ["null", "null"],
    ["no version", "{}"],
    ["a wrong version", saved({ red: { boost: ["KeyK"] } }, "1")],
    ["a version that nobody can lift", saved({ red: { boost: ["KeyK"] } }, 0)],
    ["no sets", saved(undefined)],
    ["wrong sets", saved("🚗")],
    ["a wrong set", saved({ red: 5, green: { boost: ["KeyK"] } })],
  ])("gives the standard keys for %s", (_name, text) => {
    expect(readKeys(text)).toEqual({ own: {}, newer: false });
  });

  it("drops a wrong entry and keeps the rest", () => {
    const alone = {
      ...{ honk: ["KeyK", "KeyK"], enter: "KeyF", jump: ["F5"], fire: ["KeyH"], use: [7] },
      ...{ swim: ["KeyK"], drop: ["KeyT", "Key?"], repair: ["Digit2"] },
    };
    const red = { boost: ["KeyU"], use: ["KeyH"] };
    expect(readKeys(saved({ alone, red })).own).toEqual({
      alone: { honk: ["KeyK"], repair: ["Digit2"] },
      // H is a key of the menus only while one player plays alone.
      red: { use: ["KeyH"] },
    });
  });

  it("is lifted from an older version, step by step, and left alone in a newer one", () => {
    const lifts = {
      1: ({ sets }: Readonly<Record<string, unknown>>) => ({ old: sets }),
      2: ({ old }: Readonly<Record<string, unknown>>) => ({ sets: { blue: old } }),
    };
    expect(readKeys(saved({ use: ["KeyK"] }), 3, lifts)).toEqual({
      ...{ own: { blue: { use: ["KeyK"] } }, newer: false },
    });
    expect(readKeys(saved({ red: { use: ["KeyK"] } }, 2))).toEqual({ own: {}, newer: true });
  });
});

describe("the keys of now (REQ-106)", () => {
  beforeEach(() => openKeys(keyPage()));
  afterEach(() => openKeys(keyPage()));

  it("are the standard keys until the player chooses, and tell everybody who listens", async () => {
    const heard = vi.fn();
    const deafen = onKeys(heard);
    expect(ownKeys().own).toEqual({});
    const page = keyPage({ text: saved({ alone: { honk: ["KeyK"] } }) });
    await openKeys(page);
    expect(ownKeys().keysOf("alone", "honk")).toEqual(["KeyK"]);
    expect(heard).toHaveBeenCalledTimes(1);

    expect(saveKeys({ alone: { honk: ["Digit4"] } })).toBe(true);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(ownKeys().rowAt("Digit4", "bus")).toBe("honk");
    expect(page.values.get(KEYS_STORAGE_KEY)).toBe(
      '{"version":1,"sets":{"alone":{"honk":["Digit4"]}}}',
    );
    // The next visit has them again.
    await openKeys(keyPage({ text: page.values.get(KEYS_STORAGE_KEY) as string }));
    expect(ownKeys().keysOf("alone", "honk")).toEqual(["Digit4"]);
    deafen();
    saveKeys({});
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("work with a blocked and with a full storage, and say that they are not kept", async () => {
    await openKeys(keyPage({ blocked: true }));
    expect(ownKeys().own).toEqual({});
    expect(saveKeys({ red: { use: ["KeyK"] } })).toBe(false);
    expect(ownKeys().keysOf("red", "use")).toEqual(["KeyK"]);
    await openKeys(keyPage({ full: true }));
    expect(saveKeys({ red: { use: ["KeyK"] } })).toBe(false);
  });

  it("never write over the text of a newer game", async () => {
    const text = saved({ red: { fly: "?" } }, 9);
    const page = keyPage({ text });
    await openKeys(page);
    expect(ownKeys().keysOf("red", "use")).toEqual(STANDARD_KEYS.keysOf("red", "use"));
    expect(saveKeys({ red: { use: ["KeyK"] } })).toBe(false);
    expect(page.values.get(KEYS_STORAGE_KEY)).toBe(text);
  });

  it("have the names of the keyboard once the browser tells them", async () => {
    const heard = vi.fn();
    const deafen = onKeys(heard);
    const page = keyPage({ layout: new Map([["Minus", "ß"]]), language: "en" });
    const opened = openKeys(page);
    expect([keyNames().get("Minus"), heard.mock.calls.length]).toEqual(["-", 1]);
    await opened;
    expect([keyNames().get("Minus"), heard.mock.calls.length]).toEqual(["ß", 2]);
    // What the browser does not know stands in the table.
    expect(keyNames().get("Slash")).toBe("/");
    deafen();
  });

  it("keep the names of the table when the browser does not tell", async () => {
    await openKeys(keyPage({ layout: new Error("not allowed"), language: "de-AT" }));
    expect(keyNames().get("Slash")).toBe("-");
  });
});

it("says that nothing is kept before the start has opened the keys", async () => {
  vi.resetModules();
  const fresh = await import("../../../src/input/keyStore");
  expect(fresh.saveKeys({})).toBe(false);
  expect(fresh.keyNames().get("Slash")).toBe("/");
});

it("fits the window of the browser", () => {
  const fits = (page: KeyPage) => page;
  expect(fits(keyPage()).navigator.language).toBe("en");
});
