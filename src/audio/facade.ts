// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The game's handle on the sound. It creates the audio graph only on a user gesture
 * (browser autoplay rules) and never while muted, so muted test runs open no audio device.
 */
import type { AudioCarState } from "./car";
import type { Surface } from "./footsteps";

/** Fly is a view on top of walking or driving, so the sound follows the ground mode. */
export type AudioMode = "walk" | "car";

export interface AudioApi {
  update(state: AudioCarState, dt: number): void;
  footstep(surface: Surface, intensity: number): void;
  setMode(mode: AudioMode): void;
  mute(muted: boolean): void;
}

/** A started sound that can be woken again (a context suspended by the browser or the system). */
export interface StartedAudio extends AudioApi {
  wake(): void;
  /** Pauses the audio clock to save CPU and battery; wake() brings it back. */
  suspend(): void;
}

export interface GameAudio extends AudioApi {
  /** Call on every user gesture (key, pointer or touch); starts the sound, later wakes it. */
  unlock(): void;
  /** Call when the page is hidden or shown (a hidden tab draws no frames, so no updates come). */
  setHidden(hidden: boolean): void;
  /** Flips mute and returns the new state. */
  toggleMute(): boolean;
  readonly muted: boolean;
  readonly started: boolean;
}

export function createGameAudio(start: () => StartedAudio, startMuted: boolean): GameAudio {
  let api: StartedAudio | undefined;
  let muted = startMuted;
  let hidden = false;
  let failed = false;
  let mode: AudioMode = "walk";
  /** Muted by the player or hidden by the browser: no sound and no CPU use. */
  const silent = () => muted || hidden;
  const apply = () => {
    if (!api) return;
    api.mute(silent());
    if (silent()) api.suspend();
    else api.wake();
  };
  const mute = (next: boolean) => {
    muted = next;
    apply();
  };
  return {
    update: (state, dt) => api?.update(state, dt),
    footstep: (surface, intensity) => api?.footstep(surface, intensity),
    setMode(next) {
      mode = next;
      api?.setMode(mode);
    },
    mute,
    setHidden(next) {
      hidden = next;
      apply();
    },
    unlock() {
      if (silent() || failed) return;
      if (api) {
        api.wake();
        return;
      }
      try {
        api = start();
      } catch {
        // No Web Audio, or the browser refused: the game stays silent and does not retry.
        failed = true;
        return;
      }
      api.mute(false);
      api.setMode(mode);
    },
    toggleMute() {
      mute(!muted);
      return muted;
    },
    get muted() {
      return muted;
    },
    get started() {
      return api !== undefined;
    },
  };
}
