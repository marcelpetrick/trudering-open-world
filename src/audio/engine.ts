// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Engine voice: turns rpm and load (throttle) into synth parameters. Pure; the Web Audio
 * glue (webAudio.ts) maps the numbers onto oscillators, filters and gains.
 */

/** REQ-042: each kind has recordings of its own (engineKinds.ts); the electric motor is made in code. */
export type RecordedKind = "compact" | "small" | "sports" | "diesel" | "bus";
export type EngineKind = RecordedKind | "electric";

/** Which engine a vehicle has, and how it differs from the recorded one. */
export interface EngineTimbre {
  /** "compact", the engine of the red car, without it. */
  readonly kind?: EngineKind;
  /** Multiples of the recorded pitch and brightness. */
  readonly pitch: number;
  readonly bright: number;
  /** Depth of the flutter, 0 to 1. */
  readonly rough: number;
  /** The speed of the gear lever sound. */
  readonly lever: number;
  /** A multiple of the usual level; 1 without it. */
  readonly level?: number;
}

/** What the sound needs to know about an engine. rpm values are crank turns per minute. */
export interface EngineSpec {
  readonly idleRpm: number;
  readonly redlineRpm: number;
  readonly cylinders: number;
  /** Without it the number of cylinders decides. */
  readonly timbre?: EngineTimbre;
}

export const DEFAULT_ENGINE: EngineSpec = { idleRpm: 850, redlineRpm: 6500, cylinders: 4 };

/** The limiter starts to bounce this far below the redline, in rpm. */
const LIMITER_BAND = 200;
/** The starter turns the engine this long before it catches, in seconds. */
export const CRANK_SECONDS = 0.6;
const CRANK_RPM = 300;
/** Time from catching to the top of the start flare, in seconds. */
const FLARE_SECONDS = 0.25;
/** Height of the start flare above idle, as a fraction of idle. */
const FLARE = 0.9;
/** Engine level while the starter turns it. */
const CRANK_LEVEL = 0.3;

export interface EngineVoice {
  /** Firing frequency: the main pitch of the engine, in Hz. */
  readonly fundamentalHz: number;
  /** Half the firing frequency: the uneven crank rumble, in Hz. */
  readonly rumbleHz: number;
  /** Gain of the bright, odd-harmonic voice heard under load. */
  readonly growlGain: number;
  /** Gain of the soft voice heard off the throttle. */
  readonly lightGain: number;
  readonly rumbleGain: number;
  /** Centre of the band-pass on the intake noise, in Hz. */
  readonly intakeHz: number;
  readonly intakeGain: number;
  /** Cut-off of the low-pass on the exhaust noise, in Hz. */
  readonly exhaustCutoffHz: number;
  readonly exhaustGain: number;
  /** Gain into the soft clipper: more load, more grit. */
  readonly drive: number;
  /** Depth of the slow idle pitch wobble, in cents. */
  readonly wobbleCents: number;
  /** Depth of the rev-limiter bounce, 0..1. */
  readonly limiterDepth: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** A four-stroke cylinder fires once every two crank turns. */
export function firingHz(rpm: number, cylinders: number): number {
  return (Math.max(rpm, 0) / 60) * (cylinders / 2);
}

/** 0 at idle, 1 at the redline. */
export function rpmFraction(rpm: number, spec: EngineSpec): number {
  return clamp((rpm - spec.idleRpm) / (spec.redlineRpm - spec.idleRpm), 0, 1);
}

export function engineVoice(rpm: number, load: number, spec: EngineSpec): EngineVoice {
  const r = rpmFraction(rpm, spec);
  const l = clamp(load, 0, 1);
  const fundamentalHz = firingHz(rpm, spec.cylinders);
  const idle = (1 - r) ** 4;
  return {
    fundamentalHz,
    rumbleHz: fundamentalHz / 2,
    growlGain: 0.3 * l * (0.5 + 0.5 * r),
    lightGain: 0.2 * (1 - l) * (0.5 + 0.5 * r),
    rumbleGain: 0.25 * (1 - 0.6 * r) * (0.6 + 0.4 * l),
    intakeHz: 400 + 3 * fundamentalHz,
    intakeGain: 0.025 + 0.18 * l * (0.25 + 0.75 * r),
    exhaustCutoffHz: 150 + 4 * fundamentalHz + 600 * l,
    exhaustGain: 0.035 + 0.075 * idle + 0.12 * l,
    drive: 1 + 3 * l,
    wobbleCents: 12 * idle,
    limiterDepth: l > 0 ? clamp((rpm - spec.redlineRpm + LIMITER_BAND) / LIMITER_BAND, 0, 1) : 0,
  };
}

/** Engine speed during a start, t seconds after the key turns: crank, catch, flare, idle. */
export function ignitionRpm(t: number, idleRpm: number): number {
  if (t < 0) return 0;
  if (t < CRANK_SECONDS) return CRANK_RPM;
  const x = (t - CRANK_SECONDS) / FLARE_SECONDS;
  return idleRpm * (1 + FLARE * x * Math.exp(1 - x));
}

/** 1 while the starter motor turns, else 0. */
export function starterLevel(t: number): number {
  return t >= 0 && t < CRANK_SECONDS ? 1 : 0;
}

/** Level of the engine voice t seconds after the key turns. */
export function engineLevel(t: number): number {
  if (t < 0) return 0;
  return t < CRANK_SECONDS ? CRANK_LEVEL : 1;
}
