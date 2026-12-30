// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createGameAudio, type StartedAudio } from "../../../src/audio/facade";

/** REQ-078: a car that taps its horn, where the player stands, and where the car is. */
const TAP = { id: 1, variant: 2, pattern: "tap", seconds: 0.12, x: 9, z: 0 } as const;
const EAR = { x: 0, z: 0, height: 0, rightX: 1, rightZ: 0, vx: 0, vz: 0 };
const placeOf = () => undefined;

function fakeApi() {
  const calls: unknown[][] = [];
  const api: StartedAudio = {
    impact: (...args) => void calls.push(["impact", ...args]),
    wheelThump: (...args) => void calls.push(["wheelThump", ...args]),
    wake: () => void calls.push(["wake"]),
    update: (...args) => void calls.push(["update", ...args]),
    footstep: (...args) => void calls.push(["footstep", ...args]),
    setMode: (...args) => void calls.push(["setMode", ...args]),
    mute: (...args) => void calls.push(["mute", ...args]),
    honk: (...args) => void calls.push(["honk", ...args]),
    honking: () => true,
    horns: (...args) => void calls.push(["horns", ...args]),
    picnic: (...args) => void calls.push(["picnic", ...args]),
    shout: (...args) => void calls.push(["shout", ...args]),
    scrape: (...args) => void calls.push(["scrape", ...args]),
    boing: (...args) => void calls.push(["boing", ...args]),
    houseDoor: (...args) => void calls.push(["houseDoor", ...args]),
    crash: (...args) => void calls.push(["crash", ...args]),
    siren: (...args) => void calls.push(["siren", ...args]),
    propeller: (...args) => void calls.push(["propeller", ...args]),
    tracks: (...args) => void calls.push(["tracks", ...args]),
    rolling: (...args) => void calls.push(["rolling", ...args]),
    squeal: (...args) => void calls.push(["squeal", ...args]),
    crows: (...args) => void calls.push(["crows", ...args]),
    vehicle: (...args) => void calls.push(["vehicle", ...args]),
    ownHorn: (...args) => void calls.push(["ownHorn", ...args]),
    lighter: (...args) => void calls.push(["lighter", ...args]),
    hush: () => void calls.push(["hush"]),
    cheer: (...args) => void calls.push(["cheer", ...args]),
    ride: (...args) => void calls.push(["ride", ...args]),
    burst: (...args) => void calls.push(["burst", ...args]),
    race: (...args) => void calls.push(["race", ...args]),
    rustle: (...args) => void calls.push(["rustle", ...args]),
    suspend: () => void calls.push(["suspend"]),
    of: () => api,
    probe: () => ({
      state: "running",
      engineHz: 30,
      engineLevel: 1,
      windGain: 0,
      siren: "recording",
      engine: "recording",
      engineKind: "compact",
      horns: { tank: 2 },
      smokeLine: undefined,
    }),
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
    // Nobody has heard the door and the starter, so they do not come late.
    expect(fake.calls).toEqual([["mute", false], ["setMode", "car", true], ["wake"]]);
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
      ["setMode", "walk", true],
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
  it("REQ-080 stays off when the page shows again, until it is switched on", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.siren(10);
    fake.calls.length = 0;
    audio.setOff(true);
    expect(fake.calls).toEqual([["mute", true], ["suspend"], ["siren", undefined]]);
    fake.calls.length = 0;
    audio.setHidden(true);
    audio.setHidden(false);
    audio.toggleMute();
    audio.toggleMute();
    audio.unlock();
    expect(fake.calls.filter(([name]) => name === "wake")).toEqual([]);
    expect(fake.calls.at(-1)).toEqual(["suspend"]);
    fake.calls.length = 0;
    audio.setOff(false);
    expect(fake.calls).toEqual([["mute", false], ["wake"]]);
  });
  it("REQ-098 plays the own siren beside the nearest one of a chase, until it is off", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    fake.calls.length = 0;
    audio.ownSiren(false);
    expect(fake.calls).toEqual([]);
    audio.ownSiren(true);
    expect([audio.stats.sirenLevel, audio.stats.sirens]).toEqual([1, 1]);
    // The police draw their cars in the same picture: the own siren goes on.
    audio.siren(60, 90);
    expect(audio.stats.sirens).toBe(2);
    audio.ownSiren(false);
    expect(fake.calls).toEqual([
      ["siren", 0],
      ["siren", 0, 60, 90],
      ["siren", 60, 90],
    ]);
    audio.siren();
    expect([audio.stats.sirenLevel, audio.stats.sirens]).toEqual([0, 0]);
  });
  it("REQ-098 keeps the own siren silent while muted, and brings it back", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.ownSiren(true);
    audio.toggleMute();
    expect(fake.calls.at(-1)).toEqual(["siren", undefined]);
    audio.toggleMute();
    audio.ownSiren(true);
    expect(fake.calls.at(-1)).toEqual(["siren", 0]);
  });
  it("REQ-080 is silent also when the sound that failed does not end", () => {
    const fake = fakeApi();
    const api = fake.start();
    const audio = createGameAudio(
      () => ({
        ...api,
        squeal(slide) {
          api.squeal(slide);
          if (!slide) throw new Error("no squeal");
        },
      }),
      false,
    );
    audio.unlock();
    audio.squeal({ slip: 1, speed: 24, soft: false });
    audio.crows({ calls: [], level: 1 });
    fake.calls.length = 0;
    expect(() => audio.setOff(true)).toThrow("no squeal");
    expect(fake.calls).toEqual([["mute", true], ["suspend"], ["squeal", undefined]]);
    // The next call ends the others: the failed one does not stand in their way.
    audio.setOff(true);
    expect(fake.calls.slice(3)).toEqual([["mute", true], ["suspend"], ["crows", undefined]]);
    expect(audio.stats).toMatchObject({ squealLevel: 0, crowLevel: 0 });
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
  it("forwards a honk and the horns that still sound once started (REQ-078)", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.honk(0.5, TAP, EAR);
    audio.horns(EAR, placeOf);
    expect(audio.honking()).toBe(false);
    expect(fake.calls).toEqual([]);
    audio.unlock();
    fake.calls.length = 0;
    audio.honk(0.25, TAP, EAR);
    expect(audio.honking()).toBe(true);
    audio.horns(EAR, placeOf);
    expect(fake.calls).toEqual([
      ["honk", 0.25, TAP, EAR],
      ["horns", EAR, placeOf],
    ]);
  });
  it("forwards the bumper scrape and keeps its last level for the test hook (REQ-038)", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    const voice = { gain: 0.3, grindHz: 2000, ringGain: 0.15, ringHz: 3300 };
    audio.scrape(voice);
    expect(fake.calls).toEqual([]);
    expect(audio.stats.lastScrapeGain).toBe(0.3);
    audio.unlock();
    fake.calls.length = 0;
    audio.scrape({ ...voice, gain: 0 });
    expect(fake.calls).toEqual([["scrape", { ...voice, gain: 0 }]]);
    expect(audio.stats.lastScrapeGain).toBe(0);
    // An unchanged level keeps the same stats object (one call per frame).
    const before = audio.stats;
    audio.scrape({ ...voice, gain: 0 });
    expect(audio.stats).toBe(before);
  });
  it("counts and forwards a crash of a thrown car with its gain (REQ-039)", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.crash("metal", 0.5);
    expect(fake.calls).toEqual([]);
    expect([audio.stats.crashes, audio.stats.lastCrashGain]).toEqual([1, 0.5]);
    audio.unlock();
    fake.calls.length = 0;
    audio.crash("glass", 0.25);
    expect(fake.calls).toEqual([["crash", "glass", 0.25]]);
    expect([audio.stats.crashes, audio.stats.lastCrashGain]).toEqual([2, 0.25]);
  });
  it("plays one crash per hit: the louder of the car's impact and the thrown car's crash", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    fake.calls.length = 0;
    // A ram: the thrown car's crash comes first, then the impact of the player's car.
    audio.crash("metal", 0.4, true);
    audio.impact("crash", 15);
    expect(fake.calls).toEqual([]);
    audio.flush();
    expect(fake.calls).toEqual([["impact", "crash", 15]]);
    expect(audio.stats.lastHit).toBe("impact");
    // A louder thrown car wins; nothing is left for the next flush.
    fake.calls.length = 0;
    audio.crash("metal", 0.9, true);
    audio.impact("crash", 15);
    audio.flush();
    audio.flush();
    expect(fake.calls).toEqual([["crash", "metal", 0.9]]);
    // Both counters still count each request; hits counts the voices played.
    expect(audio.stats).toMatchObject({
      crashes: 2,
      lastCrashGain: 0.9,
      impacts: 2,
      hits: 2,
      lastHit: "crash",
    });
  });
  it("plays a car impact or a hit crash alone as one hit, and other sounds at once", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    fake.calls.length = 0;
    audio.impact("crash", 8);
    audio.flush();
    audio.crash("metal", 0.3, true);
    audio.flush();
    expect(fake.calls).toEqual([
      ["impact", "crash", 8],
      ["crash", "metal", 0.3],
    ]);
    // Landings, wall and chain hits, glass and debris do not wait and are no hit.
    fake.calls.length = 0;
    audio.crash("metal", 0.5);
    audio.crash("ground", 0.2);
    audio.impact("glass", 15);
    audio.impact("debris", 15);
    expect(fake.calls).toEqual([
      ["crash", "metal", 0.5],
      ["crash", "ground", 0.2],
      ["impact", "glass", 15],
      ["impact", "debris", 15],
    ]);
    audio.flush();
    expect(fake.calls).toHaveLength(4);
    expect(audio.stats).toMatchObject({ crashes: 3, impacts: 3, hits: 2 });
  });
  it("sends no sound to the audio while muted, because it would wait there for the unmute", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.mute(true);
    fake.calls.length = 0;
    audio.update(car, 0.016);
    audio.footstep("grass", 0.5);
    audio.wheelThump(1);
    audio.impact("debris", 5);
    audio.honk(1, TAP, EAR);
    expect(audio.honking()).toBe(false);
    audio.horns(EAR, placeOf);
    audio.shout(1);
    audio.crash("glass", 1);
    audio.crash("glass", 1, true);
    audio.flush();
    audio.picnic("clink");
    audio.boing(1);
    audio.houseDoor();
    expect(fake.calls).toEqual([]);
    const { footsteps, honks, shouts, crashes, boings, houseDoors } = audio.stats;
    expect([footsteps, honks, shouts, crashes, boings, houseDoors]).toEqual([1, 1, 1, 2, 1, 1]);
    // The place of the player changes, but no door sounds.
    audio.setMode("car");
    expect(fake.calls).toEqual([["setMode", "car", true]]);
    audio.mute(false);
    fake.calls.length = 0;
    audio.setMode("walk");
    audio.footstep("grass", 0.5);
    expect(fake.calls).toEqual([
      ["setMode", "walk"],
      ["footstep", "grass", 0.5],
    ]);
  });
  it("counts a hit while muted but plays no impact then", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.mute(true);
    fake.calls.length = 0;
    audio.impact("crash", 20);
    audio.flush();
    expect(fake.calls).toEqual([]);
    expect(audio.stats).toMatchObject({ impacts: 1, hits: 1 });
  });
  it("forwards a shout with its gain once started (REQ-031)", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.shout(0.5);
    expect(fake.calls).toEqual([]);
    audio.unlock();
    fake.calls.length = 0;
    audio.shout(0.25);
    expect(fake.calls).toEqual([["shout", 0.25, "shout"]]);
  });
  it("counts footsteps, honks and shouts for the test hook, also while muted or not started", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, true);
    expect(audio.stats).toEqual({
      footsteps: 0,
      honks: 0,
      wheelThumps: 0,
      shouts: 0,
      picnicClinks: 0,
      picnicPours: 0,
      boings: 0,
      houseDoors: 0,
      lastSurface: undefined,
      lastHonkGain: 0,
      lastShoutGain: 0,
      lastScrapeGain: 0,
      sirenLevel: 0,
      propellerLevel: 0,
      trackLevel: 0,
      squealLevel: 0,
      crowLevel: 0,
      crowCalls: 0,
      lastCrowCall: undefined,
      talks: 0,
      lighters: 0,
      ownHorns: 0,
      lastHorn: undefined,
      cheers: 0,
      rides: 0,
      lastRide: undefined,
      bursts: 0,
      lastBurst: undefined,
      rustles: 0,
      races: 0,
      lastRace: undefined,
      sirens: 0,
      crashes: 0,
      lastCrashGain: 0,
      impacts: 0,
      hits: 0,
      lastHit: undefined,
    });
    audio.footstep("paving", 0.5);
    audio.footstep("grass", 0.5);
    audio.honk(0.2, TAP, EAR);
    audio.shout(0.4);
    audio.shout(0.3);
    expect(audio.stats).toEqual({
      footsteps: 2,
      honks: 1,
      wheelThumps: 0,
      shouts: 2,
      picnicClinks: 0,
      picnicPours: 0,
      boings: 0,
      houseDoors: 0,
      lastSurface: "grass",
      lastHonkGain: 0.2,
      lastShoutGain: 0.3,
      lastScrapeGain: 0,
      sirenLevel: 0,
      propellerLevel: 0,
      trackLevel: 0,
      squealLevel: 0,
      crowLevel: 0,
      crowCalls: 0,
      lastCrowCall: undefined,
      talks: 0,
      lighters: 0,
      ownHorns: 0,
      lastHorn: undefined,
      cheers: 0,
      rides: 0,
      lastRide: undefined,
      bursts: 0,
      lastBurst: undefined,
      rustles: 0,
      races: 0,
      lastRace: undefined,
      sirens: 0,
      crashes: 0,
      lastCrashGain: 0,
      impacts: 0,
      hits: 0,
      lastHit: undefined,
    });
    expect(fake.starts()).toBe(0);
  });
  it("tells every mute change by the player, but not a hidden page", () => {
    const fake = fakeApi();
    const changes: boolean[] = [];
    const audio = createGameAudio(fake.start, false, (muted) => changes.push(muted));
    audio.toggleMute();
    audio.toggleMute();
    audio.mute(true);
    audio.setHidden(true);
    audio.setHidden(false);
    expect(changes).toEqual([true, false, true]);
  });
  it("reads the probe of the started sound, and none before the start", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    expect(audio.probe()).toBeUndefined();
    audio.unlock();
    expect(audio.probe()).toEqual({
      state: "running",
      engineHz: 30,
      engineLevel: 1,
      windGain: 0,
      siren: "recording",
      engine: "recording",
      engineKind: "compact",
      horns: { tank: 2 },
    });
  });
});

