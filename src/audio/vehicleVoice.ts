// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the voice of the vehicle of one player: its engine, starter, brakes, tyres, wind, loose
 * bumper, tracks and horn, with a memory of its own. webAudio.ts makes one for each player, and all of
 * them play into the same master volume.
 */
import { driveCurve } from "./buffers";
import { QUIET, startEngine, stepCarSound, stopEngine, type AudioCarState } from "./car";
import {
  createEngineLoops,
  createLeverSounds,
  loopLevel,
  loopMix,
  type CarRecordings,
} from "./carSounds";
import type { VehicleSound } from "./bridge";
import { createSqueal, skidShare } from "./drift";
import { engineKind, timbreOf } from "./engineKinds";
import type { AudioMode, AudioProbe, VehicleApi } from "./facade";
import type { OwnSounds, PressedHorn, createLateSounds } from "./lateSounds";
import { SMOOTH, type Nodes } from "./nodes";
import type { OneShots } from "./oneShots";
import { createPropeller } from "./propeller";
import type { Random } from "./random";
import { engineShare } from "./together";
import { createTrackRattle } from "./tracks";

const PITCH_SMOOTH = 0.04;
/** The engine spins down with this time constant after the key is off, in seconds. */
const SPIN_DOWN = 0.35;
/** The generated engine: under load as loud as the recorded one. */
const SYNTH_LEVEL = 0.24;
/** The turbo lets off its air at a gear change with more gas than this. */
const PULLS = 0.5;
/** Corner of the low-pass that rounds the edges of the square pulse LFOs (no clicks), in Hz. */
const LFO_EDGE_HZ = 90;
/** The door closes this long after the engine stops, in seconds. */
const DOOR_AFTER_STOP = 0.3;

/** What all voices share. */
export interface VoiceGraph {
  readonly ctx: BaseAudioContext;
  readonly master: AudioNode;
  /** The way of the engine and the wind to the master: they go back for a crowd (REQ-067). */
  readonly ducked: AudioNode;
  readonly noise: AudioBuffer;
  readonly nodes: Nodes;
  readonly shots: OneShots;
  readonly random: Random;
  /** Without them the generated engine and levers sound (REQ-042). */
  readonly recordings: CarRecordings | undefined;
  /** The later part is not here and something of it should sound: it is asked for again (REQ-080). */
  readonly missing: () => void;
  /** How loud the engines of the other players are now. */
  readonly others: (own: VehicleVoice) => readonly number[];
}

export interface VehicleVoice {
  readonly sounds: VehicleApi;
  /** How loud its engine is now; 0 while it is off. */
  readonly loudness: number;
  /** The later part has loaded (lateSounds.ts). */
  join(late: Pick<ReturnType<typeof createLateSounds>, "own">): void;
  /** The sound comes back: nobody heard what the vehicle did meanwhile. */
  wake(): void;
  /** Mute, hidden page: ends the horn, which would go on after it. */
  hush(): void;
  probe(): Pick<
    AudioProbe,
    "engineHz" | "engineLevel" | "windGain" | "engine" | "engineKind" | "horns"
  >;
}

