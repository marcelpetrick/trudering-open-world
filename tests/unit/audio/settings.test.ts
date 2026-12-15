// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  MASTER_VOLUME,
  initialMuted,
  isMuteToggle,
  volumeFromSearch,
} from "../../../src/audio/settings";

const key = { code: "KeyM", repeat: false, ctrlKey: false, metaKey: false, altKey: false };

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
  it("is a plain M press", () => {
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