it("counts the two picnic sounds while muted and delivers them after unlocking", () => {
  const fake = fakeApi();
  const audio = createGameAudio(fake.start, true);
  audio.picnic("clink");
  expect(audio.stats.picnicClinks).toBe(1);
  expect(audio.stats.picnicPours).toBe(0);
  expect(fake.calls).toEqual([]);
  audio.toggleMute();
  audio.unlock();
  fake.calls.length = 0;
  audio.picnic("pour");
  expect(audio.stats.picnicClinks).toBe(1);
  expect(audio.stats.picnicPours).toBe(1);
  expect(fake.calls).toEqual([["picnic", "pour"]]);
});

it("counts each wheel thump while silent and forwards its intensity after unlock", () => {
  const fake = fakeApi();
  const audio = createGameAudio(fake.start, false);
  audio.wheelThump(0.7);
  expect(fake.calls).toEqual([]);
  expect(audio.stats.wheelThumps).toBe(1);
  audio.unlock();
  audio.wheelThump(0.4);
  expect(fake.calls.at(-1)).toEqual(["wheelThump", 0.4]);
  expect(audio.stats.wheelThumps).toBe(2);
});

it("counts each pogo boing while silent and forwards its jump height after unlock (REQ-047)", () => {
  const fake = fakeApi();
  const audio = createGameAudio(fake.start, false);
  audio.boing(0.5);
  expect(fake.calls).toEqual([]);
  expect(audio.stats.boings).toBe(1);
  audio.unlock();
  fake.calls.length = 0;
  audio.boing(2.5);
  expect(audio.stats.boings).toBe(2);
  expect(fake.calls).toEqual([["boing", 2.5]]);
});

