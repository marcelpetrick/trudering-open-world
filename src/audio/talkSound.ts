// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: the quieter voices of the street. A person talks or mutters in three syllables, with the
 * voice of the shout (webAudio.ts), and a driver strikes a lighter. The line of the driver who smokes
 * has words of its own (smokeLine.ts). They load after the start.
 */
import type { OneShots } from "./oneShots";
import type { Random } from "./random";
import type { SmokeLine } from "./smokeLine";

/**
 * How a person says something: the shout of REQ-031, one of the two quieter ways, or the line of the
 * driver who smokes.
 */
export type Manner = "shout" | "talk" | "mutter" | "smoke";

/**
 * Against the shout: the level and the pitch. `rise` is how far a syllable goes up, and above `dull`
 * (Hz) nothing is left of the voice.
 */
const MANNERS = {
  talk: { level: 0.5, pitch: 0.75, rise: 1.1, dull: 4000 },
  mutter: { level: 0.28, pitch: 0.6, rise: 1, dull: 900 },
} as const;
/** The level, the vowel (Hz) and the pitch (Hz) of the shout. */
const SHOUT_LEVEL = 0.35;
const FORMANTS = [800, 1200] as const;
const LOW = 190;
const RANGE = 120;
/** Seconds of a syllable and of the pause after it; the voice goes up and then down over the three. */
const SYLLABLE = 0.16;
const PAUSE = 0.07;
const TUNE = [1, 1.08, 0.9] as const;

export function createTalk(
  ctx: BaseAudioContext,
  output: AudioNode,
  { burst }: OneShots,
  random: Random,
  smokeLine: Pick<SmokeLine, "play">,
) {
  const filter = (type: BiquadFilterType, hz: number, q: number, to: AudioNode) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    node.connect(to);
    return node;
  };
  return {
    /** A few words at a level 0..1. */
    say(manner: Exclude<Manner, "shout">, level: number): void {
      if (!(level > 0)) return;
      if (manner === "smoke" && smokeLine.play(level)) return;
      const now = ctx.currentTime;
      const { level: share, pitch, rise, dull } = MANNERS[manner === "mutter" ? manner : "talk"];
      const loud = SHOUT_LEVEL * share * level;
      const mouth = ctx.createGain();
      mouth.gain.value = 0;
      mouth.connect(output);
      const throat = filter("lowpass", dull, 0.7, mouth);
      const voice = ctx.createOscillator();
      voice.type = "sawtooth";
      for (const hz of FORMANTS) voice.connect(filter("bandpass", hz, 6, throat));
      const base = pitch * (LOW + RANGE * random());
      let end = now;
      for (const [i, tune] of TUNE.entries()) {
        const from = now + i * (SYLLABLE + PAUSE);
        const hz = base * tune;
        end = from + SYLLABLE;
        voice.frequency.setValueAtTime(hz, from);
        voice.frequency.linearRampToValueAtTime(rise * hz, from + 0.3 * SYLLABLE);
        voice.frequency.linearRampToValueAtTime(0.9 * hz, end);
        mouth.gain.setValueAtTime(0, from);
        mouth.gain.linearRampToValueAtTime(loud, from + 0.03);
        mouth.gain.setValueAtTime(loud, from + 0.6 * SYLLABLE);
        mouth.gain.linearRampToValueAtTime(0, end);
      }
      voice.start(now);
      voice.stop(end + 0.02);
      voice.onended = () => {
        mouth.disconnect();
      };
    },
    /** One light click of a lighter at a level 0..1; with a flame the gas hisses after it. */
    lighter(level: number, flame: boolean): void {
      if (!(level > 0)) return;
      const now = ctx.currentTime;
      burst(now, "bandpass", 3200, 1.5, 0.12 * level, 0.001, 0.012);
      if (flame) burst(now + 0.01, "highpass", 2500, 0.7, 0.05 * level, 0.02, 0.9);
    },
  };
}
