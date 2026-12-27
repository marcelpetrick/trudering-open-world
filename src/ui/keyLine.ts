// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-072: the key help of the HUD with its keys as key caps, so it is read at a glance. */
import { say } from "../text/language";
import type { LineEntry } from "./controls";

const BETWEEN = " · ";

/** Shows a line of keys in the element, in the language of now. */
export function createKeyLine(element: HTMLElement): (entries: readonly LineEntry[]) => void {
  const document = element.ownerDocument;
  const make = (tag: string, text: string) => {
    const made = document.createElement(tag);
    made.textContent = text;
    return made;
  };
  let shown: string | undefined;
  return (entries) => {
    const { line } = say();
    const next = entries.map((entry) => line[entry]);
    const text = JSON.stringify(next);
    if (text === shown) return;
    shown = text;
    element.replaceChildren(
      ...next.map(({ key, words }, index) => {
        const part = make("span", index > 0 ? BETWEEN : "");
        if (key) part.append(make("kbd", key));
        part.append(make("span", key ? ` ${words}` : words));
        return part;
      }),
    );
  };
}