it("plays impacts only after unlock and while the page can be heard", () => {
  const fake = fakeApi();
  const audio = createGameAudio(fake.start, false);
  expect(audio).toHaveProperty("impact");
  audio.impact("crash", 8);
  audio.unlock();
  audio.impact("glass", 15);
  audio.mute(true);
  audio.impact("crash", 30);
  audio.mute(false);
  audio.setHidden(true);
  audio.impact("debris", 30);
  expect(fake.calls.filter(([name]) => name === "impact")).toEqual([["impact", "glass", 15]]);
});

describe("the crows (REQ-070)", () => {
  const caw = { kind: "call", place: 0, rate: 1, gain: 0.5, pan: 0 } as const;
  const happy = { ...caw, kind: "happy" } as const;

  it("are counted and played, with the level of the flock behind them", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.crows({ calls: [caw], level: 0.5 });
    expect(audio.stats).toMatchObject({ crowCalls: 1, crowLevel: 0.5, lastCrowCall: caw });
    audio.unlock();
    fake.calls.length = 0;
    const both = { calls: [caw, happy], level: 0.25 };
    audio.crows(both);
    expect(audio.stats).toMatchObject({ crowCalls: 3, crowLevel: 0.25, lastCrowCall: happy });
    const before = audio.stats;
    audio.crows({ calls: [], level: 0.25 });
    // Nothing new: the same object, so a frame costs nothing.
    expect(audio.stats).toBe(before);
    audio.crows(undefined);
    expect(audio.stats).toMatchObject({ crowCalls: 3, crowLevel: 0, lastCrowCall: happy });
    expect(fake.calls).toEqual([
      ["crows", both],
      ["crows", { calls: [], level: 0.25 }],
      ["crows", undefined],
    ]);
  });

  it("are silent while muted and end in a hidden tab", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.crows({ calls: [], level: 1 });
    fake.calls.length = 0;
    audio.setHidden(true);
    expect(audio.stats.crowLevel).toBe(0);
    expect(fake.calls).toEqual([["mute", true], ["suspend"], ["crows", undefined]]);
    audio.crows({ calls: [caw], level: 1 });
    expect(fake.calls.at(-1)).toEqual(["crows", undefined]);
    expect(audio.stats).toMatchObject({ crowCalls: 1, crowLevel: 0 });
  });
});

