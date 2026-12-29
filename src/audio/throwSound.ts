// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: the sounds of the balloons that the player drops and shoots, and REQ-092: the
 * leaves when an animal runs off. REQ-102: the bang at the edge of the map. REQ-105: the door of the
 * tank garage. All made in code; they load after the start.
 */
import type { OneShots } from "./oneShots";
import type { Random } from "./random";

export type ThrowSound =
  "splash" | "splat" | "shot" | "drop" | "loaded" | "canopy" | "bang" | "shutter";

/** Level of a balloon at a distance in metres: 1 near, a quarter far away, 0 beyond 200 m. */
export function throwLevel(distance: number): number {
  if (!(distance <= 200)) return 0;
  return Math.min(1, Math.max(0.25, 12 / distance));
}

/** Level of leaves at a distance in metres; 0 beyond 40 m. */
export function rustleLevel(distance: number): number {
  return distance <= 40 ? 1 / (1 + distance / 8) : 0;
}

/** After the splash so many drops fall: the first and the last begin at these times (s). */
const DROPS = { count: 5, from: 0.05, to: 0.31, seconds: 0.04, level: 0.1 } as const;
/** The door of the garage: so many slats go over its drum in so many seconds (rollout.ts). */
const SHUTTER = { count: 20, seconds: 2.95 } as const;
/** So many animals are heard at a time, each for so long (s). */
const MOST_RUSTLES = 2;
const RUSTLE = { attack: 0.02, decay: 0.33 } as const;

export function createThrowSounds(
  ctx: BaseAudioContext,
  { burst, thump }: OneShots,
  random: Random,
) {
  const sounds: Readonly<Record<ThrowSound, (now: number, level: number) => void>> = {
    splash: (now, level) => {
      burst(now, "bandpass", 1800, 0.8, 0.5 * level, 0.003, 0.75, [500, 0.25]);
      const { count, from, to, seconds } = DROPS;
      for (let i = 0; i < count; i++) {
        const hz = 700 + 700 * random();
        const at = from + ((to - from) * (i + random())) / count;
        thump(now + at, hz, 1.5 * hz, DROPS.level * level, seconds);
      }
    },
    splat: (now, level) => {
      thump(now, 160, 60, 0.6 * level, 0.09);
      burst(now, "lowpass", 900, 0.7, 0.5 * level, 0.002, 0.06);
      burst(now + 0.04, "bandpass", 1200, 3, 0.4 * level, 0.004, 0.1);
    },
    shot: (now, level) => {
      thump(now, 110, 45, 0.7 * level, 0.15);
      burst(now, "lowpass", 500, 0.7, 0.5 * level, 0.002, 0.12);
    },
    drop: (now, level) => {
      thump(now, 500, 250, 0.15 * level, 0.12);
    },
    loaded: (now, level) => {
      for (const at of [0, 0.06]) {
        burst(now + at, "bandpass", 2500, 1.5, 0.12 * level, 0.001, 0.015);
      }
    },
    // A sheet of cloth takes a moment to fill with air.
    canopy: (now, level) => {
      burst(now, "bandpass", 600, 0.7, 0.1 * level, 0.05, 0.55);
    },
    // REQ-102: a crack, a deep blow, and a rumble that rolls away with what it has thrown.
    bang: (now, level) => {
      burst(now, "highpass", 1500, 0.7, 0.3 * level, 0.001, 0.06);
      thump(now, 95, 28, 0.75 * level, 0.5);
      burst(now, "lowpass", 700, 0.7, 0.55 * level, 0.002, 0.35);
      burst(now + 0.05, "lowpass", 260, 0.7, 0.4 * level, 0.06, 1.1);
    },
    // REQ-105: slats of metal clack over a drum, one after the other, and the last one stops the door.
    shutter: (now, level) => {
      const { count, seconds } = SHUTTER;
      for (let i = 0; i < count; i++) {
        const at = now + ((i + 0.3 * random()) * seconds) / count;
        burst(at, "bandpass", 900 + 500 * random(), 2.5, 0.35 * level, 0.003, 0.11);
        thump(at, 170, 120, 0.12 * level, 0.09);
      }
      thump(now + seconds, 110, 60, 0.5 * level, 0.18);
    },
  };
  /** When the animals that are heard now are over. */
  let rustles: number[] = [];

  return {
    /** A sound of a balloon at a level 0..1 (throwLevel). */
    burst(kind: ThrowSound, level: number): void {
      if (level > 0) sounds[kind](ctx.currentTime, Math.min(1, level));
    },
    /** An animal runs off, heard at a level 0..1 (rustleLevel). */
    rustle(level: number): void {
      const now = ctx.currentTime;
      rustles = rustles.filter((end) => end > now);
      if (!(level > 0) || rustles.length >= MOST_RUSTLES) return;
      const { attack, decay } = RUSTLE;
      rustles.push(now + attack + decay);
      burst(now, "bandpass", 1800, 0.7, 0.05 * Math.min(1, level), attack, decay);
    },
  };
}
