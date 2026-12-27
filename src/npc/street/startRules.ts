// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: the small rules of the street life that the start code needs too: when a crash is a new
 * one, who speaks Polish, and how often a short shout sounds. They stand apart, so that the start
 * code does not load the rest (A-88). Pure.
 */
import { createRng, mixSeed } from "../../rng";

/** Simulated seconds are sums of steps: a limit holds with this much on top of it. */
export const ROUNDING = 1e-6;

/** Contacts with a car belong to one crash until this long (s) after the last one ... */
export const SAME_CRASH_SECONDS = 8;
/** ... and as long as its driver is outside. `since`: seconds since the last contact. */
export const sameCrash = (since: number, outside: boolean): boolean =>
  outside || since <= SAME_CRASH_SECONDS + ROUNDING;

/** One in so many speakers is Polish. */
const POLISH = 6;
/** The language goes with the id, so a person never changes it. */
export const isPolish = (id: number): boolean => createRng(mixSeed(88, id)).int(POLISH) === 0;

/** The short shout number `line` of `count`, or the one after it when `last` was the same. */
export const otherLine = (line: number, last: number, count: number): number =>
  line === last ? (line + 1) % count : line;

/** Short shouts sound at most each SHOUT_GAP s, and at most twice in SHOUT_PAIR s. */
export const SHOUT_GAP = 0.35;
export const SHOUT_PAIR = 1.5;

/** Says for each short shout if it sounds, too; its bubble shows in any case. */
export function createShoutGate(): (time: number) => boolean {
  let last = -Infinity;
  let before = -Infinity;
  return (time) => {
    const now = time + ROUNDING;
    if (now - last < SHOUT_GAP || now - before < SHOUT_PAIR) return false;
    before = last;
    last = time;
    return true;
  };
}

/** Plays the sound of a short shout, unless there were too many just now. One for each layer. */
export function gateShouts<Event extends { readonly time: number }>(
  play: (event: Event) => void,
): (event: Event) => void {
  const open = createShoutGate();
  return (event) => {
    if (open(event.time)) play(event);
  };
}
