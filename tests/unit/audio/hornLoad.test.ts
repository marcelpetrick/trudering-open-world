// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-078, REQ-080: the horns are a later part of the sound. Played on the real graph of webAudio.ts in
// a fake audio context: what happens when they do not load, and whose error is whose.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hornPlaces, moveHorns, OWN_CAR } from "../../../src/audio/bridge";
import { createGameAudio } from "../../../src/audio/facade";
import type { HonkingCar, HornEar } from "../../../src/audio/horn";
import { createAudio } from "../../../src/audio/webAudio";
import { createParts } from "../../../src/guard/parts";
import { fakeContext } from "./fakeContext";

/** The server: how often it was asked for the horns, and whether it still has them. */
const server = { asked: 0, gone: false };

const CAR: HonkingCar = { id: 4, variant: 1, pattern: "normal", seconds: 0.5, x: 10, z: 0 };
const EAR: HornEar = { x: 0, z: 0, height: 0, rightX: 1, rightZ: 0, vx: 0, vz: 0 };
const PLACE = { x: 5, z: 0, vx: 0, vz: 0 };

beforeEach(() => {
  Object.assign(server, { asked: 0, gone: false });
  // Anew for each test: a file that has loaded is not asked for again.
  vi.resetModules();
  vi.doMock("../../../src/audio/hornSound", async (original) => {
    server.asked++;
    if (server.gone) throw new Error("404");
    return original();
  });
});

/** A started sound with its guard, as main.ts joins them. */
function game() {
  const { ctx, created } = fakeContext();
  const warn = vi.fn();
  const parts = createParts(() => undefined);
  const audio = parts.part("sound", { off: () => undefined }).wrap(
    createGameAudio(
      () => ({ ...createAudio(ctx, { warn }), wake: () => undefined, suspend: () => undefined }),
      false,
    ),
    { toggleMute: () => true, probe: () => undefined, honking: () => false },
  );
  audio.unlock();
  const before = created.length;
  /** The two discs of each honk: what starts after the engine and the wind are there. */
  const discs = () => created.slice(before).filter(({ start }) => start.mock.calls.length > 0);
  return { audio, warn, parts, discs, honk: () => audio.honk(1, CAR, EAR) };
}

/** A game in which a car honks. */
async function honking() {
  const now = game();
  await vi.waitFor(() => {
    now.honk();
    expect(now.audio.honking()).toBe(true);
  });
  return now;
}

describe("REQ-080 horns that do not load", () => {
  it("are told once for each try, and the next honk tries again", async () => {
    server.gone = true;
    const { audio, warn, discs, honk } = game();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
    expect(server.asked).toBe(1);

    honk();
    // It is on its way: one more honk does not ask twice.
    honk();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    expect(server.asked).toBe(2);

    server.gone = false;
    honk();
    await vi.waitFor(() => expect(server.asked).toBe(3));
    await vi.dynamicImportSettled();
    // The honk that asked for them is over by now.
    expect(discs()).toHaveLength(0);
    expect(audio.honking()).toBe(false);
    honk();
    expect(discs()).toHaveLength(2);
    expect(audio.honking()).toBe(true);
    expect(server.asked).toBe(3);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("are silent without anybody to tell", async () => {
    server.gone = true;
    const { ctx } = fakeContext();
    const audio = createAudio(ctx);
    await vi.waitFor(() => expect(server.asked).toBe(1));
    await vi.dynamicImportSettled();
    expect(audio.honking()).toBe(false);
  });
});

describe("REQ-080 moveHorns", () => {
  it("asks for the ear and the places only while a horn sounds", async () => {
    const { audio, discs, honk } = game();
    await vi.dynamicImportSettled();
    const [ear, placeOf] = [vi.fn(() => EAR), vi.fn(() => PLACE)];
    moveHorns(audio, ear, placeOf);
    expect([ear.mock.calls, placeOf.mock.calls]).toEqual([[], []]);
    honk();
    moveHorns(audio, ear, placeOf);
    expect([ear.mock.calls, placeOf.mock.calls]).toEqual([[[]], [[CAR.id]]]);
    expect(discs()[0]?.detune.setTargetAtTime).toHaveBeenCalledTimes(1);
  });

  it("leaves an error of the ear to the player, and the sound goes on", async () => {
    const { audio, parts } = await honking();
    const deaf = () => {
      throw new Error("no ear");
    };
    expect(() => moveHorns(audio, deaf, () => PLACE)).toThrow("no ear");
    expect(parts.caught).toEqual([]);
    expect(audio.honking()).toBe(true);
  });

  it("leaves an error of the traffic to the people, and only that horn ends", async () => {
    const { audio, parts } = await honking();
    const people = parts.part("people", { off: () => undefined });
    const places = hornPlaces(
      people,
      () => {
        throw new Error("no lane");
      },
      () => PLACE,
    );
    expect(places(OWN_CAR)).toEqual({ ...PLACE, vx: 0, vz: 0 });
    expect(parts.caught).toEqual([]);
    moveHorns(audio, () => EAR, places);
    expect(parts.caught).toEqual([{ part: "people", message: "no lane", count: 1 }]);
    expect(audio.honking()).toBe(false);
  });
});
