// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-042, REQ-080: the electric motor is in a later part of the sound. What happens when that part
// does not load. Played on the real graph of webAudio.ts in a fake audio context.
import { beforeEach, expect, it, vi } from "vitest";
import { createAudio } from "../../../src/audio/webAudio";
import { fakeContext } from "./fakeContext";

/** The server: how often it was asked for the part, and whether it still has it. */
const server = { asked: 0, gone: true };
const DRIVES = { rpm: 4000, throttle: 0.6, brake: 0, gear: 4, speed: 30, slip: 0 };
const TAXI = {
  engine: {
    ...{ idleRpm: 900, redlineRpm: 6800, cylinders: 4 },
    timbre: { kind: "electric", pitch: 1, bright: 1, rough: 0, lever: 1 },
  },
  brakeDecel: 9,
  shiftSeconds: 0.2,
} as const;

beforeEach(() => {
  Object.assign(server, { asked: 0, gone: true });
  vi.resetModules();
  vi.doMock("../../../src/audio/lateSounds", async (original) => {
    server.asked++;
    if (server.gone) throw new Error("404");
    return original();
  });
});

it("is asked for once for each electric car, not in each picture", async () => {
  const warn = vi.fn();
  const audio = createAudio(fakeContext().ctx, { warn });
  await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
  /** Drives; each failed load has ended before the next picture. */
  const drive = async () => {
    for (let i = 0; i < 30; i++) {
      audio.update(DRIVES, 1 / 60);
      await vi.dynamicImportSettled();
    }
  };
  audio.setMode("car", true);
  audio.vehicle(TAXI);
  await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
  await drive();
  expect(server.asked).toBe(2);
  expect(audio.probe().engineKind).toBeUndefined();

  // The next one tries again, and the motor sounds as soon as the part is there.
  server.gone = false;
  audio.vehicle(TAXI);
  await vi.waitFor(() => expect(server.asked).toBe(3));
  await vi.waitFor(() => {
    audio.update(DRIVES, 1 / 60);
    expect(audio.probe().engineKind).toBe("electric");
  });
  expect(warn).toHaveBeenCalledTimes(2);
});
