// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Web Audio glue: builds the node graph and plays what the pure modules compute
 * (engine.ts, car.ts, footsteps.ts). It uses only built-in nodes, so the same graph renders
 * in an OfflineAudioContext. The police siren (siren.ts), the crows (crows.ts), the car's engine, gear
 * lever and handbrake (carSounds.ts) and the line of the driver who smokes (smokeLine.ts) are
 * recordings; every other sound is synthesised here, and these too until their files are there. The
 * sounds that not every game needs load after the start (lateSounds.ts).
 */
import { SILENT, driveCurve, harmonics, whiteNoise } from "./buffers";
import {
  QUIET,
  impactVoice,
  startEngine,
  stepCarSound,
  stopEngine,
  type AudioCarState,
} from "./car";
import { createEngineLoops, createLeverSounds, loopMix, type CarRecordings } from "./carSounds";
import { crashSound } from "./crash";
import { createCrowSounds, type CrowRecordings } from "./crows";
import { createSqueal, skidShare } from "./drift";
import { DEFAULT_ENGINE, type EngineSpec } from "./engine";
import { engineKind, timbreOf } from "./engineKinds";
import {
  createGameAudio,
  type AudioApi,
  type AudioMode,
  type AudioProbe,
  type GameAudio,
  type StartedAudio,
} from "./facade";
import { createLater } from "../guard/later";
import { boingRecipe } from "./boing";
import { stepRecipe, type Surface } from "./footsteps";
import type { PressedHorn } from "./lateSounds";
import { createOneShots } from "./oneShots";
import { createPropeller } from "./propeller";
import { createRandom } from "./random";
import type { Recording } from "./recording";
import { createSiren, type SirenRecording } from "./siren";
import { createTrackRattle } from "./tracks";
import {
  MASTER_VOLUME,
  initialMuted,
  isMuteToggle,
  readStoredMute,
  storeMute,
  volumeFromSearch,
} from "./settings";

export interface AudioOptions {
  /** Master volume 0..1. */
  readonly volume?: number;
  /** Seed of the random variation (footsteps, pops, noise). */
  readonly seed?: number;
  readonly engine?: EngineSpec;
  /** Strongest braking of the car in m/s²; squeal and ABS scale with it. */
  readonly brakeDecel?: number;
  /** The recorded police siren (REQ-051); without it the generated one plays. */
  readonly siren?: SirenRecording;
  /** The recorded engine and levers (REQ-042); without them the generated sounds play. */
  readonly car?: CarRecordings;
  /** How long a gear shift of the first car closes the throttle, in seconds. */
  readonly shiftSeconds?: number;
  /** The recorded crows (REQ-070); without them a generated caw plays. */
  readonly crows?: CrowRecordings;
  /** The words of the driver who smokes (REQ-088); without them they talk without words. */
  readonly smokeLine?: Recording;
  /** Hears that the horns of the traffic (REQ-078) or the later sounds (REQ-086) did not load. */
  readonly warn?: (error: unknown) => void;
}

/** Time constant of parameter changes, in seconds. */
const SMOOTH = 0.03;
const PITCH_SMOOTH = 0.04;
/** The engine spins down with this time constant after the key is off, in seconds. */
const SPIN_DOWN = 0.35;
/** The generated engine: under load as loud as the recorded one. */
const SYNTH_LEVEL = 0.24;
/** The turbo lets off its air at a gear change with more gas than this. */
const PULLS = 0.5;
const NOISE_SECONDS = 2;
/** Corner of the low-pass that rounds the edges of the square pulse LFOs (no clicks), in Hz. */
const LFO_EDGE_HZ = 90;
/** The context is suspended this long after the output fades to silence, in milliseconds. */
const SUSPEND_AFTER_MS = 150;
/** The door closes this long after the engine stops, in seconds. */
const DOOR_AFTER_STOP = 0.3;
/**
 * A shout (REQ-031): a buzzing voice through two vowel formants ("a"), its pitch rising and
 * falling like "Hey!", held this long, in seconds.
 */
