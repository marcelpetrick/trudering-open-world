// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Car sound logic per frame: shift events, rev blips, overrun crackle, brake squeal with an
 * ABS pulse, tyre skid, wind and reverse whine. Pure; webAudio.ts plays the result.
 */
import {
  CRANK_SECONDS,
  engineLevel,
  engineVoice,
  ignitionRpm,
  starterLevel,
  type EngineSpec,
  type EngineVoice,
} from "./engine";
import { finite } from "./finite";
import type { RoadSurface } from "../roads/height";
import type { Random } from "./random";

/**
 * What the car tells the sound each frame. speed is signed in m/s (negative in reverse);
 * gear is -1 (reverse), 0 (neutral) or 1..6; throttle is the pedal, -1..1 (its size is the
 * load, so the reverse pedal counts too); brake is 0..1; slip is the
 * sideways sliding, 0 (full grip) to 1 (sliding sideways as fast as rolling).
 */
export interface AudioCarState {
  readonly rpm: number;
  readonly throttle: number;
  readonly brake: number;
  readonly gear: number;
  readonly speed: number;
  readonly slip: number;
  readonly brakeSlip?: number | undefined;
  readonly surface?: RoadSurface | undefined;
}

export type ShiftEvent = "up" | "down" | "reverse" | "neutral";

/** What the sound remembers between frames. Times are in seconds. */
export interface CarSoundMemory {
  readonly speed: number;
  readonly gear: number;
  /** Time left of the downshift blip. */
  readonly blip: number;
  /** Time left of the upshift throttle cut. */
  readonly cut: number;
  /** Time since the throttle was lifted. */
  readonly overrun: number;
  /** Time since the key turned (negative during the door delay). */
  readonly engineTime: number;
  readonly running: boolean;
}

export interface CarSoundFrame {
  readonly memory: CarSoundMemory;
  readonly event: ShiftEvent | undefined;
  readonly rpm: number;
  readonly load: number;
  readonly voice: EngineVoice;
  readonly engineLevel: number;
  readonly starter: number;
  readonly brake: BrakeSound;
  readonly skid: number;
  readonly tyres: TyreSound;
  readonly wind: Wind;
  readonly whine: Whine;
  /** Offsets of overrun pops within this frame, in seconds. */
  readonly crackles: number[];
}

export interface BrakeSound {
  readonly squealGain: number;
  readonly squealHz: number;
  readonly absDepth: number;
}

interface TyreSound {
  readonly gain: number;
  readonly cutoffHz: number;
  readonly toneHz: number;
}

const TYRE_SURFACES = {
  carriageway: { gain: 0.044, cutoffHz: 850, toneHz: 1050 },
  sidewalk: { gain: 0.068, cutoffHz: 540, toneHz: 780 },
  other: { gain: 0.092, cutoffHz: 320, toneHz: 550 },
} satisfies Record<RoadSurface, TyreSound>;

export type ImpactSound = "crash" | "glass" | "debris";

const IMPACT_SOUNDS = {
  crash: { gain: 0.65, hz: 180, pitchRise: 180, decay: 0.1, tail: 0.2 },
  glass: { gain: 0.22, hz: 4200, pitchRise: 2200, decay: 0.08, tail: 0.16 },
  debris: { gain: 0.38, hz: 1100, pitchRise: 750, decay: 0.08, tail: 0.2 },
};

/** Share 0..1 of the full impact voice at `speed` m/s: full from 30 m/s. */
export function impactLevel(speed: number): number {
  return clamp(finite(speed) / 30, 0, 1);
}

export function impactVoice(sound: ImpactSound, speed: number) {
  const share = impactLevel(speed);
  const { gain, hz, pitchRise, decay, tail } = IMPACT_SOUNDS[sound];
  return { gain: gain * share, hz: hz + pitchRise * share, decay: decay + tail * share };
}

export interface Wind {
  readonly gain: number;
  readonly cutoffHz: number;
}

