// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: with one player the sound makes the same calls to Web Audio as before there could be two.
// The numbers below come from commit b526803, in which the sound knew one player only.
import { expect, it, vi } from "vitest";
import type { AudioCarState } from "../../../src/audio/car";
import type { CarRecordings } from "../../../src/audio/carSounds";
import type { EngineKind, RecordedKind } from "../../../src/audio/engine";
import { RECORDED } from "../../../src/audio/engineKinds";
import { createGameAudio } from "../../../src/audio/facade";
import { createAudio } from "../../../src/audio/webAudio";
import { callLog } from "./callLog";

const DT = 1 / 60;
const EAR = { x: 0, z: 0, height: 0, rightX: 1, rightZ: 0, vx: 0, vz: 3 };
const HONK = { id: 4, variant: 2, pattern: "double", seconds: 0.6, x: 9, z: 4 } as const;
const like = (kind: EngineKind) => ({
  engine: {
    ...{ idleRpm: 900, redlineRpm: 6800, cylinders: 4 },
    timbre: { kind, pitch: 1, bright: 1, rough: 0.2, lever: 1 },
  },
  brakeDecel: 9,
  shiftSeconds: 0.2,
});

function game() {
  const { ctx, named, wait, take } = callLog();
  let there = false;
  const buffer = (name: string) => named(name, { duration: 1 }) as unknown as AudioBuffer;
  const shifts = [1, 2, 3, 4].map((n) => buffer(`shift ${n}`));
  const handbrake = buffer("handbrake");
  const release = buffer("release");
  const car: CarRecordings = {
    ...{ load: () => undefined, decode: () => undefined, ask: () => undefined },
    engine: (kind: RecordedKind) =>
      there
        ? {
            kind,
            loops: RECORDED[kind].loops.map(({ file }) => buffer(file)),
            release: RECORDED[kind].release === undefined ? undefined : release,
          }
        : undefined,
    get levers() {
      return there ? { shifts, handbrake } : undefined;
    },
  };
  const audio = createGameAudio(
    () => ({ ...createAudio(ctx, { car }), wake: () => undefined, suspend: () => undefined }),
    false,
  );
  /** A second and a half at the wheel: pull away, shift, brake, slide, shift down and lift the foot. */
  function drive(seconds = 1.5) {
    for (let i = 0; i < seconds * 60; i++) {
      const t = i * DT;
      const state: AudioCarState = {
        ...{ rpm: 1500 + 5200 * ((1.7 * t) % 1), throttle: t < 0.9 ? 0.9 : 0 },
        ...{ brake: t > 1 ? 1 : 0, gear: t < 0.4 ? 1 : t < 1.2 ? 2 : 1 },
        ...{ speed: 4 + 14 * t, slip: t > 0.6 ? 0.4 : 0, handbrake: t > 1.3 },
        ...{ surface: t > 0.7 ? "sidewalk" : "carriageway", airborne: t > 0.75 && t < 0.8 },
      };
      audio.update(state, DT);
      audio.scrape({ gain: 0.1 * t, ringGain: 0.02, grindHz: 1500, ringHz: 3000 });
      audio.tracks(undefined);
      audio.rolling(undefined);
      audio.squeal(t > 0.6 ? { slip: 0.5, speed: 12, soft: t > 1 } : undefined);
      audio.ownSiren(false);
      audio.flush();
      wait(DT);
    }
  }
  return { audio, drive, wait, take, load: () => (there = true) };
}

