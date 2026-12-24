// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-072: the key help of the HUD with its keys as key caps, so it is read at a glance. */

/** The first word of an entry, when it is a key: a letter, a pair of letters, WASD or a name. */
const KEY = /^(WASD|[A-Z](?:\/[A-Z])?|Shift|Space)(?= )/;
const BETWEEN = " · ";

/** Each entry of "WASD walk · … · H help" as its key, "" without one, and the rest. */
export function keyParts(text: string): (readonly [key: string, words: string])[] {
  return text.split(BETWEEN).map((entry) => {
    const key = KEY.exec(entry)?.[0] ?? "";
    return [key, entry.slice(key.length)];
  });
}

/** Shows such a line in the element; the text of the element stays the same. */
export function createKeyLine(element: HTMLElement): (text: string) => void {
  const document = element.ownerDocument;
  const make = (tag: string, text: string) => {
    const made = document.createElement(tag);
    made.textContent = text;
    return made;
  };
  let shown: string | undefined;
  return (text) => {
    if (text === shown) return;
    shown = text;
    element.replaceChildren(
      ...keyParts(text).map(([key, words], index) => {
        const entry = make("span", index > 0 ? BETWEEN : "");
        if (key) entry.append(make("kbd", key));
        entry.append(make("span", words));
        return entry;
      }),
    );
  };
}
