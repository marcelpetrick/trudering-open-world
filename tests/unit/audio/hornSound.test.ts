// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-078: the audio graph of a horn: tones, lengths, and how it follows its car.
import { describe, expect, it, vi } from "vitest";
import {
  hearHorn,
  hornOf,
  type HonkingCar,
  type HornEar,
  type HornPlace,
} from "../../../src/audio/horn";
import { HORN_LEVEL, createHornSounds } from "../../../src/audio/hornSound";
import { fakeContext } from "./fakeContext";

/** A saloon 10 m to the right of a player who drives along with it. */
const CAR: HonkingCar = { id: 4, variant: 1, pattern: "normal", seconds: 0.5, x: 10, z: 0 };
const EAR: HornEar = { x: 0, z: 0, height: 0, rightX: 1, rightZ: 0, vx: 9, vz: 0 };
const TONE = hornOf(1, 4);

/** One horn on a graph without sound; the clock stands at 1 s. */
function sounding(change: Partial<HonkingCar> = {}) {
  const { ctx, created, waves } = fakeContext();
  const horns = createHornSounds(ctx, ctx.destination);
  horns.play({ ...CAR, ...change }, EAR);
  const discs = () => created.filter(({ start }) => start.mock.calls.length > 0);
  const [side, level, air, press, ring, body] = created;
  return { ctx, created, waves, horns, discs, side, level, air, press, ring, body };
}

describe("REQ-078 a horn in the audio graph", () => {
  it("has two discs at its tones, and plays from its side into the master volume", () => {
    const { ctx, side, level, air, ring, body, discs, waves } = sounding();
    expect(side?.pan.value).toBeCloseTo(0.85, 9);
    expect(side?.connect).toHaveBeenCalledExactlyOnceWith(ctx.destination);
    expect(level?.gain.value).toBeCloseTo(0.5 * HORN_LEVEL, 9);
    expect(air).toMatchObject({ type: "lowpass", frequency: { value: 9000 * Math.exp(-10 / 90) } });
    expect(ring).toMatchObject({ type: "peaking", frequency: { value: 2600 } });
    expect(body).toMatchObject({ type: "highpass", frequency: { value: TONE.thin } });
    expect(discs()).toHaveLength(2);
    discs().forEach((disc, i) => {
      const hz = TONE.hz[i] ?? 0;
      // It drives as fast as the player, so its pitch is not shifted.
      expect(disc.detune.value).toBeCloseTo(0, 9);
      expect(disc.setPeriodicWave).toHaveBeenCalledExactlyOnceWith(waves[0]);
      // The pitch rises to the tone while the disc begins to swing.
      expect(disc.frequency.setValueAtTime.mock.calls).toEqual([[0.965 * hz, 1]]);
      expect(disc.frequency.linearRampToValueAtTime.mock.calls).toEqual([[hz, 1.035]]);
      expect(disc.start).toHaveBeenCalledExactlyOnceWith(1);
      expect(disc.stop).toHaveBeenCalledExactlyOnceWith(expect.closeTo(1.565, 9));
    });
    expect(waves).toHaveLength(1);
    expect(waves[0]?.imag[0]).toBe(0);
    expect(waves[0]?.imag[1]).toBe(1);
    expect(waves[0]?.imag[24]).toBeCloseTo(24 ** -0.75, 6);
  });

  it("opens and closes at each stroke of a double tap", () => {
    const { press, discs } = sounding({ pattern: "double", seconds: 0.36 });
    const calls = (name: "setValueAtTime" | "linearRampToValueAtTime") =>
      (press?.gain[name].mock.calls as [number, number][]).map(([value, at]) => [
        value,
        Number(at.toFixed(3)),
      ]);
    expect(calls("setValueAtTime")).toEqual([
      ...[
        [0, 1],
        [1, 1.12],
      ],
      ...[
        [0, 1.24],
        [1, 1.36],
      ],
    ]);
    expect(calls("linearRampToValueAtTime")).toEqual([
      ...[
        [1, 1.014],
        [0, 1.165],
      ],
      ...[
        [1, 1.254],
        [0, 1.405],
      ],
    ]);
    expect(discs()[0]?.stop).toHaveBeenCalledExactlyOnceWith(expect.closeTo(1.425, 9));
  });

  it("moves with its car: side, level, air and pitch", () => {
    const { horns, side, level, air, discs } = sounding();
    const place: HornPlace = { x: -20, z: 5, vx: 15, vz: 0 };
    const asked: number[] = [];
    horns.follow(EAR, (id) => {
      asked.push(id);
      return place;
    });
    expect(asked).toEqual([4]);
    const { gain, pan, cutoff, cents } = hearHorn(place, EAR);
    expect(pan).toBeLessThan(0);
    expect(cents).toBeGreaterThan(0);
    const moved = (param?: { setTargetAtTime: unknown }) => expect(param?.setTargetAtTime);
    moved(side?.pan).toHaveBeenCalledExactlyOnceWith(pan, 1, 0.03);
    moved(level?.gain).toHaveBeenCalledExactlyOnceWith(gain * HORN_LEVEL, 1, 0.03);
    moved(air?.frequency).toHaveBeenCalledExactlyOnceWith(cutoff, 1, 0.03);
    for (const disc of discs()) {
      moved(disc.detune).toHaveBeenCalledExactlyOnceWith(cents, 1, 0.03);
    }
  });

  it("is cut off with a short fade when its car is off its lane", () => {
    const { horns, level, discs, created } = sounding();
    horns.follow(EAR, () => undefined);
    expect(level?.gain.setTargetAtTime).toHaveBeenCalledExactlyOnceWith(0, 1, 0.015);
    for (const disc of discs()) {
      expect(disc.stop).toHaveBeenLastCalledWith(expect.closeTo(1.12, 9));
    }
    const nodes = created.length;
    horns.follow(EAR, () => undefined);
    expect(created).toHaveLength(nodes);
    expect(level?.gain.setTargetAtTime).toHaveBeenCalledTimes(1);
  });

  it("frees its nodes at the end, and leaves nothing to follow", () => {
    const { horns, side, level, discs } = sounding();
    expect(horns.sounding).toBe(true);
    discs()[0]?.onended?.();
    discs()[1]?.onended?.();
    expect(side?.disconnect).toHaveBeenCalled();
    expect(horns.sounding).toBe(false);
    const unasked = vi.fn();
    horns.follow(EAR, unasked);
    expect(unasked).not.toHaveBeenCalled();
    expect(level?.gain.setTargetAtTime).not.toHaveBeenCalled();
  });

  it("a new honk of the same car takes the place of the old one, with the same wave", () => {
    const { horns, level, discs, waves } = sounding();
    horns.play(CAR, EAR);
    expect(level?.gain.setTargetAtTime).toHaveBeenCalledExactlyOnceWith(0, 1, 0.015);
    expect(discs()).toHaveLength(4);
    expect(waves).toHaveLength(1);
    // The end of the old one does not end the new one.
    discs()[0]?.onended?.();
    horns.follow(EAR, () => ({ x: 9, z: 0, vx: 0, vz: 0 }));
    expect(discs()[2]?.detune.setTargetAtTime).toHaveBeenCalledTimes(1);
  });

  it("makes no nodes when nobody can hear it", () => {
    expect(sounding({ x: 250 }).created).toHaveLength(0);
  });
});
