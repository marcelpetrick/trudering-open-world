// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: a hit on a traffic car sounds by its strength: a slow one is a dull knock, a faster one
 * crunches, and a hard one breaks glass too. The voices are the ones of crash.ts.
 */
import type { CrashKind } from "./crash";

export interface CrashVoice {
  readonly kind: CrashKind;
  readonly gain: number;
}

/** Below KNOCK (m/s, 15 km/h) metal only knocks; from HARD (50 km/h) glass breaks with it. */
const KNOCK = 15 / 3.6;
const HARD = 50 / 3.6;
const GLASS_SHARE = 0.5;

/** The voices of one contact at `speed` (m/s), the loudest first. */
export function crashMix(sound: CrashVoice | undefined, speed: number): CrashVoice[] {
  if (!sound) return [];
  if (sound.kind !== "metal") return [sound];
  if (speed < KNOCK - 1e-9) return [{ ...sound, kind: "ground" }];
  if (speed < HARD - 1e-9) return [sound];
  return [sound, { kind: "glass", gain: GLASS_SHARE * sound.gain }];
}
