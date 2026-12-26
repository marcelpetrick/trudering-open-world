// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-082: a car under the tank crunches as long as it gets flatter: the crash sounds of crash.ts,
 * one after the other. A slow tank is as loud as a fast one, because its weight does the work.
 */
import { pressed, type Press } from "../cars/press";
import type { CrashKind } from "./crash";

/** One crunch for each share of a car that is newly flat, and so long (s) between two of them. */
const SHARE = 0.07;
const APART = 0.12;
const CRUNCHES: readonly (readonly [CrashKind, number])[] = [
  ["metal", 0.9],
  ["glass", 0.6],
  ["ground", 0.8],
];

export function createPressing(play: (kind: CrashKind, gain: number) => void) {
  /** What of each car was heard already. */
  const heard = new WeakMap<Press, { version: number; share: number }>();
  let next = 0;
  let quiet = 0;
  return {
    /** The cars as they are now, `seconds` after the last call. */
    step(cars: readonly { readonly press?: Press | undefined }[], seconds: number): void {
      quiet -= seconds;
      for (const { press } of cars) {
        if (!press || quiet > 1e-9) continue;
        const before = heard.get(press) ?? { version: 0, share: 0 };
        if (before.version === press.version) continue;
        const share = pressed(press);
        const loud = share - before.share >= SHARE;
        heard.set(press, { version: press.version, share: loud ? share : before.share });
        if (!loud) continue;
        play(...(CRUNCHES[next % CRUNCHES.length] as (typeof CRUNCHES)[number]));
        next += 1;
        quiet = APART;
      }
    },
  };
}
