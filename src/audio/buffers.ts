// SPDX-License-Identifier: GPL-3.0-or-later
/** Sample data and envelopes for the synth: noise, harmonic tables and the soft clipper. Pure. */
import type { Random } from "./random";

/** Exponential ramps cannot reach 0, so envelopes start and end at this level. */
export const SILENT = 0.0001;

export function whiteNoise(length: number, random: Random): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i++) samples[i] = 2 * random() - 1;
  return samples;
}

/**
 * Sine-series coefficients for a PeriodicWave. "growl" keeps strong odd harmonics (a
 * rasping, loaded engine); "light" rolls off fast (an engine off the throttle).
 */
export function harmonics(
  kind: "growl" | "light",
  count = 32,
): { real: Float32Array<ArrayBuffer>; imag: Float32Array<ArrayBuffer> } {
  const real = new Float32Array(count + 1);
  const imag = new Float32Array(count + 1);
  for (let n = 1; n <= count; n++) {
    if (kind === "light") imag[n] = n ** -1.6;
    else imag[n] = n % 2 === 1 ? n ** -0.7 : 0.5 / n;
  }
  return { real, imag };
}

/** Soft-clip curve tanh(k·x) / tanh(k) over x in -1..1, for a WaveShaperNode. */
export function driveCurve(points = 1024, k = 2.5): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const x = (2 * i) / (points - 1) - 1;
    curve[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return curve;
}

/** Time and level points of a percussive hit, for exponential ramps on a gain. */
type Point = [time: number, level: number];

export function hitEnvelope(peak: number, attack: number, decay: number): [Point, Point, Point] {
  return [
    [0, SILENT],
    [attack, Math.max(peak, SILENT)],
    [attack + decay, SILENT],
  ];
}
