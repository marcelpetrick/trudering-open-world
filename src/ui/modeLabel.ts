// SPDX-License-Identifier: GPL-3.0-or-later
// The mode for screen readers. The speed and a note such as "Repairing" are elements of their own:
// with a note, or with the speed while the speedometer does not show it, the mode is on the screen
// too (REQ-030, REQ-064, REQ-079, index.html).

const BETWEEN = " · ";

/** Writes the text of hudText() and what follows it; does nothing when it is there already. */
export function showMode(label: HTMLElement, text: string): void {
  if (label.textContent === text) return;
  const [name = "", ...parts] = text.split(BETWEEN);
  label.replaceChildren(
    name,
    ...parts.map((part) => {
      const element = label.ownerDocument.createElement("span");
      element.className = part.endsWith(" km/h") ? "mode-speed" : "mode-note";
      element.textContent = BETWEEN + part;
      return element;
    }),
  );
}