describe("the siren of the police car (REQ-051)", () => {
  it("counts its level before the start and forwards the distance after it", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.siren(10);
    expect([audio.stats.sirenLevel, fake.calls]).toEqual([1, []]);
    audio.unlock();
    fake.calls.length = 0;
    const before = audio.stats;
    audio.siren(20);
    // The same level keeps the same stats: it is called once per frame.
    expect(audio.stats).toBe(before);
    audio.siren(200);
    expect(audio.stats.sirenLevel).toBeCloseTo((0.125 - 0.0625) / (1 - 0.0625), 12);
    audio.siren(undefined);
    expect(audio.stats.sirenLevel).toBe(0);
    expect(fake.calls).toEqual([
      ["siren", 20],
      ["siren", 200],
      ["siren", undefined],
    ]);
  });

  it.each([
    ["muted", (audio: ReturnType<typeof createGameAudio>, on: boolean) => audio.mute(on)],
    [
      "in a hidden tab",
      (audio: ReturnType<typeof createGameAudio>, on: boolean) => audio.setHidden(on),
    ],
  ])("ends at once and stays silent while %s", (_, silence) => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.siren(10);
    fake.calls.length = 0;
    // No frame comes in a hidden tab, so the siren must end here.
    silence(audio, true);
    expect(audio.stats.sirenLevel).toBe(0);
    expect(fake.calls).toEqual([["mute", true], ["suspend"], ["siren", undefined]]);
    audio.siren(10);
    expect(audio.stats.sirenLevel).toBe(0);
    expect(fake.calls.at(-1)).toEqual(["siren", undefined]);
    silence(audio, false);
    audio.siren(10);
    expect(audio.stats.sirenLevel).toBe(1);
    expect(fake.calls.at(-1)).toEqual(["siren", 10]);
  });
});