const SHOUT_FORMANTS = [800, 1200] as const;
const SHOUT_SECONDS = 0.38;
const SHOUT_LEVEL = 0.35;

export function createAudio(
  ctx: BaseAudioContext,
  options: AudioOptions = {},
): AudioApi & { probe(): AudioProbe } {
  const volume = options.volume ?? MASTER_VOLUME;
  let spec = options.engine ?? DEFAULT_ENGINE;
  let brakeDecel = options.brakeDecel;
  let shiftSeconds = options.shiftSeconds;
  const random = createRandom(options.seed ?? 1);
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * NOISE_SECONDS), ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, random), 0);

  const now = () => ctx.currentTime;
  // A NaN or infinite value would make setTargetAtTime throw; skip it and keep the last value.
  const set = (param: AudioParam, value: number, smooth = SMOOTH) => {
    if (Number.isFinite(value)) param.setTargetAtTime(value, now(), smooth);
  };
  const gain = (value: number, to: AudioNode) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  /** A gain that feeds a modulation signal into an AudioParam. */
  const depth = (value: number, to: AudioParam) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  const filter = (type: BiquadFilterType, hz: number, q: number, to: AudioNode) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    node.connect(to);
    return node;
  };
  const oscillator = (type: OscillatorType, hz: number, to: AudioNode) => {
    const node = ctx.createOscillator();
    node.type = type;
    node.frequency.value = hz;
    node.connect(to);
    node.start();
    return node;
  };
  const wave = (kind: "growl" | "light", to: AudioNode) => {
    const node = ctx.createOscillator();
    const { real, imag } = harmonics(kind);
    node.setPeriodicWave(ctx.createPeriodicWave(real, imag));
    node.connect(to);
    node.start();
    return node;
  };
  const noiseLoop = (offset: number, to: AudioNode) => {
    const node = ctx.createBufferSource();
    node.buffer = noise;
    node.loop = true;
    node.connect(to);
    node.start(0, offset);
    return node;
  };

  // Output: master volume, then a fast compressor as a safety limiter against clipping.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  limiter.connect(ctx.destination);
  // Cut sub-bass that small speakers cannot play; it would only use up headroom.
  const master = gain(volume, filter("highpass", 30, 0.7, limiter));

  // Engine: two harmonic voices and a crank rumble into a soft clipper, plus intake and
  // exhaust noise. A square LFO cuts the level for the rev-limiter bounce.
  // A presence lift near 300 Hz keeps a low idle audible on laptop and phone speakers.
  // REQ-067: the engine and the wind go back while a crowd cheers.
  const ducked = gain(1, master);
  const presence = filter("peaking", 300, 0.8, ducked);
  presence.gain.value = 6;
  const engineOut = gain(0, presence);
  const limiterMod = gain(1, engineOut);
  const limiterDepth = depth(0, limiterMod.gain);
  // The square wave goes through a low-pass so the gain bounces without clicking at the edges.
  oscillator("square", 16, filter("lowpass", LFO_EDGE_HZ, 0.7, limiterDepth));
  // The generated engine; the recorded one joins behind it, at the limiter.
  // Under load it is as loud as the recording, so the engine does not jump in volume when that
  // arrives while the car pulls.
  const synth = gain(SYNTH_LEVEL, limiterMod);
  const post = gain(0.45, synth);
  const shaper = ctx.createWaveShaper();
  shaper.curve = driveCurve();
  shaper.oversample = "2x";
  shaper.connect(post);
  const drive = gain(1, shaper);
  const growlGain = gain(0, drive);
  const lightGain = gain(0, drive);
  const rumbleGain = gain(0, drive);
  const growl = wave("growl", growlGain);
  const light = wave("light", lightGain);
  const rumble = oscillator("triangle", 0, rumbleGain);
  // Idle wobble: two slow LFOs detune all three voices by up to wobbleCents.
  const wobble = depth(0, growl.detune);
  wobble.connect(light.detune);
  wobble.connect(rumble.detune);
  oscillator("sine", 2.3, wobble);
  oscillator("sine", 0.7, wobble);
  // Intake roar: band-passed noise that follows the rpm.
  const intakeGain = gain(0, synth);
  const intake = filter("bandpass", 500, 1.5, intakeGain);
  noiseLoop(0, intake);
  // Exhaust: low-passed noise, pulsed by the crank rumble so it chuffs with each firing.
  const exhaustGain = gain(0, drive);
  const exhaustPulse = gain(0.6, exhaustGain);
  rumble.connect(depth(0.4, exhaustPulse.gain));
  const exhaust = filter("lowpass", 300, 0.7, exhaustPulse);
  noiseLoop(0.5, exhaust);

  // Starter motor: a chugging, low-passed saw.
  const starterGain = gain(0, master);
  const starterChug = gain(0.5, filter("lowpass", 900, 0.8, starterGain));
  oscillator("square", 9, depth(0.5, starterChug.gain));
  oscillator("sawtooth", 120, starterChug);

  // Brakes: a squealing tone with vibrato, and a low chatter; a square LFO pulses both (ABS).
  const absMod = gain(1, master);
  const absDepth = depth(0, absMod.gain);
  oscillator("square", 12, filter("lowpass", LFO_EDGE_HZ, 0.7, absDepth));
  const squealGain = gain(0, absMod);
  const squeal = oscillator("sine", 2600, squealGain);
  oscillator("sine", 6, depth(25, squeal.frequency));
  const chatterGain = gain(0, absMod);
  noiseLoop(0.8, filter("bandpass", 120, 2, chatterGain));

  // Tyre skid: band-passed noise plus a wavering squeal tone.
  const skidNoise = gain(0, master);
  const skidFilter = filter("bandpass", 1100, 3, skidNoise);
  noiseLoop(1.0, skidFilter);
  const tyreGain = gain(0, master);
  const tyreFilter = filter("lowpass", 850, 0.7, tyreGain);
  noiseLoop(1.2, tyreFilter);
  const skidTone = gain(0, master);
  const skidOsc = oscillator("sine", 900, skidTone);
  oscillator("sine", 7, depth(40, skidOsc.frequency));

  // Wind: low-passed noise that opens up with speed.
  const windGain = gain(0, ducked);
  const windFilter = filter("lowpass", 300, 0.5, windGain);
  noiseLoop(1.5, windFilter);

  // Reverse gear whine.
  const whineGain = gain(0, master);
  const whine = oscillator("sine", 0, whineGain);

  // Bumper scrape (REQ-038): a grinding noise band, roughened by a fast flutter, and a
  // resonant metal ring; their pitch and level follow the speed (scrapeVoice).
  const scrapeGain = gain(0, master);
  const scrapeGrit = gain(0.7, scrapeGain);
  oscillator("square", 31, filter("lowpass", LFO_EDGE_HZ * 2, 0.7, depth(0.3, scrapeGrit.gain)));
  const scrapeGrind = filter("bandpass", 1800, 1.4, scrapeGrit);
  noiseLoop(0.2, scrapeGrind);
  const ringGain = gain(0, master);
  const ring = filter("bandpass", 3300, 22, ringGain);
  noiseLoop(1.1, ring);

  const shots = createOneShots(ctx, master, noise, random);
  const { hit, burst, thump } = shots;

  const door = (at: number) => {
    burst(at, "lowpass", 180, 0.7, 0.6, 0.005, 0.25);
    thump(at, 55, 38, 0.5, 0.2);
    burst(at + 0.04, "bandpass", 3500, 2, 0.12, 0.001, 0.025);
  };
  /** A house door (REQ-065): the handle, a short creak of the hinge, and the door meets its stop. */
  const houseDoor = (at: number) => {
    burst(at, "bandpass", 2600, 3, 0.22, 0.001, 0.03);
    burst(at + 0.07, "bandpass", 1900, 3, 0.16, 0.001, 0.025);
    burst(at + 0.12, "bandpass", 620, 9, 0.2, 0.05, 0.16);
    burst(at + 0.3, "lowpass", 260, 0.8, 0.4, 0.004, 0.12);
    thump(at + 0.3, 82, 50, 0.32, 0.12);
  };
  /** The generated handbrake: the clicks of its ratchet. */
  const ratchet = (at: number) => {
    for (const delay of [0, 0.045, 0.085, 0.13]) {
      burst(at + delay, "highpass", 2800, 0.7, 0.16, 0.001, 0.018);
    }
  };
  const clutch = (at: number, reverse: boolean) => {
    burst(at, "lowpass", 220, 0.8, 0.35, 0.004, 0.09);
    thump(at, 70, 45, 0.3, 0.08);
    if (reverse) burst(at + 0.02, "bandpass", 1800, 4, 0.1, 0.002, 0.12);
    else burst(at + 0.03, "highpass", 2500, 0.7, 0.05, 0.001, 0.02);
  };
  /** A person's shout: a voice-like burst whose pitch varies a little from shout to shout. */
  const shout = (at: number, level: number) => {
    const envelope = gain(0, master);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(SHOUT_LEVEL * level, at + 0.03);
    envelope.gain.setValueAtTime(SHOUT_LEVEL * level, at + SHOUT_SECONDS * 0.6);
    envelope.gain.linearRampToValueAtTime(0, at + SHOUT_SECONDS);
    const pitch = 190 + 120 * random();
    const voice = ctx.createOscillator();
    voice.type = "sawtooth";
    voice.frequency.setValueAtTime(pitch, at);
    voice.frequency.linearRampToValueAtTime(pitch * 1.35, at + SHOUT_SECONDS * 0.3);
    voice.frequency.linearRampToValueAtTime(pitch * 0.8, at + SHOUT_SECONDS);
    for (const hz of SHOUT_FORMANTS) voice.connect(filter("bandpass", hz, 6, envelope));
    voice.start(at);
    voice.stop(at + SHOUT_SECONDS + 0.02);
    voice.onended = () => envelope.disconnect();
  };
  /** The pogo spring (REQ-047): a tone that glides up and wobbles as it fades, and a soft thump. */
  const boing = (at: number, height: number) => {
    const recipe = boingRecipe(height, random);
    const envelope = gain(SILENT, master);
    const tone = ctx.createOscillator();
    tone.type = "triangle";
    tone.frequency.setValueAtTime(recipe.startHz, at);
    tone.frequency.exponentialRampToValueAtTime(recipe.endHz, at + recipe.glide);
    const wobble = ctx.createOscillator();
    wobble.frequency.value = recipe.wobbleHz;
    const wobbleDepth = depth(recipe.wobbleDepth, tone.frequency);
    wobble.connect(wobbleDepth);
    tone.connect(envelope);
    const end = hit(envelope.gain, at, recipe.gain, 0.004, recipe.decay) + 0.02;
    for (const source of [tone, wobble]) {
      source.start(at);
      source.stop(end);
    }
    tone.onended = () => {
      envelope.disconnect();
      wobbleDepth.disconnect();
    };
    thump(at, 95, 55, 0.6 * recipe.gain, 0.07);
  };
  const pop = (at: number) => {
    burst(at, "bandpass", 900 + random() * 900, 1, 0.25 + 0.35 * random(), 0.002, 0.03);
    thump(at, 90, 60, 0.2, 0.04);
  };

  let mode: AudioMode = "walk";
  /** The tyres of the bicycle are heard. */
  let rolls = false;
  let memory = QUIET;
  // Its own voice, so it also sounds on foot (REQ-051).
  options.siren?.decode(ctx);
  const siren = createSiren(ctx, master, options.siren);
  // REQ-057: it makes its nodes on the first flight.
  const propeller = createPropeller(ctx, master);
  // REQ-058: it makes its nodes when the tank first moves.
  const rattle = createTrackRattle(ctx, master, noise);
  // REQ-066: it makes its nodes when the tail first slides.
  const squealing = createSqueal(ctx, master, noise);
  options.crows?.calls.decode(ctx);
  options.crows?.flock.decode(ctx);
  options.smokeLine?.decode(ctx);
  const crows = createCrowSounds(ctx, master, options.crows);
  // REQ-078: the horns are a later part, so that they take nothing from the start of the game. Without
  // it the traffic is silent, and everything else goes on.
  const horns = createLater({
    load: async () => (await import("./hornSound")).createHornSounds(ctx, master),
    failed: (error) => options.warn?.(error),
  });
  void horns.ahead();
  /** REQ-086: the last press of the player's horn, until the part that plays it is there. */
  let pressed: PressedHorn | undefined;
  const late = createLater({
    load: async () => {
      const { createLateSounds } = await import("./lateSounds");
      return createLateSounds(
        {
          ...{ ctx, output: master, engine: engineOut, noise, random, shots, ducked: ducked.gain },
          smokeLine: options.smokeLine,
        },
        pressed,
      );
    },
    failed: (error) => options.warn?.(error),
  });
  void late.ahead();
  type Late = NonNullable<typeof late.now>;
  /** Plays a later sound. Without the part it is silent, and the part is asked for again (REQ-080). */
  const play = (sound: (part: Late) => void) => {
    if (late.now) sound(late.now);
    else void late.ahead();
  };
  let skidLeft = 1;
  // REQ-042: the loops make their nodes when the engine first runs with the recordings there.
  options.car?.decode(ctx);
  const loops = createEngineLoops(ctx, limiterMod);
  const leverSounds = createLeverSounds(ctx, master, random);

  const silenceCar = (fade: number) => {
    loops.stop(fade);
    late.now?.motor.stop(fade);
    set(engineOut.gain, 0, fade);
    for (const voice of [growl, light, rumble]) set(voice.frequency, 0, fade);
    for (const node of [
      starterGain,
      squealGain,
      chatterGain,
      skidNoise,
      skidTone,
      tyreGain,
      windGain,
      whineGain,
      scrapeGain,
      ringGain,
    ]) {
      set(node.gain, 0);
    }
  };

  return {
    update(state: AudioCarState, dt: number) {
      if (mode !== "car") return;
      const gear = memory.gear;
      const frame = stepCarSound(memory, state, dt, spec, random, brakeDecel, shiftSeconds);
      memory = frame.memory;
      const kind = engineKind(spec);
      const electric = kind === "electric";
      const recorded = electric ? undefined : options.car?.engine(kind);
      if (recorded && frame.engineLevel > 0) {
        loops.play(loopMix(frame.rpm, frame.load, spec, recorded.kind), recorded);
      }
      if (electric) {
        loops.stop(SMOOTH);
        // Without the later part the motor is silent (REQ-080); vehicle() asked for it.
        late.now?.motor.play(state.speed, frame.load);
      } else late.now?.motor.stop();
      set(synth.gain, electric || recorded ? 0 : SYNTH_LEVEL);
      const levers = options.car?.levers;
      const voice = frame.voice;
      const glide = frame.fresh ? 0 : PITCH_SMOOTH;
      set(growl.frequency, voice.fundamentalHz, glide);
      set(light.frequency, voice.fundamentalHz, glide);
      set(rumble.frequency, voice.rumbleHz, glide);
      set(growlGain.gain, voice.growlGain);
      set(lightGain.gain, voice.lightGain);
      set(rumbleGain.gain, voice.rumbleGain);
      set(intake.frequency, voice.intakeHz);
      set(intakeGain.gain, voice.intakeGain);
      set(exhaust.frequency, voice.exhaustCutoffHz);
      set(exhaustGain.gain, voice.exhaustGain);
      set(drive.gain, voice.drive);
      set(wobble.gain, voice.wobbleCents);
      set(limiterDepth.gain, 0.5 * voice.limiterDepth);
      set(limiterMod.gain, 1 - 0.5 * voice.limiterDepth);
      set(engineOut.gain, frame.engineLevel);
      set(starterGain.gain, 0.25 * frame.starter);
      set(squeal.frequency, frame.brake.squealHz);
      set(squealGain.gain, frame.brake.squealGain);
      set(absDepth.gain, 0.5 * frame.brake.absDepth);
      set(absMod.gain, 1 - 0.5 * frame.brake.absDepth);
      set(chatterGain.gain, 0.15 * frame.brake.absDepth);
      set(skidNoise.gain, skidLeft * frame.skid);
      set(skidTone.gain, skidLeft * 0.3 * frame.skid);
      set(skidOsc.frequency, frame.tyres.toneHz);
      set(skidFilter.frequency, frame.tyres.toneHz * 1.3);
      set(tyreFilter.frequency, frame.tyres.cutoffHz);
      set(tyreGain.gain, frame.tyres.gain);
      set(windFilter.frequency, frame.wind.cutoffHz);
      set(windGain.gain, frame.wind.gain);
      set(whine.frequency, frame.whine.hz, PITCH_SMOOTH);
      set(whineGain.gain, frame.whine.gain);
      if (frame.event) {
        if (levers) leverSounds.shift(levers, timbreOf(spec).lever);
        else clutch(now(), frame.event === "reverse");
        const pulls = frame.event === "up" && gear > 0 && Math.abs(state.throttle) > PULLS;
        if (pulls && recorded?.release) leverSounds.release(recorded.release);
      }
      if (frame.handbrake) {
        if (levers) leverSounds.handbrake(levers);
        else ratchet(now());
      }
      for (const offset of frame.crackles) pop(now() + offset);
    },
    footstep(surface: Surface, intensity: number) {
      const step = stepRecipe(surface, intensity, random);
      const at = now();
      burst(at, "bandpass", step.noiseHz, step.noiseQ, step.noiseGain, 0.003, step.noiseDecay);
      thump(at, step.thumpHz, step.thumpHz * 0.6, step.thumpGain, step.thumpDecay);
      for (const grain of step.grains) {
        burst(at + grain.at, "bandpass", 4000, 1.5, grain.gain, 0.001, 0.012);
      }
    },
    wheelThump(intensity: number) {
      const at = now();
      thump(at, 88, 52, 0.24 * intensity, 0.085);
      burst(at, "lowpass", 490, 0.7, 0.16 * intensity, 0.002, 0.038);
    },
    impact(sound, speed) {
      const voice = impactVoice(sound, speed);
      if (voice.gain === 0) return;
      const at = now();
      if (sound === "crash") {
        thump(at, 95, 42, voice.gain, voice.decay);
        burst(at, "lowpass", voice.hz, 0.8, voice.gain, 0.002, voice.decay);
      } else if (sound === "glass") {
        for (const delay of [0, 0.027, 0.062]) {
          burst(
            at + delay,
            "highpass",
            voice.hz,
            0.8,
            voice.gain / (1 + delay * 12),
            0.001,
            voice.decay,
          );
        }
      } else {
        burst(at, "bandpass", voice.hz, 3, voice.gain, 0.002, voice.decay);
        thump(at + 0.045, 180, 90, 0.38 * voice.gain, 0.09);
      }
    },
    honk(_, car, ear) {
      if (horns.now) horns.now.play(car, ear);
      // Too late for this honk; the next one sounds (REQ-080).
      else void horns.ahead();
    },
    honking: () => horns.now?.sounding ?? false,
    horns: (ear, placeOf) => horns.now?.follow(ear, placeOf),
    scrape(voice) {
      const on = mode === "car";
      set(scrapeGain.gain, on ? voice.gain : 0);
      set(ringGain.gain, on ? voice.ringGain * 6 : 0);
      if (voice.grindHz > 0) set(scrapeGrind.frequency, voice.grindHz);
      if (voice.ringHz > 0) set(ring.frequency, voice.ringHz);
    },
    shout(level, manner = "shout") {
      if (!(level > 0)) return;
      if (manner === "shout") shout(now(), level);
      else play(({ talk }) => talk.say(manner, level));
    },
    hush: () => late.now?.smokeLine.stop(),
    lighter: (level, flame) => play(({ talk }) => talk.lighter(level, flame)),
    ownHorn(horn, least) {
      if (horn) pressed = { horn, least, at: now(), held: true };
      else if (pressed) pressed = { ...pressed, held: false };
      play((part) => {
        if (horn) part.horn.play(horn, least);
        else part.horn.release();
      });
    },
    cheer: (level) => play(({ crowd }) => crowd.play(level)),
    ride: (sound) => play(({ ride }) => ride.play(sound)),
    burst: (sound, level) => play(({ throws }) => throws.burst(sound, level)),
    rustle: (level) => play(({ throws }) => throws.rustle(level)),
    race: (sound) => play(({ race }) => race(sound)),
    crash(kind, level) {
      const at = now();
      for (const part of crashSound(kind, level)) {
        if (part.kind === "thump") thump(at + part.at, part.hz, part.endHz, part.peak, part.decay);
        else burst(at + part.at, part.type, part.hz, part.q, part.peak, part.attack, part.decay);
      }
    },
    picnic(sound) {
      const at = now();
      if (sound === "clink") {
        thump(at, 1380, 1360, 0.075, 0.14);
        thump(at + 0.013, 2210, 2200, 0.027, 0.085);
        burst(at, "highpass", 3400, 0.9, 0.045, 0.001, 0.04);
      } else {
        burst(at, "bandpass", 1810, 1.2, 0.048, 0.05, 0.56);
        burst(at + 0.06, "lowpass", 980, 1.1, 0.035, 0.08, 0.6);
      }
    },
    siren: (...distances) => siren.play(...distances),
    propeller: (power) => propeller.play(power),
    tracks: (speed) => rattle.play(speed),
    rolling(noise) {
      // An engine brings its tyres along (update), and on foot there is nothing to end.
      if (mode === "car" || (!noise && !rolls)) return;
      rolls = noise !== undefined;
      if (noise) set(tyreFilter.frequency, noise.cutoffHz);
      set(tyreGain.gain, noise?.gain ?? 0);
    },
    squeal(slide) {
      skidLeft = skidShare(slide);
      squealing.play(slide);
    },
    crows: (sound) => crows.play(sound),
    vehicle(sound) {
      spec = sound.engine;
      const kind = engineKind(spec);
      options.car?.ask(kind);
      if (kind === "electric") void late.ahead();
      // The old engine ends now, so that it is not heard under the new one.
      loops.stop(SMOOTH);
      late.now?.motor.stop();
      brakeDecel = sound.brakeDecel;
      shiftSeconds = sound.shiftSeconds;
      // The new engine starts with its own starter and flare.
      if (mode === "car") memory = startEngine(QUIET);
    },
    boing(height: number) {
      boing(now(), height);
    },
    houseDoor() {
      houseDoor(now());
    },
    probe() {
      return {
        state: ctx.state,
        engineHz: growl.frequency.value,
        engineLevel: engineOut.gain.value,
        windGain: windGain.gain.value,
        siren: siren.voice,
        engine: loops.kind ? "recording" : "generated",
        engineKind: loops.kind ?? (late.now?.motor.playing ? "electric" : undefined),
        horns: late.now?.horn.starts ?? {},
        smokeLine: late.now?.smokeLine.voice,
      };
    },
    setMode(next: AudioMode, quiet = false) {
      if (next === mode) return;
      mode = next;
      if (next === "car") {
        if (!quiet) door(now());
        memory = startEngine(memory, quiet);
      } else {
        memory = stopEngine(memory);
        // Nobody hears it spin down, and the rest of it would sound after the silence.
        silenceCar(quiet ? SMOOTH : SPIN_DOWN);
        if (!quiet) door(now() + DOOR_AFTER_STOP);
      }
    },
    mute(muted: boolean) {
      // Nobody heard what the car did meanwhile: the engine runs, and no lever clicks late.
      if (!muted && mode === "car") memory = startEngine(memory, true);
      set(master.gain, muted ? 0 : volume, 0.02);
      if (!muted) return;
      // The clock stands still soon: a horn or a crowd would go on after the mute.
      pressed = undefined;
      late.now?.stop();
    },
  };
}

