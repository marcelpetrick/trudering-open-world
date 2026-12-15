// SPDX-License-Identifier: GPL-3.0-or-later
/** Audio settings from the page: mute by default under automation, volume, the M key. Pure. */

export const MASTER_VOLUME = 0.7;
const MUTE_KEY = "KeyM";

/**
 * True if the game starts muted. ?mute=1 (or true) mutes and ?mute=0 (or false) plays.
 * Otherwise a browser under automation (navigator.webdriver) starts muted, so test runs stay silent.
 */
export function initialMuted(search: string, webdriver: boolean): boolean {
  const value = new URLSearchParams(search).get("mute");
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return webdriver;
}

/** Master volume 0..1 from ?volume=, else the default. */
export function volumeFromSearch(search: string): number {
  const raw = new URLSearchParams(search).get("volume")?.trim() ?? "";
  const value = Number(raw);
  if (raw === "" || !Number.isFinite(value)) return MASTER_VOLUME;
  return Math.min(1, Math.max(0, value));
}

export interface KeyPress {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

/** A plain press of M (no repeat, no modifier) toggles the sound. */
export function isMuteToggle(key: KeyPress): boolean {
  return key.code === MUTE_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}
