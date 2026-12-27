// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-067: the text with the length and the time of a jump, and the longest one so far. */
import { say } from "../text/language";

/** A shorter jump (m) is only a hop. */
const HOP = 3;

export interface Jump {
  readonly length: number;
  readonly seconds: number;
}

/** `show` puts the text on the page (notes.ts), and asks for it again in another language. */
export function createJumpNotice(show: (text: () => string) => void) {
  let longest: Jump | undefined;
  return {
    /** The longest jump since the page loaded. */
    get longest() {
      return longest;
    },
    land({ length, seconds }: Jump) {
      if (length < HOP) return;
      const jump = { length, seconds };
      const best = longest && length <= longest.length ? longest : undefined;
      longest = best ?? jump;
      show(() =>
        best
          ? say().jump.next({ ...jump, best: best.length, bestSeconds: best.seconds })
          : say().jump.longest(jump),
      );
    },
  };
}
