// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-042: the electric motor of the taxi, made in code; it loads after the start. It has no gears, so
 * its whine follows the speed of the car and not the engine speed of the game. The three tones of the
 * whine stand to each other as in a recording of an electric car, which itself is mostly road noise
 * (docs/assets.md). Below 30 km/h the car hums, as electric cars must to warn people on foot.
 */
import { finite } from "./finite";

/** The tones of the whine: multiples of the lowest one, and their shares. */
const WHINE = [
  { step: 1, share: 1 },
  { step: 1.5, share: 0.6 },
  { step: 2, share: 0.35 },
] as const;
/** The lowest tone rises by so many Hz for each m/s: 1,250 Hz at 50 km/h. */
const WHINE_RISE = 90;
/** A fifth, which rises by this share for each m/s. */
const HUM = [220, 330] as const;
const HUM_RISE = 0.04;
/** The hum is full up to 20 km/h and gone at 30 km/h (m/s). */
const HUM_FULL = 20 / 3.6;
const HUM_ENDS = 30 / 3.6;
const HUM_LEVEL = 0.035;
const WHINE_LEVEL = 0.075;
/** The whine is there from this speed (m/s), and beyond the other one the road drowns it. */
const WHINE_FROM = 4;
const WHINE_DROWNS = 25;
/** The share of the whine that is left when the car only rolls. */
const ROLLS = 0.3;
/**
 * REQ-104: the tones have about 0.85 of their gain as mean level, a loop of an engine 0.12 (-18 dB). So
 * this makes a gain here the same as one of `loopLevel` in carSounds.ts.
 */
const AS_LOOP = 7;
const SMOOTH = 0.03;
/** The nodes stop so many time constants after the fade begins, so without a click. */
const FADES = 8;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** What the motor sounds like at a speed in m/s and a load of 0 to 1. */
export function motorVoice(rawSpeed: number, load: number) {
  const speed = Math.abs(finite(rawSpeed));
  const pull = ROLLS + (1 - ROLLS) * clamp(Math.abs(finite(load)));
  const drowned = 1 / (1 + (speed / WHINE_DROWNS) ** 2);
  return {
    whineHz: WHINE.map(({ step }) => step * WHINE_RISE * speed),
    whineGain: WHINE_LEVEL * pull * clamp(speed / WHINE_FROM) * drowned,
    humHz: HUM.map((hz) => hz * (1 + HUM_RISE * speed)),
    humGain: HUM_LEVEL * clamp((HUM_ENDS - speed) / (HUM_ENDS - HUM_FULL)),
  };
}

/** The motor in an audio graph. play() once per frame; it holds nodes only while it sounds. */
export function createElectricMotor(ctx: BaseAudioContext, output: AudioNode) {
  const set = (param: AudioParam, value: number, smooth = SMOOTH) =>
    param.setTargetAtTime(value, ctx.currentTime, smooth);
  const gain = (value: number, to: AudioNode) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };

  function start(voice: ReturnType<typeof motorVoice>) {
    const out = gain(1, output);
    const [whine, hum] = [gain(0, out), gain(0, out)];
    const tone = (type: OscillatorType, hz: number, level: number, to: AudioNode) => {
      const node = ctx.createOscillator();
      node.type = type;
      node.frequency.value = hz;
      node.connect(gain(level, to));
      node.start(ctx.currentTime);
      return node;
    };
    const whines = WHINE.map(({ share }, i) =>
      tone("sine", voice.whineHz[i] as number, share, whine),
    );
    const hums = voice.humHz.map((hz) => tone("triangle", hz, 1, hum));
    // All of them end together.
    (hums[0] as OscillatorNode).onended = () => out.disconnect();
    return { out, whine, hum, whines, hums };
  }

  let playing: ReturnType<typeof start> | undefined;
  let loudness = 0;

  return {
    get playing() {
      return playing !== undefined;
    },
    /** How loud it is now, on the scale of `loopLevel` in carSounds.ts; 0 while it is off. */
    get loudness() {
      return loudness;
    },
    play(speed: number, load: number): void {
      const voice = motorVoice(speed, load);
      playing ??= start(voice);
      loudness = AS_LOOP * (voice.whineGain + voice.humGain);
      const { whine, hum, whines, hums } = playing;
      whines.forEach((tone, i) => set(tone.frequency, voice.whineHz[i] as number));
      hums.forEach((tone, i) => set(tone.frequency, voice.humHz[i] as number));
      set(whine.gain, voice.whineGain);
      set(hum.gain, voice.humGain);
    },
    /** Fades with this time constant (s); then the nodes end. */
    stop(fade = SMOOTH): void {
      if (!playing) return;
      loudness = 0;
      const { out, whines, hums } = playing;
      set(out.gain, 0, fade);
      for (const tone of [...whines, ...hums]) tone.stop(ctx.currentTime + FADES * fade);
      playing = undefined;
    },
  };
}
