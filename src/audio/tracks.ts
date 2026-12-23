// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rattle of the tank tracks (REQ-058): a band of metal noise that every link chops, over a low
 * hum. Faster tracks rattle quicker, brighter and louder. Pure numbers first, then the nodes.
 */
import { finite } from "./finite";

/** Length of a link in metres: that many links a second hit the wheels. */
const LINK = 0.18;
/** From this speed (m/s) on the rattle is at full level: 60 km/h. */
const FULL_SPEED = 60 / 3.6;
/** Below this speed (m/s) the tracks are silent. */
const SILENT_SPEED = 0.05;
const LEVEL = 0.16;
const HUM_LEVEL = 0.5;
/** Time constant of all changes, in seconds; the nodes stop eight of them after the end. */
const SMOOTH = 0.05;
const FADE = 8 * SMOOTH;

/** Loudness 0 to 1 at a track speed in m/s; 0 without tracks. */
export function trackLevel(speed: number | undefined): number {
  const pace = Math.abs(finite(speed ?? 0));
  return pace < SILENT_SPEED ? 0 : 0.25 + 0.75 * Math.min(1, pace / FULL_SPEED);
}

export function trackVoice(speed: number) {
  const pace = Math.abs(finite(speed));
  const share = Math.min(1, pace / FULL_SPEED);
  return { hz: pace / LINK, bandHz: 700 + 1100 * share, gain: LEVEL * trackLevel(pace) };
}

/** The rattle in an audio graph; `noise` is a loop of white noise. Call play() once per frame. */
export function createTrackRattle(ctx: BaseAudioContext, output: AudioNode, noise: AudioBuffer) {
  function start() {
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(output);
    // The links open and close this gate; its edges are round, so it does not click.
    const gate = ctx.createGain();
    gate.gain.value = 0.5;
    gate.connect(level);
    const depth = ctx.createGain();
    depth.gain.value = 0.45;
    depth.connect(gate.gain);
    const links = ctx.createOscillator();
    links.type = "triangle";
    links.connect(depth);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 1.1;
    band.connect(gate);
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(band);
    const humLevel = ctx.createGain();
    humLevel.gain.value = HUM_LEVEL;
    humLevel.connect(level);
    const hum = ctx.createOscillator();
    hum.type = "triangle";
    hum.connect(humLevel);
    links.onended = () => level.disconnect();
    for (const node of [links, source, hum]) node.start();
    return { level, links, band, source, hum };
  }
  let playing: ReturnType<typeof start> | undefined;

  return {
    /** The speed of the faster track in m/s, or undefined without tracks. */
    play(speed: number | undefined): void {
      const now = ctx.currentTime;
      if (speed === undefined) {
        if (!playing) return;
        const { level, links, source, hum } = playing;
        level.gain.setTargetAtTime(0, now, SMOOTH);
        for (const node of [links, source, hum]) node.stop(now + FADE);
        playing = undefined;
        return;
      }
      playing ??= start();
      const { hz, bandHz, gain } = trackVoice(speed);
      playing.links.frequency.setTargetAtTime(hz, now, SMOOTH);
      playing.hum.frequency.setTargetAtTime(hz / 2, now, SMOOTH);
      playing.band.frequency.setTargetAtTime(bandHz, now, SMOOTH);
      playing.level.gain.setTargetAtTime(gain, now, SMOOTH);
    },
  };
}
