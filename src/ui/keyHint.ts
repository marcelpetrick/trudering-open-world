// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079, A-82: the most important keys of a state, the first time that a player walks, drives or
 * flies. The line goes after 10 s or when the keys were used, and the browser remembers it. Every
 * key is in the help; screen readers get the whole line from the HUD (#controls). Its place and its
 * fade are in index.html.
 */
import type { Mode } from "../game/mode";
import { onLanguage } from "../text/language";
import { KEY_ROWS, type LineEntry } from "./controls";
import { createKeyLine } from "./keyLine";

/** Entries of the key line of each state (controls.ts); the last one ends the state. */
export const FIRST_KEYS: Readonly<Record<Mode, readonly LineEntry[]>> = {
  walk: ["walk", "run", "look", "enter"],
  car: ["drive", "steer", "handbrake", "leave"],
  fly: ["flight", "climb", "sink", "land"],
};
/** The states that the player has seen, with a space between them. */
export const KEYS_SEEN = "trudering-open-world.keys-seen";
export const KEY_HINT_MS = 10_000;

export interface KeyHintOptions {
  readonly storage: () => Pick<Storage, "getItem" | "setItem">;
  /** A touch screen shows no keys. */
  readonly touch: () => boolean;
}

/** Adds the hidden line in front of the footer. */
export function createKeyHint(footer: HTMLElement, { storage, touch }: KeyHintOptions) {
  const document = footer.ownerDocument;
  const element = document.createElement("p");
  element.setAttribute("id", "key-hint");
  element.setAttribute("aria-hidden", "true");
  footer.before(element);
  const write = createKeyLine(element);
  let seen: string[] = [];
  try {
    seen = (storage().getItem(KEYS_SEEN) ?? "").split(" ").filter(Boolean);
  } catch {
    // Blocked storage: each state shows once per visit.
  }
  let entries: readonly LineEntry[] = [];
  onLanguage(() => write(entries));
  let started = false;
  let mode: Mode | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The keys of each entry that the player has not used yet. */
  let unused: (readonly string[])[] = [];

  function hide() {
    clearTimeout(timer);
    unused = [];
    element.className = "gone";
  }
  function show() {
    hide();
    if (!started || !mode || touch() || seen.includes(mode)) return;
    const state = mode;
    seen.push(state);
    try {
      storage().setItem(KEYS_SEEN, seen.join(" "));
    } catch {
      // As above.
    }
    entries = FIRST_KEYS[state];
    write(entries);
    const wanted = entries.slice(0, -1);
    unused = KEY_ROWS.flatMap(({ codes, hud }) => {
      const entry = hud?.[state];
      return codes.length > 0 && entry && wanted.includes(entry) ? [codes] : [];
    });
    element.className = "";
    timer = setTimeout(hide, KEY_HINT_MS);
  }
  document.defaultView?.addEventListener("keydown", ({ code }) => {
    if (unused.length === 0) return;
    unused = unused.filter((codes) => !codes.includes(code));
    if (unused.length === 0) hide();
  });
  hide();
  return {
    /** The game is on the screen now. */
    start() {
      started = true;
      show();
    },
    /** The state of the player; undefined for one without a line, such as in a house. */
    mode(next: Mode | undefined) {
      if (next === mode) return;
      mode = next;
      show();
    },
  };
}
