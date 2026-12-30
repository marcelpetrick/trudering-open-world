// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Web Audio glue: builds the node graph and plays what the pure modules compute
 * (engine.ts, car.ts, footsteps.ts). It uses only built-in nodes, so the same graph renders
 * in an OfflineAudioContext. The police siren (siren.ts), the crows (crows.ts), the car's engine, gear
 * lever and handbrake (carSounds.ts) and the line of the driver who smokes (smokeLine.ts) are
 * recordings; every other sound is synthesised here, and these too until their files are there. The
 * sounds that not every game needs load after the start (lateSounds.ts).
 */
import { SILENT, whiteNoise } from "./buffers";
import { DEFAULT_BRAKE_DECEL, DEFAULT_SHIFT_SECONDS, impactVoice } from "./car";
import type { CarRecordings } from "./carSounds";
import { crashSound } from "./crash";
import { createCrowSounds, type CrowRecordings } from "./crows";
import { DEFAULT_ENGINE, type EngineSpec } from "./engine";
import {
  createGameAudio,
  type AudioApi,
  type AudioProbe,
  type GameAudio,
  type StartedAudio,
} from "./facade";
import { createLater } from "../guard/later";
import { boingRecipe } from "./boing";
import { stepRecipe, type Surface } from "./footsteps";
import { createNodes } from "./nodes";
import { createOneShots } from "./oneShots";
import { createRandom } from "./random";
import type { Recording } from "./recording";
import { createSiren, type SirenRecording } from "./siren";
import {
  MASTER_VOLUME,
  initialMuted,
  isMuteToggle,
  readStoredMute,
  storeMute,
  volumeFromSearch,
} from "./settings";
import { createVehicleVoice, type VehicleVoice } from "./vehicleVoice";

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

/** The number of the player whose vehicle is told by the calls without a player. */
const FIRST = 0;
const NOISE_SECONDS = 2;
/** The context is suspended this long after the output fades to silence, in milliseconds. */
const SUSPEND_AFTER_MS = 150;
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
  const random = createRandom(options.seed ?? 1);
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * NOISE_SECONDS), ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, random), 0);

  const nodes = createNodes(ctx, noise);
  const { now, set, gain, depth, filter } = nodes;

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

  // REQ-067: the engines and the wind go back while a crowd cheers.
  const ducked = gain(1, master);
  const shots = createOneShots(ctx, master, noise, random);
  const { hit, burst, thump } = shots;
  /** REQ-104: the vehicle of each player, by the number of the player. */
  const voices = new Map<number, VehicleVoice>();
  /** What not every game needs at its start (REQ-086). */
  const late = createLater({
    load: async () => {
      const { createLateSounds } = await import("./lateSounds");
      const part = createLateSounds({
        ...{ ctx, output: master, noise, random, shots, ducked: ducked.gain },
        smokeLine: options.smokeLine,
      });
      for (const voice of voices.values()) voice.join(part);
      return part;
    },
    failed: (error) => options.warn?.(error),
  });
  function voiceOf(id: number): VehicleVoice {
    const known = voices.get(id);
    if (known) return known;
    const voice = createVehicleVoice(
      {
        ...{ ctx, master, ducked, noise, nodes, shots, random, recordings: options.car },
        missing: () => void late.ahead(),
        others: (own) =>
          [...voices.values()].flatMap((other) => (other === own ? [] : [other.loudness])),
      },
      {
        engine: options.engine ?? DEFAULT_ENGINE,
        brakeDecel: options.brakeDecel ?? DEFAULT_BRAKE_DECEL,
        shiftSeconds: options.shiftSeconds ?? DEFAULT_SHIFT_SECONDS,
      },
    );
    if (late.now) voice.join(late.now);
    voices.set(id, voice);
    return voice;
  }
  const first = voiceOf(FIRST);

  /** A house door (REQ-065): the handle, a short creak of the hinge, and the door meets its stop. */
  const houseDoor = (at: number) => {
    burst(at, "bandpass", 2600, 3, 0.22, 0.001, 0.03);
    burst(at + 0.07, "bandpass", 1900, 3, 0.16, 0.001, 0.025);
    burst(at + 0.12, "bandpass", 620, 9, 0.2, 0.05, 0.16);
    burst(at + 0.3, "lowpass", 260, 0.8, 0.4, 0.004, 0.12);
    thump(at + 0.3, 82, 50, 0.32, 0.12);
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

  // Its own voice, so it also sounds on foot (REQ-051).
  options.siren?.decode(ctx);
  const siren = createSiren(ctx, master, options.siren);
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
  void late.ahead();
  type Late = NonNullable<typeof late.now>;
  /** Plays a later sound. Without the part it is silent, and the part is asked for again (REQ-080). */
  const play = (sound: (part: Late) => void) => {
    if (late.now) sound(late.now);
    else void late.ahead();
  };
  options.car?.decode(ctx);

  return {
    ...first.sounds,
    of: (id) => voiceOf(id).sounds,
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
    honk(_, car, ears) {
      if (horns.now) horns.now.play(car, ears);
      // Too late for this honk; the next one sounds (REQ-080).
      else void horns.ahead();
    },
    honking: () => horns.now?.sounding ?? false,
    horns: (ears, placeOf) => horns.now?.follow(ears, placeOf),
    shout(level, manner = "shout") {
      if (!(level > 0)) return;
      if (manner === "shout") shout(now(), level);
      else play(({ talk }) => talk.say(manner, level));
    },
    hush: () => late.now?.smokeLine.stop(),
    lighter: (level, flame) => play(({ talk }) => talk.lighter(level, flame)),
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
    crows: (sound) => crows.play(sound),
    boing(height: number) {
      boing(now(), height);
    },
    houseDoor() {
      houseDoor(now());
    },
    probe() {
      return {
        state: ctx.state,
        ...first.probe(),
        siren: siren.voice,
        smokeLine: late.now?.smokeLine.voice,
      };
    },
    mute(muted: boolean) {
      // Nobody heard what the vehicles did meanwhile: the engine runs, and no lever clicks late.
      if (!muted) voices.forEach((voice) => voice.wake());
      set(master.gain, muted ? 0 : volume, 0.02);
      if (!muted) return;
      // The clock stands still soon: a horn or a crowd would go on after the mute.
      voices.forEach((voice) => voice.hush());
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
