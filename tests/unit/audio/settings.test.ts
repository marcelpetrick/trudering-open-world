// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  MASTER_VOLUME,
  MUTE_STORAGE_KEY,
  initialMuted,
  isMuteToggle,
  readStoredMute,
  storeMute,
  volumeFromSearch,
} from "../../../src/audio/settings";

const key = { code: "KeyU", repeat: false, ctrlKey: false, metaKey: false, altKey: false };

describe("initialMuted", () => {
  it("plays by default in a normal browser", () => {
    expect(initialMuted("", false)).toBe(false);
  });
  it("is muted under automation (navigator.webdriver), so test runs stay silent", () => {
    expect(initialMuted("", true)).toBe(true);
  });
  it("follows ?mute=1 or ?mute=true", () => {
    expect(initialMuted("?mute=1", false)).toBe(true);
    expect(initialMuted("?at=x&mute=true", false)).toBe(true);
  });
  it("lets ?mute=0 or ?mute=false play even under automation", () => {
    expect(initialMuted("?mute=0", true)).toBe(false);
    expect(initialMuted("?mute=false", true)).toBe(false);
  });
  it("ignores other values", () => {
    expect(initialMuted("?mute=maybe", true)).toBe(true);
    expect(initialMuted("?mute=maybe", false)).toBe(false);
  });
  it("follows the stored choice of the viewer before the automation default", () => {
    expect(initialMuted("", false, true)).toBe(true);
    expect(initialMuted("", true, false)).toBe(false);
    expect(initialMuted("", true, undefined)).toBe(true);
  });
  it("lets the URL win over the stored choice", () => {
    expect(initialMuted("?mute=0", false, true)).toBe(false);
    expect(initialMuted("?mute=1", false, false)).toBe(true);
  });
});

/** A storage that keeps items in a map, or throws on every call (blocked storage). */
function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (name: string) => items.get(name) ?? null,
    setItem: (name: string, value: string) => void items.set(name, value),
  };
}
const blocked = () => {
  throw new Error("SecurityError: storage is blocked");
};

describe("stored mute", () => {
  it("uses one key for the game", () => {
    expect(MUTE_STORAGE_KEY).toBe("trudering-open-world.muted");
  });
  it("writes 1 for muted and 0 for sound on, and reads it back", () => {
    const storage = memoryStorage();
    expect(storeMute(() => storage, true)).toBe(true);
    expect(storage.items.get(MUTE_STORAGE_KEY)).toBe("1");
    expect(readStoredMute(() => storage)).toBe(true);
    expect(storeMute(() => storage, false)).toBe(true);
    expect(storage.items.get(MUTE_STORAGE_KEY)).toBe("0");
    expect(readStoredMute(() => storage)).toBe(false);
  });
  it("reads no choice when nothing or something else is stored", () => {
    const storage = memoryStorage();
    expect(readStoredMute(() => storage)).toBeUndefined();
    storage.items.set(MUTE_STORAGE_KEY, "yes");
    expect(readStoredMute(() => storage)).toBeUndefined();
  });
  it("survives a storage that throws on access or on use", () => {
    expect(readStoredMute(blocked)).toBeUndefined();
    expect(storeMute(blocked, true)).toBe(false);
    const full = { getItem: blocked, setItem: blocked };
    expect(readStoredMute(() => full)).toBeUndefined();
    expect(storeMute(() => full, false)).toBe(false);
  });
});

describe("volumeFromSearch", () => {
  it("is 0.7 without a parameter", () => {
    expect(MASTER_VOLUME).toBe(0.7);
    expect(volumeFromSearch("")).toBe(0.7);
  });
  it("reads ?volume= and clamps it to 0..1", () => {
    expect(volumeFromSearch("?volume=0.25")).toBe(0.25);
    expect(volumeFromSearch("?volume=3")).toBe(1);
    expect(volumeFromSearch("?volume=-1")).toBe(0);
  });
  it("ignores an empty or non-numeric value", () => {
    expect(volumeFromSearch("?volume=")).toBe(0.7);
    expect(volumeFromSearch("?volume=loud")).toBe(0.7);
  });
});

describe("isMuteToggle", () => {
  it("is a plain U press", () => {
    expect(isMuteToggle(key)).toBe(true);
  });
  it("ignores other keys, repeats and shortcuts", () => {
    expect(isMuteToggle({ ...key, code: "KeyN" })).toBe(false);
    expect(isMuteToggle({ ...key, repeat: true })).toBe(false);
    expect(isMuteToggle({ ...key, ctrlKey: true })).toBe(false);
    expect(isMuteToggle({ ...key, metaKey: true })).toBe(false);
    expect(isMuteToggle({ ...key, altKey: true })).toBe(false);
  });
});