describe("the propeller of the toy airplane (REQ-057)", () => {
  it("counts its level before the start and forwards the power after it", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.propeller(1);
    expect([audio.stats.propellerLevel, fake.calls]).toEqual([1, []]);
    audio.unlock();
    fake.calls.length = 0;
    const before = audio.stats;
    audio.propeller(1);
    expect(audio.stats).toBe(before);
    audio.propeller(undefined);
    expect(audio.stats.propellerLevel).toBe(0);
    expect(fake.calls).toEqual([
      ["propeller", 1],
      ["propeller", undefined],
    ]);
  });

  it("ends at once when the sound is muted or the tab is hidden, and stays silent", () => {
    for (const silence of ["mute", "setHidden"] as const) {
      const fake = fakeApi();
      const audio = createGameAudio(fake.start, false);
      audio.unlock();
      audio.propeller(0.5);
      fake.calls.length = 0;
      audio[silence](true);
      expect(audio.stats.propellerLevel).toBe(0);
      expect(fake.calls).toEqual([["mute", true], ["suspend"], ["propeller", undefined]]);
      audio.propeller(0.5);
      expect(fake.calls.at(-1)).toEqual(["propeller", undefined]);
      audio[silence](false);
      audio.propeller(0.5);
      expect(audio.stats.propellerLevel).toBeGreaterThan(0);
    }
  });
});

