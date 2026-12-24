// SPDX-License-Identifier: GPL-3.0-or-later
/** Audio settings from the page: mute by default under automation, volume, the U key. Pure. */

export const MASTER_VOLUME = 0.7;
/** Turns the sound off and on (A-62): M opens the big map. */
export const MUTE_KEY = "KeyU";
/** The viewer's mute choice in localStorage: "1" muted, "0" sound on. */
export const MUTE_STORAGE_KEY = "trudering-open-world.muted";

/**
 * True if the game starts muted. ?mute=1 (or true) mutes and ?mute=0 (or false) plays.
 * Otherwise the viewer's stored choice counts, and without one a browser under automation
 * (navigator.webdriver) starts muted, so test runs stay silent.
 */
export function initialMuted(search: string, webdriver: boolean, stored?: boolean): boolean {
  const value = new URLSearchParams(search).get("mute");
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return stored ?? webdriver;
}

/**
 * The stored mute choice, or undefined without one. The storage comes from a getter, because
 * reading window.localStorage itself throws where the browser blocks storage.
 */
export function readStoredMute(storage: () => Pick<Storage, "getItem">): boolean | undefined {
  try {
    const value = storage().getItem(MUTE_STORAGE_KEY);
    return value === "1" ? true : value === "0" ? false : undefined;
  } catch {
    return undefined;
  }
}

/** Stores the mute choice; false if the browser refused (blocked or full storage). */
export function storeMute(storage: () => Pick<Storage, "setItem">, muted: boolean): boolean {
  try {
    storage().setItem(MUTE_STORAGE_KEY, muted ? "1" : "0");
    return true;
  } catch {
    return false;
  }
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

/** A plain press of U (no repeat, no modifier) toggles the sound. */
export function isMuteToggle(key: KeyPress): boolean {
  return key.code === MUTE_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}
