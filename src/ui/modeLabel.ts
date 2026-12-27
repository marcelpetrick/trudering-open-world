// SPDX-License-Identifier: GPL-3.0-or-later
// The mode for screen readers. The speed and a note such as "Repairing" are elements of their own:
// with a note, or with the speed while the speedometer does not show it, the mode is on the screen
// too (REQ-030, REQ-064, REQ-079, index.html).

/** The words of the line; what is missing or empty has no place in it. */
export interface ModeWords {
  readonly name: string;
  readonly speed?: string | undefined;
  readonly note?: string | undefined;
}

const BETWEEN = " · ";

/** Writes the words; does nothing when they are there already. */
export function showMode(label: HTMLElement, { name, speed, note }: ModeWords): void {
  const parts = [
    ["mode-speed", speed],
    ["mode-note", note],
  ].flatMap(([look, words]) => (words ? [{ look, text: BETWEEN + words }] : []));
  if (label.textContent === name + parts.map(({ text }) => text).join("")) return;
  label.replaceChildren(
    name,
    ...parts.map(({ look = "", text }) => {
      const element = label.ownerDocument.createElement("span");
      element.className = look;
      element.textContent = text;
      return element;
    }),
  );
}