export interface Whine {
  readonly hz: number;
  readonly gain: number;
}

/** The brakes squeal only above 30 km/h (REQ-019), in m/s; the squeal fades in over 3 m/s. */
export const SQUEAL_SPEED = 30 / 3.6;
const SQUEAL_FADE = 3;
/** 200 km/h in m/s: the wind is loudest here. */
export const TOP_SPEED = 200 / 3.6;
export const SHIFT_CUT_SECONDS = 0.18;
export const BLIP_SECONDS = 0.25;
export const BLIP_RPM = 900;
/** Strongest braking of the car in m/s², if the car does not say. */
export const DEFAULT_BRAKE_DECEL = 9;
/** Squeal starts and is full at these fractions of the strongest braking; ABS pulses from ABS_FROM. */
const SQUEAL_START = 0.45;
const SQUEAL_FULL = 0.9;
const ABS_FROM = 0.8;
/** The door closes this long before the key turns, in seconds. */
export const START_DELAY = 0.35;
const CRACKLE_RPM = 2500;
const CRACKLE_FULL_RPM = 3000;
const CRACKLE_SECONDS = 2.5;
const CRACKLE_RATE = 18;
/** Below this throttle the engine is on the overrun. */
const LIFTED = 0.05;
const BLIP_LOAD = 0.7;
/** Teeth on the straight-cut reverse gear: its whine is this order of the engine. */
const REVERSE_TEETH = 17;

