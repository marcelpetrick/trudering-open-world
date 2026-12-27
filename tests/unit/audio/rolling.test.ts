// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-093: the tyres of the bicycle, played on the real graph of webAudio.ts in a fake context.
import { describe, expect, it } from "vitest";
import { carAudioOptions } from "../../../src/audio/bridge";
import { createAudio } from "../../../src/audio/webAudio";
import { bicycle } from "../../../src/car/bicycleSpec";
import { fakeContext } from "./fakeContext";

function sound() {
  const { ctx, created } = fakeContext({ follows: true });
  const audio = createAudio(ctx);
  // The noise of the tyres goes through its own filter, which begins at 850 Hz.
  const filter = created.find(({ frequency }) => frequency.value === 850);
  const gain = filter?.connect.mock.calls[0]?.[0] as (typeof created)[number] | undefined;
  if (!filter || !gain) throw new Error("no tyres");
  const targets = () =>
    created.flatMap((node) =>
      [node.gain, node.frequency].flatMap(({ setTargetAtTime }) =>
        setTargetAtTime.mock.calls.flatMap((call) => call as number[]),
      ),
    );
  return { audio, filter, gain, targets };
}

describe("the tyres of a vehicle without an engine", () => {
  it("are heard while it rolls, and end when nobody rides it", () => {
    const { audio, filter, gain } = sound();
    audio.rolling({ gain: 0.002, cutoffHz: 540 });
    expect([gain.gain.value, filter.frequency.value]).toEqual([0.002, 540]);
    audio.rolling(undefined);
    expect(gain.gain.value).toBe(0);
    // On foot nothing is told to the sound any more.
    const { length } = gain.gain.setTargetAtTime.mock.calls;
    audio.rolling(undefined);
    expect(gain.gain.setTargetAtTime.mock.calls).toHaveLength(length);
  });

  it("leave a car alone, which has its own", () => {
    const { audio, gain } = sound();
    audio.setMode("car");
    const { length } = gain.gain.setTargetAtTime.mock.calls;
    audio.rolling({ gain: 0.5, cutoffHz: 540 });
    expect(gain.gain.setTargetAtTime.mock.calls).toHaveLength(length);
  });

  it("take over from the engine of a car without a wrong number", () => {
    const { audio, targets } = sound();
    audio.setMode("car");
    audio.vehicle(carAudioOptions(bicycle));
    audio.update({ rpm: 0, throttle: 1, brake: 0, gear: 1, speed: 3, slip: 0 }, 1 / 60);
    audio.setMode("walk");
    audio.rolling({ gain: 0.002, cutoffHz: 850 });
    expect(targets().every(Number.isFinite)).toBe(true);
  });
});