/**
 * The game's sound in a page: muted with ?mute=1, by the viewer's stored choice or by default
 * under automation; volume from ?volume=; U toggles mute and stores the choice; the first key
 * or pointer press starts the audio. onMute hears each mute change (the HUD label).
 */
export function browserAudio(
  win: Window,
  options: AudioOptions = {},
  onMute?: (muted: boolean) => void,
): GameAudio {
  const search = win.location.search;
  const storage = () => win.localStorage;
  const audio = createGameAudio(
    (): StartedAudio => {
      const scope = win as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const Context = (scope.AudioContext ?? scope.webkitAudioContext) as typeof AudioContext;
      // Throws without Web Audio; the facade then keeps the game silent.
      const ctx = new Context();
      // iOS mutes Web Audio with the ring/silent switch unless the page asks for playback.
      const session = (win.navigator as Navigator & { audioSession?: { type: string } })
        .audioSession;
      if (session) session.type = "playback";
      let timer: number | undefined;
      const wake = () => {
        win.clearTimeout(timer);
        // A context made by a press that is not an activation (or paused by the system) waits.
        if (ctx.state !== "running") ctx.resume().catch(() => undefined);
      };
      // Stop the audio clock (no CPU or battery use) once the output has faded to silence.
      const suspend = () => {
        win.clearTimeout(timer);
        timer = win.setTimeout(() => ctx.suspend().catch(() => undefined), SUSPEND_AFTER_MS);
      };
      wake();
      const volume = options.volume ?? volumeFromSearch(search);
      return { ...createAudio(ctx, { ...options, volume }), wake, suspend };
    },
    // Older browsers lack navigator.webdriver.
    initialMuted(
      search,
      (win.navigator.webdriver as boolean | undefined) === true,
      readStoredMute(storage),
    ),
    (muted) => {
      storeMute(storage, muted);
      onMute?.(muted);
    },
  );
  // A hidden tab draws no frames, so no updates come and the last sound would go on.
  audio.setHidden(win.document.hidden);
  win.document.addEventListener("visibilitychange", () => audio.setHidden(win.document.hidden));
  win.addEventListener("pagehide", () => audio.setHidden(true));
  win.addEventListener("pageshow", () => audio.setHidden(win.document.hidden));
  const unlock = () => audio.unlock();
  win.addEventListener(
    "keydown",
    (event) => {
      if (isMuteToggle(event)) audio.toggleMute();
      audio.unlock();
    },
    true,
  );
  // A mouse press counts as activation on pointerdown, a touch only on pointerup or touchend.
  win.addEventListener("pointerdown", unlock, true);
  win.addEventListener("pointerup", unlock, true);
  win.addEventListener("touchend", unlock, true);
  return audio;
}
