// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-078: the horns of the traffic in an audio graph. Two buzzing discs with the ring of their steel
 * at 2.6 kHz, an attack in which the pitch rises, and a short release. All of a honk is planned when it
 * starts; each frame only moves it (side, level, air, pitch). It holds nodes only while it sounds.
 */
import { earFor } from "./ears";
import { hearHorn, hornOf, strokesOf, type HonkingCar, type HornEar, type HornPlace } from "./horn";

/** Level of a horn next to the player. */
export const HORN_LEVEL = 0.16;
/** Seconds until the discs swing fully and until they rest again, and how flat they start. */
const ATTACK = 0.014;
const RELEASE = 0.045;
const RISE = 0.035;
const FLAT = 0.965;
/** The ring of the steel: Hz, width and dB. */
const RING = { hz: 2600, q: 1.1, gain: 9 } as const;
/** Partials of a disc: strong up to high ones. */
const PARTIALS = 24;
const FALL = 0.75;
/** Time constants of a change and of a horn that is cut off (s). */
const SMOOTH = 0.03;
const CUT = 0.015;

interface Voice {
  readonly level: GainNode;
  readonly side: StereoPannerNode;
  readonly air: BiquadFilterNode;
  readonly discs: readonly OscillatorNode[];
}

export function createHornSounds(ctx: BaseAudioContext, output: AudioNode) {
  const voices = new Map<number, Voice>();
  let disc: PeriodicWave | undefined;

  /** The wave of a disc, made with the first honk. */
  function wave(): PeriodicWave {
    if (disc) return disc;
    const real = new Float32Array(PARTIALS + 1);
    const imag = real.map((_, n) => (n > 0 ? n ** -FALL : 0));
    disc = ctx.createPeriodicWave(real, imag);
    return disc;
  }

  function filter(type: BiquadFilterType, hz: number, q: number, to: AudioNode) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    node.connect(to);
    return node;
  }

  function cut(id: number, { level, discs }: Voice) {
    const now = ctx.currentTime;
    level.gain.setTargetAtTime(0, now, CUT);
    for (const one of discs) one.stop(now + 8 * CUT);
    voices.delete(id);
  }

  return {
    /** A car begins to honk. Of two players the nearer one hears it (REQ-104). */
    play(car: HonkingCar, ears: HornEar | readonly HornEar[]): void {
      const { id, variant, pattern, seconds: length, x, z } = car;
      const ear = earFor(ears, car);
      const before = voices.get(id);
      if (before) cut(id, before);
      const { gain, pan, cutoff, cents } = hearHorn({ x, z, vx: ear.vx, vz: ear.vz }, ear);
      if (gain === 0) return;
      const { hz, thin } = hornOf(variant, id);
      const strokes = strokesOf(pattern, length);
      const now = ctx.currentTime;
      const side = ctx.createStereoPanner();
      side.pan.value = pan;
      side.connect(output);
      const level = ctx.createGain();
      level.gain.value = HORN_LEVEL * gain;
      level.connect(side);
      const air = filter("lowpass", cutoff, 0.5, level);
      const press = ctx.createGain();
      press.gain.value = 0;
      press.connect(air);
      const ring = filter("peaking", RING.hz, RING.q, press);
      ring.gain.value = RING.gain;
      const body = filter("highpass", thin, 0.6, ring);
      let end = now;
      const discs = hz.map((tone) => {
        const one = ctx.createOscillator();
        one.setPeriodicWave(wave());
        one.detune.value = cents;
        one.connect(body);
        for (const [at] of strokes) {
          one.frequency.setValueAtTime(FLAT * tone, now + at);
          one.frequency.linearRampToValueAtTime(tone, now + at + RISE);
        }
        one.start(now);
        return one;
      });
      for (const [at, seconds] of strokes) {
        const [from, to] = [now + at, now + at + seconds];
        press.gain.setValueAtTime(0, from);
        press.gain.linearRampToValueAtTime(1, from + ATTACK);
        press.gain.setValueAtTime(1, to);
        press.gain.linearRampToValueAtTime(0, to + RELEASE);
        end = to + RELEASE;
      }
      const voice = { level, side, air, discs };
      for (const one of discs) {
        one.stop(end + 0.02);
        // Both discs end together; disconnecting twice is harmless.
        one.onended = () => {
          side.disconnect();
          if (voices.get(id) === voice) voices.delete(id);
        };
      }
      voices.set(id, voice);
    },
    /** True while a horn sounds. */
    get sounding() {
      return voices.size > 0;
    },
    /** Once per frame: moves the horns with their cars. That of a car without a place ends. */
    follow(
      ears: HornEar | readonly HornEar[],
      placeOf: (id: number) => HornPlace | undefined,
    ): void {
      const now = ctx.currentTime;
      for (const [id, voice] of voices) {
        const place = placeOf(id);
        if (!place) {
          cut(id, voice);
          continue;
        }
        const horn = hearHorn(place, earFor(ears, place));
        voice.level.gain.setTargetAtTime(HORN_LEVEL * horn.gain, now, SMOOTH);
        voice.side.pan.setTargetAtTime(horn.pan, now, SMOOTH);
        voice.air.frequency.setTargetAtTime(horn.cutoff, now, SMOOTH);
        for (const one of voice.discs) one.detune.setTargetAtTime(horn.cents, now, SMOOTH);
      }
    },
  };
}
