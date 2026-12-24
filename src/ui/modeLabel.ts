// SPDX-License-Identifier: GPL-3.0-or-later
// The mode in the HUD line. Its speed is an element of its own: while the speedometer shows, only
// screen readers get it there (REQ-064, speedometer.css).

const SPEED = / · \d+ km\/h/;

/** Writes the text of hudText() and what follows it; does nothing when it is there already. */
export function showMode(label: HTMLElement, text: string): void {
  if (label.textContent === text) return;
  const found = SPEED.exec(text);
  if (!found) {
    label.replaceChildren(text);
    return;
  }
  const speed = label.ownerDocument.createElement("span");
  speed.className = "mode-speed";
  [speed.textContent] = found;
  const rest = text.slice(found.index + speed.textContent.length);
  label.replaceChildren(text.slice(0, found.index), speed, ...(rest ? [rest] : []));
}
