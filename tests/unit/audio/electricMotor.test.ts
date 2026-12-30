// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-042: the electric motor of the taxi, by its numbers and as rendered samples.
import { describe, expect, it } from "vitest";
import { createElectricMotor, motorVoice } from "../../../src/audio/electricMotor";
import { fakeContext } from "./fakeContext";

describe("the voice of the motor", () => {
  it("whines higher with the speed of the car, in both directions, in three steps", () => {
    expect(motorVoice(10, 1).whineHz).toEqual([900, 1350, 1800]);
    expect(motorVoice(-10, 1)).toEqual(motorVoice(10, 1));
    expect(motorVoice(Number.NaN, Number.NaN)).toEqual(motorVoice(0, 0));
  });

  it("is louder when it pulls, silent when it stands, and the road drowns it at speed", () => {
    const whine = (speed: number, load: number) => motorVoice(speed, load).whineGain;
    expect(whine(0, 1)).toBe(0);
    expect(whine(2, 1)).toBeCloseTo(0.5 * 0.075 * (1 / (1 + 0.08 ** 2)), 9);
    expect(whine(10, 0) / whine(10, 1)).toBeCloseTo(0.3, 9);
    expect(whine(10, -1)).toBe(whine(10, 1));
    expect(whine(25, 1)).toBeCloseTo(0.075 / 2, 9);
    expect(whine(50, 1)).toBeLessThan(whine(25, 1));
  });

  it("hums a warning up to 20 km/h, and no more from 30 km/h on", () => {
    const hum = (kmh: number) => motorVoice(kmh / 3.6, 0).humGain;
    expect([hum(0), hum(20)]).toEqual([0.035, 0.035]);
    expect(hum(25)).toBeCloseTo(0.0175, 9);
    expect([hum(30), hum(90)]).toEqual([0, 0]);
    expect(motorVoice(0, 0).humHz).toEqual([220, 330]);
    expect(motorVoice(5, 0).humHz[0]).toBeCloseTo(264, 9);
  });
});

describe("the motor in the audio graph", () => {
  it("holds five tones while it sounds, and frees them after its fade", () => {
    const { ctx, created } = fakeContext({ follows: true });
    const motor = createElectricMotor(ctx, {} as AudioNode);
    const tones = () => created.filter(({ start }) => start.mock.calls.length > 0);
    motor.stop();
    expect([motor.playing, created]).toEqual([false, []]);
    motor.play(5, 1);
    motor.play(10, 1);
    expect(motor.playing).toBe(true);
    expect(tones().map(({ frequency }) => frequency.value)).toEqual([
      ...motorVoice(10, 1).whineHz,
      ...motorVoice(10, 1).humHz,
    ]);
    // On the scale of the engine loops (REQ-104): there the red car has 0.79 at this load.
    expect(motor.loudness).toBeCloseTo(0.45, 2);
    motor.stop(0.05);
    expect([motor.playing, motor.loudness]).toEqual([false, 0]);
    expect(tones().map(({ stop }) => stop.mock.calls)).toEqual(Array(5).fill([[1.4]]));
    // The first node is the way out.
    expect(created[0]?.gain.value).toBe(0);
    tones()[3]?.onended?.();
    expect(created[0]?.disconnect).toHaveBeenCalledOnce();
    motor.play(5, 1);
    expect(tones()).toHaveLength(10);
  });
});
