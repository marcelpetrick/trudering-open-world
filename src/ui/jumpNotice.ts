// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-067: a short notice with the length and the time of a jump, and the longest one so far. */
import type { OverlayElement } from "../street/overlay";
import { say } from "../text/language";

/** How long the notice stays on screen. */
export const JUMP_MS = 4000;
/** A shorter jump (m) is only a hop. */
const HOP = 3;

export interface Jump {
  readonly length: number;
  readonly seconds: number;
}

/** Pass `() => document.createElement("div")` and what puts it with the other notices (index.html). */
export function createJumpNotice<E extends OverlayElement>(
  create: () => E,
  mount: (element: E) => void,
) {
  const notice = create();
  notice.id = "jump-notice";
  Object.assign(notice.style, { display: "none" });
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
      const best = longest && length <= longest.length ? longest : undefined;
      notice.textContent = best
        ? say().jump.next({ ...jump, best: best.length, bestSeconds: best.seconds })
        : say().jump.longest(jump);
      longest = best ?? jump;
      Object.assign(notice.style, { display: "block" });
      shownAt = now;
    },
    update(now: number) {
      if (now - shownAt >= JUMP_MS) Object.assign(notice.style, { display: "none" });
    },
  };
}