/** What a player does, one after the other. */
const DOES: readonly (readonly [name: string, does: (now: ReturnType<typeof game>) => void])[] = [
  [
    "walks",
    ({ audio, wait }) => {
      for (const surface of ["asphalt", "paving", "grass", "forest", "indoor"] as const) {
        audio.footstep(surface, 0.6);
        wait(0.4);
      }
      audio.boing(2);
      audio.houseDoor();
      audio.picnic("clink");
      audio.picnic("pour");
    },
  ],
  [
    "gets in and drives with the made engine",
    ({ audio, drive }) => {
      audio.setMode("car");
      drive(3);
    },
  ],
  [
    "drives backwards",
    ({ audio, wait }) => {
      for (let i = 0; i < 20; i++) {
        audio.update({ rpm: 2500, throttle: -1, brake: 0, gear: -1, speed: -3, slip: 0 }, DT);
        wait(DT);
      }
    },
  ],
  [
    "crashes",
    ({ audio, wait }) => {
      audio.impact("crash", 12);
      audio.crash("metal", 0.2, true);
      audio.flush();
      audio.impact("crash", 2);
      audio.crash("metal", 0.9, true);
      audio.flush();
      audio.impact("glass", 14);
      audio.impact("debris", 9);
      audio.crash("wood", 0.5);
      audio.wheelThump(0.7);
      wait(1);
    },
  ],
  [
    "drives with the recorded engine",
    ({ drive, load }) => {
      load();
      drive();
    },
  ],
  [
    "changes to other engines",
    ({ audio, drive }) => {
      for (const kind of ["sports", "electric", "bus"] as const) {
        audio.vehicle(like(kind));
        drive(2);
      }
    },
  ],
  [
    "honks",
    ({ audio, wait }) => {
      audio.ownHorn("hatchback");
      wait(0.5);
      audio.ownHorn(undefined);
      audio.ownHorn("tank", 0.8);
      wait(0.1);
      audio.ownHorn("bicycle");
      audio.ownHorn(undefined);
      wait(2);
    },
  ],
  [
    "hears a horn and the sirens",
    ({ audio, wait }) => {
      audio.honk(0.5, HONK, EAR);
      for (let i = 0; i < 30; i++) {
        if (audio.honking()) audio.horns(EAR, () => ({ x: 9 - i, z: 4, vx: -9, vz: 0 }));
        audio.siren(90 - i, 200 - i);
        audio.ownSiren(i > 10);
        wait(DT);
      }
      audio.ownSiren(false);
      audio.siren();
      wait(1);
    },
  ],
  [
    "hears the street",
    ({ audio, wait }) => {
      audio.shout(0.7);
      audio.shout(0.5, "talk");
      audio.shout(0.5, "smoke");
      audio.hush();
      audio.lighter(0.4, true);
      audio.cheer(0.8);
      audio.rustle(0.6);
      audio.burst("splash", 0.4);
      audio.race("finish");
      audio.ride("doors");
      const call = { kind: "call", place: 1, rate: 1, gain: 0.5, pan: 0.2 } as const;
      audio.crows({ calls: [call], level: 0.4 });
      wait(1);
      audio.crows(undefined);
      wait(8);
    },
  ],
  [
    "mutes the sound at the wheel and back",
    ({ audio, drive, wait }) => {
      audio.ownHorn("bus");
      audio.tracks(5);
      audio.squeal({ slip: 0.5, speed: 12, soft: false });
      audio.siren(50);
      audio.propeller(0.4);
      audio.mute(true);
      wait(1);
      audio.vehicle(like("compact"));
      audio.mute(false);
      drive(0.5);
    },
  ],
  [
    "drives a tank with its door open",
    ({ audio, wait }) => {
      for (const speed of [2, 5, undefined]) {
        audio.tracks(speed);
        wait(0.5);
      }
    },
  ],
  [
    "gets out, flies and rides",
    ({ audio, wait }) => {
      audio.setMode("walk");
      audio.propeller(0.2);
      wait(1);
      audio.propeller(0.9);
      audio.propeller(undefined);
      audio.rolling({ gain: 0.01, cutoffHz: 500 });
      audio.rolling(undefined);
      audio.rolling(undefined);
      audio.scrape({ gain: 0, ringGain: 0, grindHz: 0, ringHz: 0 });
      wait(3);
    },
  ],
];

it("one player: every call to Web Audio is the one of before, in the same order", async () => {
  const now = game();
  now.audio.unlock();
  await vi.dynamicImportSettled();
  const heard: [string, ReturnType<typeof now.take>][] = [["starts the sound", now.take()]];
  for (const [name, does] of DOES) {
    does(now);
    heard.push([name, now.take()]);
  }
  if (process.env.CALL_LOG) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(
      process.env.CALL_LOG,
      heard.map(([name, { text }]) => `# ${name}\n${text}`).join("\n"),
    );
  }
  expect(heard.map(([name, { calls, sum }]) => `${name}: ${calls} calls, ${sum}`))
    .toMatchInlineSnapshot(`
    [
      "starts the sound: 301 calls, 3ffb571da612",
      "walks: 559 calls, 926bb0326753",
      "gets in and drives with the made engine: 7817 calls, 0b082d1eb2d3",
      "drives backwards: 689 calls, 9007f436a5bf",
      "crashes: 299 calls, 2784449f3324",
      "drives with the recorded engine: 5395 calls, 80aaf0879a85",
      "changes to other engines: 18200 calls, 4e5fec80fcb3",
      "honks: 210 calls, 7436f548e42f",
      "hears a horn and the sirens: 435 calls, 6b0e2b80d9a4",
      "hears the street: 486 calls, 33d7a8fa1d54",
      "mutes the sound at the wheel and back: 1832 calls, 2985ae699bec",
      "drives a tank with its door open: 42 calls, f8d38422c4e8",
      "gets out, flies and rides: 117 calls, c27df21bb73c",
    ]
  `);
});

it("one player: a horn pressed before its part has loaded sounds as before", async () => {
  const now = game();
  now.audio.unlock();
  now.audio.ownHorn("bus");
  now.take();
  await vi.dynamicImportSettled();
  const { calls, sum } = now.take();
  expect(`${calls} calls, ${sum}`).toMatchInlineSnapshot(`"40 calls, c3cc3dba5a5e"`);
});
