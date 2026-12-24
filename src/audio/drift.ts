// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The squeal of a drift (REQ-066): two tones that beat against each other over a hiss of rubber. On
 * soft ground only earth and grass rustle. Pure numbers first, then the nodes.
 */
import { finite } from "./finite";

/** The slide of the tail now: 0 to 1, the speed in m/s, and soft ground under it. */
export interface Slide {
  readonly slip: number;
  readonly speed: number;
  readonly soft: boolean;
}

/** From this speed (m/s) on the squeal is at full level. */
const FULL_SPEED = 24;
const SQUEAL = 0.1;
const HISS = 0.03;
const RUSTLE = 0.085;
/** The second tone lies this much higher. */
const SECOND = 1.06;
/** Time constant of all changes, in seconds; the nodes stop eight of them after the end. */
const SMOOTH = 0.05;
const FADE = 8 * SMOOTH;

/** Loudness 0 to 1; 0 without a slide. */
export function squealLevel(slide: Slide | undefined): number {
  if (!slide) return 0;
  const slip = Math.min(1, Math.max(0, finite(slide.slip)));
  return slip * Math.min(1, Math.abs(finite(slide.speed)) / FULL_SPEED);
}

export function squealVoice(slide: Slide) {
  const level = squealLevel(slide);
  const pace = Math.min(1, Math.abs(finite(slide.speed)) / FULL_SPEED);
  const pitch = 620 + 260 * Math.min(1, Math.max(0, finite(slide.slip))) + 280 * pace;
  return {
    squeal: slide.soft ? 0 : SQUEAL * level,
    hz: pitch,
    rustle: (slide.soft ? RUSTLE : HISS) * level,
    rustleHz: slide.soft ? 700 + 500 * pace : 2600,
  };
}

/** The share of the plain skid sound (car.ts) that stays under the squeal: they are one slide. */
export function skidShare(slide: Slide | undefined): number {
  return 1 - 0.8 * squealLevel(slide);
}

/** The squeal in an audio graph; `noise` is a loop of white noise. Call play() once per frame. */
export function createSqueal(ctx: BaseAudioContext, output: AudioNode, noise: AudioBuffer) {
  function start() {
    const gain = (value: number, to: AudioNode) => {
      const node = ctx.createGain();
      node.gain.value = value;
      node.connect(to);
      return node;
    };
    const band = (q: number, to: AudioNode) => {
      const node = ctx.createBiquadFilter();
      node.type = "bandpass";
      node.Q.value = q;
      node.connect(to);
      return node;
    };
    const level = gain(1, output);
    const squeal = gain(0, level);
    const throat = band(2.5, squeal);
    const tones = [1, SECOND].map((share) => {
      const node = ctx.createOscillator();
      node.type = "sawtooth";
      node.connect(throat);
      return { node, share };
    });
    const rustle = gain(0, level);
    const rub = band(0.8, rustle);
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(rub);
    source.onended = () => level.disconnect();
    const sources = [...tones.map(({ node }) => node), source];
    for (const node of sources) node.start();
    return { squeal, throat, tones, rustle, rub, sources };
  }
  let playing: ReturnType<typeof start> | undefined;

  return {
    /** The slide of the tail now, or undefined without one. */
    play(slide: Slide | undefined): void {
      const now = ctx.currentTime;
      if (!slide) {
        if (!playing) return;
        for (const node of [playing.squeal, playing.rustle])
          node.gain.setTargetAtTime(0, now, SMOOTH);
        for (const node of playing.sources) node.stop(now + FADE);
        playing = undefined;
        return;
      }
      playing ??= start();
      const voice = squealVoice(slide);
      playing.squeal.gain.setTargetAtTime(voice.squeal, now, SMOOTH);
      playing.rustle.gain.setTargetAtTime(voice.rustle, now, SMOOTH);
      playing.throat.frequency.setTargetAtTime(2 * voice.hz, now, SMOOTH);
      playing.rub.frequency.setTargetAtTime(voice.rustleHz, now, SMOOTH);
      for (const { node, share } of playing.tones)
        node.frequency.setTargetAtTime(voice.hz * share, now, SMOOTH);
    },
  };
}
