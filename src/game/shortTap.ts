// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-071 (CR-12): a short tap of a key that also walks. While the key is down, nobody knows yet what
 * it is: it walks from 200 ms on, and going up before that is a tap. Pure; the times are those of the
 * key events, in ms, so that a slow picture does not turn a tap into a step.
 */

/** A press this long is no tap any more. */
export const TAP_MS = 200;

export function createShortTap() {
  let since: number | undefined;
  /** The game knows already that the key is held. */
  let told = false;
  return {
    down(time: number) {
      since = time;
      told = false;
    },
    /** Once per step: true at the first one that finds the key held. */
    tick(now: number): boolean {
      if (since === undefined || told || now - since < TAP_MS) return false;
      told = true;
      return true;
    },
    /** The key goes up: true for a tap. */
    up(time: number): boolean {
      const tap = since !== undefined && time - since < TAP_MS;
      since = undefined;
      return tap;
    },
    /** It is no tap, whatever comes. */
    end() {
      since = undefined;
    },
  };
}

/** Inputs that take no text, so the keys still play. */
const NO_TEXT = new Set(["button", "checkbox", "radio", "range"]);

/** True when the keys typed at this element are its text. */
export function typing(target: unknown): boolean {
  if (!target) return false;
  const { tagName, type, isContentEditable } = target as {
    tagName?: string;
    type?: string;
    isContentEditable?: boolean;
  };
  if (tagName === "INPUT") return !NO_TEXT.has(type as string);
  return tagName === "TEXTAREA" || tagName === "SELECT" || isContentEditable === true;
}