/** `first` is the vehicle until `vehicle` names another one. */
export function createVehicleVoice(graph: VoiceGraph, first: VehicleSound): VehicleVoice {
  const { ctx, master, ducked, noise, nodes, shots, random, recordings } = graph;
  const { now, set, gain, depth, filter, oscillator, wave, noiseLoop } = nodes;
  const { burst, thump } = shots;
  let { engine: spec, brakeDecel, shiftSeconds } = first;

  // Engine: two harmonic voices and a crank rumble into a soft clipper, plus intake and
  // exhaust noise. A square LFO cuts the level for the rev-limiter bounce.
  // A presence lift near 300 Hz keeps a low idle audible on laptop and phone speakers.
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

  const door = (at: number) => {
    burst(at, "lowpass", 180, 0.7, 0.6, 0.005, 0.25);
    thump(at, 55, 38, 0.5, 0.2);
    burst(at + 0.04, "bandpass", 3500, 2, 0.12, 0.001, 0.025);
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
  const pop = (at: number) => {
    burst(at, "bandpass", 900 + random() * 900, 1, 0.25 + 0.35 * random(), 0.002, 0.03);
    thump(at, 90, 60, 0.2, 0.04);
  };

  let mode: AudioMode = "walk";
  /** The tyres of the bicycle are heard. */
  let rolls = false;
  let memory = QUIET;
  let skidLeft = 1;
  let loudness = 0;
  // REQ-057: it makes its nodes on the first flight.
  const propeller = createPropeller(ctx, master);
  // REQ-058: it makes its nodes when the tank first moves.
  const rattle = createTrackRattle(ctx, master, noise);
  // REQ-066: it makes its nodes when the tail first slides.
  const squealing = createSqueal(ctx, master, noise);
  // REQ-042: the loops make their nodes when the engine first runs with the recordings there.
  const loops = createEngineLoops(ctx, limiterMod);
  const leverSounds = createLeverSounds(ctx, master, random);
  /** The horn and the electric motor, once their part has loaded. */
  let own: OwnSounds | undefined;
  /** REQ-086: the last press of the horn, until the part that plays it is there. */
  let pressed: PressedHorn | undefined;

  const silenceCar = (fade: number) => {
    loops.stop(fade);
    own?.motor.stop(fade);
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

  const sounds: VehicleApi = {
    update(state: AudioCarState, dt: number) {
      if (mode !== "car") return;
      const gear = memory.gear;
      const frame = stepCarSound(memory, state, dt, spec, random, brakeDecel, shiftSeconds);
      memory = frame.memory;
      const kind = engineKind(spec);
      const electric = kind === "electric";
      const recorded = electric ? undefined : recordings?.engine(kind);
      if (recorded && frame.engineLevel > 0) {
        loops.play(loopMix(frame.rpm, frame.load, spec, recorded.kind), recorded);
      }
      if (electric) {
        loops.stop(SMOOTH);
        // Without the later part the motor is silent (REQ-080); vehicle() asked for it.
        own?.motor.play(state.speed, frame.load);
      } else own?.motor.stop();
      set(synth.gain, electric || recorded ? 0 : SYNTH_LEVEL);
      const levers = recordings?.levers;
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
      // REQ-104: beside the engine of another player it goes back a little.
      const { loudness: motor = 0 } = own?.motor ?? {};
      loudness = frame.engineLevel * (electric ? motor : loopLevel(frame.rpm, frame.load, spec));
      set(engineOut.gain, frame.engineLevel * engineShare(loudness, graph.others(self)));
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
    scrape(voice) {
      const on = mode === "car";
      set(scrapeGain.gain, on ? voice.gain : 0);
      set(ringGain.gain, on ? voice.ringGain * 6 : 0);
      if (voice.grindHz > 0) set(scrapeGrind.frequency, voice.grindHz);
      if (voice.ringHz > 0) set(ring.frequency, voice.ringHz);
    },
    ownHorn(horn, least) {
      if (horn) pressed = { horn, least, at: now(), held: true };
      else if (pressed) pressed = { ...pressed, held: false };
      if (!own) graph.missing();
      else if (horn) own.horn.play(horn, least);
      else own.horn.release();
    },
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
    vehicle(sound) {
      spec = sound.engine;
      const kind = engineKind(spec);
      recordings?.ask(kind);
      if (kind === "electric" && !own) graph.missing();
      // The old engine ends now, so that it is not heard under the new one.
      loops.stop(SMOOTH);
      own?.motor.stop();
      brakeDecel = sound.brakeDecel;
      shiftSeconds = sound.shiftSeconds;
      // The new engine starts with its own starter and flare.
      if (mode === "car") memory = startEngine(QUIET);
    },
    setMode(next: AudioMode, quiet = false) {
      if (next === mode) return;
      mode = next;
      if (next === "car") {
        if (!quiet) door(now());
        memory = startEngine(memory, quiet);
      } else {
        memory = stopEngine(memory);
        loudness = 0;
        // Nobody hears it spin down, and the rest of it would sound after the silence.
        silenceCar(quiet ? SMOOTH : SPIN_DOWN);
        if (!quiet) door(now() + DOOR_AFTER_STOP);
      }
    },
  };
  const self: VehicleVoice = {
    sounds,
    get loudness() {
      return loudness;
    },
    join(late) {
      own = late.own(engineOut, pressed);
    },
    wake() {
      if (mode === "car") memory = startEngine(memory, true);
    },
    hush() {
      pressed = undefined;
      own?.horn.cut();
    },
    probe: () => ({
      engineHz: growl.frequency.value,
      engineLevel: engineOut.gain.value,
      windGain: windGain.gain.value,
      engine: loops.kind ? "recording" : "generated",
      engineKind: loops.kind ?? (own?.motor.playing ? "electric" : undefined),
      horns: own?.horn.starts ?? {},
    }),
  };
  return self;
}