export const QUIET: CarSoundMemory = {
  speed: 0,
  gear: 0,
  blip: 0,
  cut: 0,
  overrun: CRACKLE_SECONDS,
  engineTime: 0,
  running: false,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function shiftEvent(previous: number, next: number): ShiftEvent | undefined {
  if (previous === next) return undefined;
  if (next < 0) return "reverse";
  if (next === 0) return "neutral";
  return next > previous ? "up" : "down";
}

/**
 * Squeal from the braking deceleration (m/s²) and speed (m/s), relative to the car's
 * strongest braking, above 30 km/h only; ABS pulses when the braking is hard.
 */
export function brakeSound(
  decel: number,
  speed: number,
  maxDecel = DEFAULT_BRAKE_DECEL,
): BrakeSound {
  const share = decel / maxDecel;
  const level =
    clamp((share - SQUEAL_START) / (SQUEAL_FULL - SQUEAL_START), 0, 1) *
    clamp((speed - SQUEAL_SPEED) / SQUEAL_FADE, 0, 1);
  return {
    squealGain: 0.12 * level,
    squealHz: 2600 + 900 * level,
    absDepth: share >= ABS_FROM && speed > 3 ? 1 : 0,
  };
}

export function skidGain(slip: number, speed: number): number {
  return 0.3 * clamp((slip - 0.15) / 0.35, 0, 1) * clamp(speed / 2, 0, 1);
}

export function wind(speed: number): Wind {
  const f = clamp(speed / TOP_SPEED, 0, 1);
  return { gain: 0.25 * f * f, cutoffHz: 300 + 2700 * f };
}

export function reverseWhine(gear: number, rpm: number, speed: number): Whine {
  return {
    hz: (rpm / 60) * REVERSE_TEETH,
    gain: gear < 0 ? 0.06 * clamp(speed / 2, 0, 1) : 0,
  };
}

/** Overrun pops per second: only off the throttle above 2500 rpm, fading 2.5 s after lift-off. */
export function crackleRate(rpm: number, load: number, overrun: number): number {
  if (load >= LIFTED || rpm <= CRACKLE_RPM) return 0;
  const high = Math.min(1, (rpm - CRACKLE_RPM) / CRACKLE_FULL_RPM);
  return CRACKLE_RATE * high * Math.max(0, 1 - overrun / CRACKLE_SECONDS);
}

/** floor(rate · dt + u) events at random offsets within dt. */
export function scatter(rate: number, dt: number, random: Random): number[] {
  const count = Math.floor(rate * dt + random());
  return Array.from({ length: count }, () => random() * dt);
}

export function startEngine(memory: CarSoundMemory): CarSoundMemory {
  return { ...memory, running: true, engineTime: -START_DELAY };
}

export function stopEngine(memory: CarSoundMemory): CarSoundMemory {
  return { ...memory, running: false };
}

/** The state with every number made finite: 0, and the last gear for a bad gear. */
function cleanState(state: AudioCarState, lastGear: number): AudioCarState {
  return {
    rpm: finite(state.rpm),
    throttle: finite(state.throttle),
    brake: finite(state.brake),
    gear: finite(state.gear, lastGear),
    speed: finite(state.speed),
    slip: finite(state.slip),
    brakeSlip: state.brakeSlip === undefined ? undefined : finite(state.brakeSlip),
    surface: state.surface,
  };
}

/**
 * One frame of car sound. dt is the frame time in seconds; a frame of 0 s changes no levels.
 * A bad dt (NaN, infinite, negative) counts as 0 and a bad number in the state as 0, so
 * the output is always finite. maxBrakeDecel is the car's strongest braking in m/s².
 * No shift is named while the door closes and the engine starts, so the first frame in the
 * car only takes over the gear.
 */
export function stepCarSound(
  memory: CarSoundMemory,
  rawState: AudioCarState,
  rawDt: number,
  spec: EngineSpec,
  random: Random,
  maxBrakeDecel = DEFAULT_BRAKE_DECEL,
): CarSoundFrame {
  const dt = rawDt > 0 && Number.isFinite(rawDt) ? rawDt : 0;
  const state = cleanState(rawState, memory.gear);
  const event = memory.engineTime < 0 ? undefined : shiftEvent(memory.gear, state.gear);
  const blip = event === "down" ? BLIP_SECONDS : Math.max(0, memory.blip - dt);
  const cut = event === "up" ? SHIFT_CUT_SECONDS : Math.max(0, memory.cut - dt);
  const throttle = clamp(Math.abs(state.throttle), 0, 1);
  const load = cut > 0 ? 0 : blip > 0 ? Math.max(throttle, BLIP_LOAD) : throttle;
  const engineTime = memory.engineTime + dt;
  const blipRpm = BLIP_RPM * Math.sin((Math.PI * blip) / BLIP_SECONDS);
  const start = ignitionRpm(engineTime, spec.idleRpm);
  // The starter alone turns the engine until it catches.
  const driven = engineTime < CRANK_SECONDS ? start : Math.max(state.rpm + blipRpm, start);
  const rpm = memory.running ? Math.min(driven, spec.redlineRpm) : 0;
  const overrun = load < LIFTED ? memory.overrun + dt : 0;
  const speed = Math.abs(state.speed);
  const decel = dt > 0 && state.brake > 0 ? Math.max(0, (Math.abs(memory.speed) - speed) / dt) : 0;
  const tyre = TYRE_SURFACES[state.surface ?? "carriageway"];
  const brakeLoad = state.brake > 0 ? (state.brakeSlip ?? decel / maxBrakeDecel) : 0;
  return {
    memory: {
      speed: state.speed,
      gear: state.gear,
      blip,
      cut,
      overrun,
      engineTime,
      running: memory.running,
    },
    event,
    rpm,
    load,
    voice: engineVoice(rpm, load, spec),
    engineLevel: memory.running ? engineLevel(engineTime) : 0,
    starter: memory.running ? starterLevel(engineTime) : 0,
    brake: brakeSound(brakeLoad * maxBrakeDecel, speed, maxBrakeDecel),
    tyres: { ...tyre, gain: tyre.gain * clamp(speed / 40, 0, 1) },
    skid: skidGain(state.slip, speed),
    wind: wind(speed),
    whine: reverseWhine(state.gear, rpm, speed),
    crackles: scatter(crackleRate(rpm, load, overrun), dt, random),
  };
}
