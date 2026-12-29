// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-086: the horns of the player's vehicles in an audio graph. One sounds at a time, straight into
 * the master volume: the player sits beside it. It holds nodes only while it sounds.
 */
import { ownHornOf, type DiscHorn, type HornId, type TuneHorn } from "./ownHorn";
import { BELL, ringBell } from "./rideSound";

/** Partials of a disc and how they fall, as in the traffic (hornSound.ts); each file loads alone. */
const PARTIALS = 24;
const FALL = 0.75;
/** The discs start so flat, and reach their tone in this time (s). */
const FLAT = 0.965;
const RISE = 0.035;
/** Seconds in which a horn ends that is cut off. */
const CUT = 0.015;

interface Sound {
  readonly sources: readonly OscillatorNode[];
  /** The key is up. */
  readonly release: () => void;
}
interface Voice extends Sound {
  readonly fade: GainNode;
}

export function createOwnHorn(ctx: BaseAudioContext, output: AudioNode) {
  let voice: Voice | undefined;
  let disc: PeriodicWave | undefined;

  const gain = (value: number, to: AudioNode) => {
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

  function wave(): PeriodicWave {
    if (disc) return disc;
    const real = new Float32Array(PARTIALS + 1);
    const imag = real.map((_, n) => (n > 0 ? n ** -FALL : 0));
    disc = ctx.createPeriodicWave(real, imag);
    return disc;
  }

  function discs(horn: DiscHorn, shortest: number, to: AudioNode): Sound {
    const { tones, thin, ring, dull, level, attack, release, most } = horn;
    const from = ctx.currentTime;
    const press = gain(0, to);
    const steel = filter("peaking", ring.hz, ring.q, filter("lowpass", dull, 0.5, press));
    steel.gain.value = ring.gain;
    const body = filter("highpass", thin, 0.6, steel);
    const sources = tones.map((hz) => {
      const source = ctx.createOscillator();
      source.setPeriodicWave(wave());
      source.frequency.setValueAtTime(FLAT * hz, from);
      source.frequency.linearRampToValueAtTime(hz, from + RISE);
      source.connect(body);
      source.start(from);
      return source;
    });
    /** The horn is loud until this time, and then falls silent. */
    function until(end: number) {
      press.gain.setValueAtTime(level, end);
      press.gain.linearRampToValueAtTime(0, end + release);
      for (const source of sources) source.stop(end + release);
    }
    press.gain.setValueAtTime(0, from);
    press.gain.linearRampToValueAtTime(level, from + attack);
    until(from + most);
    let held = true;
    return {
      sources,
      release() {
        // Only the first one counts: a second one in the fade would make the horn loud again.
        if (!held) return;
        held = false;
        const end = Math.max(ctx.currentTime, from + shortest);
        if (end >= from + most) return;
        press.gain.cancelScheduledValues(end);
        until(end);
      },
    };
  }

  function tune({ wave: type, octave, band, ...horn }: TuneHorn, to: AudioNode): Sound {
    const from = ctx.currentTime;
    const press = gain(0, to);
    const throat = filter(band.type, band.hz, band.q, press);
    const parts = [
      { type, times: 1, share: 1 },
      { type: "sine", times: 2, share: octave },
    ] as const;
    const heard = parts.filter(({ share }) => share > 0);
    let end = from;
    const sources = heard.map(({ type, times, share }) => {
      const source = ctx.createOscillator();
      source.type = type;
      source.connect(gain(share, throat));
      for (const { at, hz, glides } of horn.notes) {
        let reached = from + at;
        source.frequency.setValueAtTime(times * hz, reached);
        for (const [next, seconds] of glides) {
          reached += seconds;
          source.frequency.linearRampToValueAtTime(times * next, reached);
        }
      }
      source.start(from);
      return source;
    });
    for (const { at, seconds, level } of horn.notes) {
      const loud = horn.level * level;
      end = from + at + seconds;
      press.gain.setValueAtTime(0, from + at);
      press.gain.linearRampToValueAtTime(loud, from + at + horn.attack);
      press.gain.setValueAtTime(loud, end - horn.release);
      press.gain.linearRampToValueAtTime(0, end);
    }
    for (const source of sources) source.stop(end);
    return { sources, release: () => undefined };
  }

  function start(id: HornId, least: number, to: AudioNode): Sound {
    const horn = ownHornOf(id);
    if (horn.kind === "discs") return discs(horn, Math.max(horn.least, least), to);
    if (horn.kind === "tune") return tune(horn, to);
    return { sources: ringBell(ctx, to, BELL.strokes, 1), release: () => undefined };
  }

  function cut(): void {
    if (!voice) return;
    const { fade, sources } = voice;
    const now = ctx.currentTime;
    fade.gain.setValueAtTime(1, now);
    fade.gain.linearRampToValueAtTime(0, now + CUT);
    for (const source of sources) source.stop(now + CUT);
    voice = undefined;
  }

  return {
    /** The key goes down. `least` is the shortest time (s), where it is longer than that of the horn. */
    play(id: HornId, least = 0): void {
      cut();
      const fade = gain(1, output);
      const next: Voice = { fade, ...start(id, least, fade) };
      // The tones of the bell end one after the other; the first is the last to go.
      const [longest] = next.sources as [OscillatorNode];
      longest.onended = () => {
        fade.disconnect();
        if (voice === next) voice = undefined;
      };
      voice = next;
    },
    /** The key is up: the horn ends, but not before its shortest time. */
    release(): void {
      voice?.release();
    },
    /** Ends it at once: mute, hidden page. */
    cut,
  };
}
