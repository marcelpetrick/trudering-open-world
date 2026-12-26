// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The short hint of the car call (REQ-071): why the car does not come. It also says when a newer
 * release is there (REQ-080). Its place is in index.html. It is a status region that stays in the
 * page, so a screen reader announces it.
 */

/** How long a hint stays, in ms. */
export const HINT_MS = 3000;
/** So long stays a hint that asks the player to do something (REQ-080). */
export const LONG_HINT_MS = 10_000;

export function createCallHint(parent: HTMLElement) {
  const hint = parent.ownerDocument.createElement("div");
  hint.setAttribute("id", "call-hint");
  hint.setAttribute("role", "status");
  parent.append(hint);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    show(text: string, ms = HINT_MS): void {
      clearTimeout(timer);
      hint.textContent = text;
      timer = setTimeout(() => (hint.textContent = ""), ms);
    },
  };
}