describe("the vehicle and its tracks (REQ-058)", () => {
  const sound = {
    engine: { idleRpm: 700, redlineRpm: 2600, cylinders: 12 },
    brakeDecel: 6,
    shiftSeconds: 0.25,
  };

  it("gives the engine of the vehicle to the sound, also when it starts later", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.vehicle(sound);
    expect(fake.calls).toEqual([]);
    audio.unlock();
    expect(fake.calls).toEqual([
      ["mute", false],
      ["vehicle", sound],
      ["setMode", "walk", true],
    ]);
    audio.vehicle(sound);
    expect(fake.calls.at(-1)).toEqual(["vehicle", sound]);
  });

  it("counts the track level before the start and forwards the speed after it", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.tracks(60 / 3.6);
    expect([audio.stats.trackLevel, fake.calls]).toEqual([1, []]);
    audio.unlock();
    fake.calls.length = 0;
    const before = audio.stats;
    audio.tracks(60 / 3.6);
    expect(audio.stats).toBe(before);
    audio.tracks(undefined);
    expect(audio.stats.trackLevel).toBe(0);
    expect(fake.calls).toEqual([
      ["tracks", 60 / 3.6],
      ["tracks", undefined],
    ]);
  });

  it("ends the rattle at once when the sound is muted or the tab is hidden", () => {
    for (const silence of ["mute", "setHidden"] as const) {
      const fake = fakeApi();
      const audio = createGameAudio(fake.start, false);
      audio.unlock();
      audio.tracks(5);
      fake.calls.length = 0;
      audio[silence](true);
      expect(audio.stats.trackLevel).toBe(0);
      expect(fake.calls).toEqual([["mute", true], ["suspend"], ["tracks", undefined]]);
    }
  });
});

