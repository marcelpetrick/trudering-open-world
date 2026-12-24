// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-067: a short notice with the length and the time of a jump, and the longest one so far. */
import type { OverlayElement } from "../street/overlay";

/** How long the notice stays on screen. */
export const JUMP_MS = 4000;
/** A shorter jump (m) is only a hop. */
const HOP = 3;

export interface Jump {
  readonly length: number;
  readonly seconds: number;
}

const measure = ({ length, seconds }: Jump) => `${length.toFixed(1)} m in ${seconds.toFixed(1)} s`;

/** Pass `() => document.createElement("div")` and `(element) => document.body.append(element)`. */
export function createJumpNotice<E extends OverlayElement>(
  create: () => E,
  mount: (element: E) => void,
) {
  const notice = create();
  notice.id = "jump-notice";
  Object.assign(notice.style, {
    position: "fixed",
    // Below the panel at the top.
    top: "max(26%, 12.5rem)",
    left: "50%",
    transform: "translateX(-50%)",
    padding: "0.5em 1em",
    borderRadius: "0.375rem",
    background: "rgba(16, 24, 32, 0.8)",
    color: "#ffffff",
    font: "bold 1.125rem system-ui, sans-serif",
    textAlign: "center",
    // REQ-072: a large text wraps in a narrow window.
    width: "max-content",
    maxWidth: "calc(100vw - 1rem)",
    boxSizing: "border-box",
    display: "none",
    pointerEvents: "none",
    zIndex: "20",
  });
  mount(notice);
  let longest: Jump | undefined;
  let shownAt = -Infinity;
  return {
    /** The longest jump since the page loaded. */
    get longest() {
      return longest;
    },
    land({ length, seconds }: Jump, now: number) {
      if (length < HOP) return;
      const jump = { length, seconds };
      const record = !longest || length > longest.length;
      notice.textContent = record
        ? `Longest jump: ${measure(jump)}`
        : `Jump: ${measure(jump)} · longest: ${measure(longest as Jump)}`;
      if (record) longest = jump;
      Object.assign(notice.style, { display: "block" });
      shownAt = now;
    },
    update(now: number) {
      if (now - shownAt >= JUMP_MS) Object.assign(notice.style, { display: "none" });
    },
  };
}
