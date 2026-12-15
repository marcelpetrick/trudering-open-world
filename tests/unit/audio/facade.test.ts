// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createGameAudio, type StartedAudio } from "../../../src/audio/facade";

function fakeApi() {
  const calls: unknown[][] = [];
  const api: StartedAudio = {
    wake: () => void calls.push(["wake"]),
    update: (...args) => void calls.push(["update", ...args]),
    footstep: (...args) => void calls.push(["footstep", ...args]),
    setMode: (...args) => void calls.push(["setMode", ...args]),
    mute: (...args) => void calls.push(["mute", ...args]),
    suspend: () => void calls.push(["suspend"]),
  };
  let starts = 0;
  const start = () => {
    starts++;
    return api;
  };
  return { calls, start, starts: () => starts };
}

const car = { rpm: 900, throttle: 0, brake: 0, gear: 1, speed: 0, slip: 0 };

describe("createGameAudio", () => {
  it("does nothing before the first user gesture", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.setMode("car");
    audio.update(car, 0.016);
    audio.footstep("grass", 0.5);
    expect(fake.starts()).toBe(0);
    expect(audio.started).toBe(false);
  });
  it("starts once on the first gesture and replays the mode and mute state", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.setMode("car");
    audio.unlock();
    audio.unlock();
    expect(fake.starts()).toBe(1);
    expect(audio.started).toBe(true);
    expect(fake.calls).toEqual([["mute", false], ["setMode", "car"], ["wake"]]);
  });
  it("forwards every call once started", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    fake.calls.length = 0;
    audio.update(car, 0.016);
    audio.footstep("asphalt", 1);
    audio.setMode("walk");
    audio.mute(true);
    expect(fake.calls).toEqual([
      ["update", car, 0.016],
      ["footstep", "asphalt", 1],
      ["setMode", "walk"],
      ["mute", true],
      ["suspend"],
    ]);
    expect(audio.muted).toBe(true);
  });
  it("never starts while muted, so automated runs open no audio device", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, true);
    audio.unlock();
    expect(fake.starts()).toBe(0);
    expect(audio.muted).toBe(true);
  });
  it("starts after M unmutes and the next gesture arrives", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, true);
    expect(audio.toggleMute()).toBe(false);
    audio.unlock();
    expect(fake.starts()).toBe(1);
    expect(audio.toggleMute()).toBe(true);
    expect(fake.calls.slice(-2)).toEqual([["mute", true], ["suspend"]]);
  });
  it("wakes the started audio on every later gesture (touch, suspended contexts)", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.unlock();
    audio.unlock();
    expect(fake.starts()).toBe(1);
    expect(fake.calls.filter(([name]) => name === "wake")).toHaveLength(2);
  });
  it("does not wake while muted", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.mute(true);
    audio.unlock();
    expect(fake.calls.filter(([name]) => name === "wake")).toHaveLength(0);
  });
  it("starts in walk mode", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    expect(fake.calls).toEqual([
      ["mute", false],
      ["setMode", "walk"],
    ]);
  });
  it("suspends the audio while muted and wakes it on unmute (no CPU use when silent)", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    fake.calls.length = 0;
    audio.mute(true);
    audio.mute(false);
    expect(fake.calls).toEqual([["mute", true], ["suspend"], ["mute", false], ["wake"]]);
  });
  it("silences and suspends the audio while the page is hidden, and brings it back", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    fake.calls.length = 0;
    audio.setHidden(true);
    audio.setHidden(false);
    expect(fake.calls).toEqual([["mute", true], ["suspend"], ["mute", false], ["wake"]]);
    expect(audio.muted).toBe(false);
  });
  it("stays silent when the page shows again but the player muted it", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.setHidden(true);
    audio.mute(true);
    fake.calls.length = 0;
    audio.setHidden(false);
    expect(fake.calls).toEqual([["mute", true], ["suspend"]]);
  });
  it("stays silent when unmuted while the page is hidden", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.setHidden(true);
    fake.calls.length = 0;
    audio.mute(true);
    audio.mute(false);
    expect(fake.calls.at(-2)).toEqual(["mute", true]);
    expect(fake.calls.at(-1)).toEqual(["suspend"]);
  });
  it("does not start and does not wake while the page is hidden", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.setHidden(true);
    audio.unlock();
    expect(fake.starts()).toBe(0);
    audio.setHidden(false);
    audio.unlock();
    expect(fake.starts()).toBe(1);
    audio.setHidden(true);
    fake.calls.length = 0;
    audio.unlock();
    expect(fake.calls).toEqual([]);
  });
  it("survives a start that throws (no audio support) and does not try again", () => {
    let starts = 0;
    const audio = createGameAudio(() => {
      starts++;
      throw new Error("no AudioContext");
    }, false);
    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.unlock()).not.toThrow();
    expect(starts).toBe(1);
    expect(audio.started).toBe(false);
    expect(() => {
      audio.update(car, 0.016);
      audio.footstep("grass", 1);
      audio.setMode("car");
      audio.mute(true);
      audio.setHidden(true);
    }).not.toThrow();
  });
});