it("counts each house door while silent and plays it after unlock (REQ-065)", () => {
  const fake = fakeApi();
  const audio = createGameAudio(fake.start, false);
  audio.houseDoor();
  expect(fake.calls).toEqual([]);
  expect(audio.stats.houseDoors).toBe(1);
  audio.unlock();
  fake.calls.length = 0;
  audio.houseDoor();
  expect(audio.stats.houseDoors).toBe(2);
  expect(fake.calls).toEqual([["houseDoor"]]);
});

describe("the squeal of a drift (REQ-066)", () => {
  const slide = { slip: 1, speed: 24, soft: false };

  it("counts the level before the start and forwards the slide after it", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.squeal(slide);
    expect([audio.stats.squealLevel, fake.calls]).toEqual([1, []]);
    audio.unlock();
    fake.calls.length = 0;
    const before = audio.stats;
    audio.squeal(slide);
    expect(audio.stats).toBe(before);
    audio.squeal(undefined);
    expect(audio.stats.squealLevel).toBe(0);
    expect(fake.calls).toEqual([
      ["squeal", slide],
      ["squeal", undefined],
    ]);
  });

  it("is silent while muted and ends at once with the mute or a hidden tab", () => {
    for (const silence of ["mute", "setHidden"] as const) {
      const fake = fakeApi();
      const audio = createGameAudio(fake.start, false);
      audio.unlock();
      audio.squeal(slide);
      fake.calls.length = 0;
      audio[silence](true);
      expect(audio.stats.squealLevel).toBe(0);
      expect(fake.calls).toEqual([["mute", true], ["suspend"], ["squeal", undefined]]);
      audio.squeal(slide);
      expect(audio.stats.squealLevel).toBe(0);
      expect(fake.calls.at(-1)).toEqual(["squeal", undefined]);
    }
  });
});

