// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-072: the key help of the HUD with its keys as key caps, so it is read at a glance. The caps have
 * the keys that are set (REQ-106); the words of each entry are in src/text.
 */
import type { KeyId } from "../input/keyTable";
import { NO_KEY, keyNow, say } from "../text/language";
import type { LineEntry } from "./controls";

const BETWEEN = " · ";
const WAYS = ["forward", "left", "back", "right"] as const;

/** The actions of the entries that are not one action with the same name. */
const ACTIONS_OF: Readonly<Record<Exclude<LineEntry, KeyId> | "jump", readonly KeyId[]>> = {
  ...{ walk: WAYS, flight: WAYS, hop: WAYS },
  ...{ drive: ["forward", "back"], steer: ["left", "right"] },
  ...{ leave: ["enter"], land: ["fly"], bounce: ["run"], getOff: ["pogo"], goOut: ["use"] },
  // These have no cap: the mouse does the one, and the words of the other name its key.
  ...{ look: [], jump: [] },
};
/** The actions of an entry of the line. */
export const actionsOf = (entry: LineEntry): readonly KeyId[] =>
  entry in ACTIONS_OF ? ACTIONS_OF[entry as keyof typeof ACTIONS_OF] : [entry as KeyId];

/** The key cap of an entry: "F", "W/S", and "WASD" for the four ways while each has one sign. */
export function capOf(entry: LineEntry): string {
  const names = actionsOf(entry).map(keyNow);
  if (names.every((name) => name === NO_KEY)) return names.length > 0 ? NO_KEY : "";
  const word = names.length > 2 && names.every((name) => name.length === 1);
  return names.join(word ? "" : "/");
}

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
    const next = entries.map((entry) => ({ key: capOf(entry), words: line[entry] }));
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
