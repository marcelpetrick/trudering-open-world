// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The short hint of the car call (REQ-071): why the car does not come. Its place is in
 * index.html. It is a status region that stays in the page, so a screen reader announces it.
 */

/** How long a hint stays, in ms. */
export const HINT_MS = 3000;

export function createCallHint(parent: HTMLElement) {
  const hint = parent.ownerDocument.createElement("div");
  hint.setAttribute("id", "call-hint");
  hint.setAttribute("role", "status");
  parent.append(hint);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    show(text: string): void {
      clearTimeout(timer);
      hint.textContent = text;
      timer = setTimeout(() => (hint.textContent = ""), HINT_MS);
    },
  };
}