describe("the sounds that load after the start", () => {
  type Call = (audio: ReturnType<typeof createGameAudio>) => void;
  const SOUNDS: readonly (readonly [
    name: string,
    play: Call,
    call: readonly unknown[],
    counted: Partial<ReturnType<typeof createGameAudio>["stats"]>,
  ])[] = [
    [
      "REQ-088 talk",
      (audio) => audio.shout(0.4, "talk"),
      ["shout", 0.4, "talk"],
      { talks: 1, shouts: 0, lastShoutGain: 0.4 },
    ],
    [
      "REQ-088 an afterthought",
      (audio) => audio.shout(0.3, "mutter"),
      ["shout", 0.3, "mutter"],
      { talks: 1, shouts: 0, lastShoutGain: 0.3 },
    ],
    [
      "REQ-088 the line of the driver who smokes",
      (audio) => audio.shout(0.6, "smoke"),
      ["shout", 0.6, "smoke"],
      { talks: 1, shouts: 0, lastShoutGain: 0.6 },
    ],
    ["REQ-088 a line that is cut off", (audio) => audio.hush(), ["hush"], {}],
    [
      "REQ-088 the lighter",
      (audio) => audio.lighter(0.5, true),
      ["lighter", 0.5, true],
      { lighters: 1 },
    ],
    [
      "REQ-086 the own horn, also a honk",
      (audio) => audio.ownHorn("tank", 0.5),
      ["ownHorn", "tank", 0.5],
      { ownHorns: 1, honks: 1, lastHorn: "tank" },
    ],
    ["REQ-067 the crowd", (audio) => audio.cheer(), ["cheer", 1], { cheers: 1 }],
    ["REQ-067 a quiet crowd", (audio) => audio.cheer(0.4), ["cheer", 0.4], { cheers: 1 }],
    [
      "REQ-090 the doors of the bus",
      (audio) => audio.ride("doors"),
      ["ride", "doors"],
      { rides: 1, lastRide: "doors" },
    ],
    [
      "REQ-096 a balloon",
      (audio) => audio.burst("splash", 0.25),
      ["burst", "splash", 0.25],
      { bursts: 1, lastBurst: "splash" },
    ],
    [
      "REQ-099 a gate",
      (audio) => audio.race("gate"),
      ["race", "gate"],
      { races: 1, lastRace: "gate" },
    ],
    ["REQ-091 the leaves", (audio) => audio.rustle(0.5), ["rustle", 0.5], { rustles: 1 }],
  ];

  it.each(SOUNDS)(
    "%s is counted and played, and while muted only counted",
    (_, play, call, counted) => {
      const fake = fakeApi();
      const audio = createGameAudio(fake.start, false);
      audio.unlock();
      fake.calls.length = 0;
      play(audio);
      expect(fake.calls).toEqual([call]);
      expect(audio.stats).toMatchObject(counted);
      audio.mute(true);
      fake.calls.length = 0;
      play(audio);
      audio.mute(false);
      expect(fake.calls).toEqual([["mute", false], ["wake"]]);
      const doubled = Object.entries(counted).map(([key, value]) => [
        key,
        typeof value === "number" && key !== "lastShoutGain" ? 2 * value : value,
      ]);
      expect(audio.stats).toMatchObject(Object.fromEntries(doubled));
    },
  );

  it("REQ-086 a key that comes up is passed on and counts as no honk", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    audio.ownHorn("bus");
    fake.calls.length = 0;
    audio.ownHorn(undefined);
    expect(fake.calls).toEqual([["ownHorn", undefined, undefined]]);
    expect(audio.stats).toMatchObject({ ownHorns: 1, honks: 1, lastHorn: "bus" });
  });

  it("REQ-051 two police cars are two sirens, and the level is that of the nearest", () => {
    const fake = fakeApi();
    const audio = createGameAudio(fake.start, false);
    audio.unlock();
    fake.calls.length = 0;
    audio.siren(10, 100);
    expect(audio.stats).toMatchObject({ sirens: 2, sirenLevel: 1 });
    const before = audio.stats;
    audio.siren(10, 100);
    expect(audio.stats).toBe(before);
    // Too far away; a third car is not heard.
    audio.siren(10, 500);
    expect(audio.stats).toMatchObject({ sirens: 1, sirenLevel: 1 });
    audio.siren(10, 20, 30);
    expect(audio.stats.sirens).toBe(2);
    audio.siren();
    expect(audio.stats).toMatchObject({ sirens: 0, sirenLevel: 0 });
    expect(fake.calls).toEqual([
      ["siren", 10, 100],
      ["siren", 10, 100],
      ["siren", 10, 500],
      ["siren", 10, 20, 30],
      ["siren"],
    ]);
    audio.siren(10, 20);
    audio.setHidden(true);
    expect(audio.stats).toMatchObject({ sirens: 0, sirenLevel: 0 });
    expect(fake.calls.at(-1)).toEqual(["siren", undefined]);
  });
});

it("passes the tyres of the bicycle on only while the player can hear them (REQ-093)", () => {
  const fake = fakeApi();
  const audio = createGameAudio(fake.start, false);
  const noise = { gain: 0.002, cutoffHz: 850 };
  audio.rolling(noise);
  expect(fake.calls).toEqual([]);
  audio.unlock();
  fake.calls.length = 0;
  audio.rolling(noise);
  audio.mute(true);
  audio.rolling(noise);
  expect(fake.calls.filter(([name]) => name === "rolling")).toEqual([["rolling", noise]]);
});
