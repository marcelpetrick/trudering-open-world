// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { SILENT, driveCurve, harmonics, hitEnvelope, whiteNoise } from "../../../src/audio/buffers";
import { createRandom } from "../../../src/audio/random";

describe("whiteNoise", () => {
  it("maps the random source to -1..1", () => {
    let i = 0;
    const values = [0, 0.5, 0.75];
    const noise = whiteNoise(3, () => values[i++] ?? 0);
    expect(Array.from(noise)).toEqual([-1, 0, 0.5]);
  });
  it("has the requested length and a mean near zero", () => {
    const noise = whiteNoise(20000, createRandom(5));
    expect(noise).toHaveLength(20000);
    expect(noise.reduce((sum, v) => sum + v, 0) / noise.length).toBeCloseTo(0, 1);
  });
});

describe("harmonics", () => {
  it("is a sine series (real part zero, no DC)", () => {
    const wave = harmonics("growl", 8);
    expect(wave.real).toHaveLength(9);
    expect(Array.from(wave.real).every((v) => v === 0)).toBe(true);
    expect(wave.imag[0]).toBe(0);
    expect(wave.imag[1]).toBe(1);
  });
  it("keeps strong odd harmonics in the growl", () => {
    const wave = harmonics("growl", 8);
    expect(wave.imag[2]).toBeCloseTo(0.25, 6);
    expect(wave.imag[3]).toBeCloseTo(3 ** -0.7, 6);
  });
  it("rolls off fast in the light voice", () => {
    const wave = harmonics("light", 8);
    expect(wave.imag[2]).toBeCloseTo(2 ** -1.6, 6);
    expect(wave.imag[3]).toBeCloseTo(3 ** -1.6, 6);
  });
  it("has 32 harmonics by default", () => {
    expect(harmonics("light").imag).toHaveLength(33);
  });
});

describe("driveCurve", () => {
  it("is an odd soft clip from -1 to 1", () => {
    const curve = driveCurve(5, 2.5);
    expect(curve[0]).toBeCloseTo(-1, 10);
    expect(curve[2]).toBeCloseTo(0, 10);
    expect(curve[4]).toBeCloseTo(1, 10);
    expect(curve[3]).toBeCloseTo(Math.tanh(1.25) / Math.tanh(2.5), 6);
  });
  it("has 1024 points by default", () => {
    expect(driveCurve()).toHaveLength(1024);
  });
});

describe("hitEnvelope", () => {
  it("rises from silence to the peak and decays back", () => {
    expect(SILENT).toBe(0.0001);
    expect(hitEnvelope(0.5, 0.002, 0.1)).toEqual([
      [0, 0.0001],
      [0.002, 0.5],
      [0.002 + 0.1, 0.0001],
    ]);
  });
  it("never peaks below the silent floor", () => {
    expect(hitEnvelope(0, 0.01, 0.1)[1]).toEqual([0.01, 0.0001]);
  });
});
