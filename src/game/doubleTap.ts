// SPDX-License-Identifier: GPL-3.0-or-later
/** A key tapped twice (REQ-071). Pure; the times are those of the key events, in ms. */

/** The second press comes at most this long after the first one. */
export const DOUBLE_TAP_MS = 350;

/** What a press of a key was: a first or second tap, the held second tap, or neither. */
export type Tap = "first" | "second" | "held" | "other";

export function createDoubleTap(key: string) {
  let last = -Infinity;
  let holding = false;
  const reset = () => {
    last = -Infinity;
    holding = false;
  };
  return {
    /** Every key press goes in here; `repeat` is that of the held key. */
    down(code: string, repeat: boolean, time: number): Tap {
      if (code !== key) {
        if (!repeat) reset();
        return "other";
      }
      if (repeat) return holding ? "held" : "other";
      const second = time - last <= DOUBLE_TAP_MS;
      reset();
      holding = second;
      if (second) return "second";
      last = time;
      return "first";
    },
    reset,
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
