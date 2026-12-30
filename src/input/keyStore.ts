// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-106: the keys of now. As the language (src/text/language.ts), they are one for the page: code asks
 * at the moment it needs a key, and never keeps one. The local storage holds only what the player
 * chose. Whatever stands in it, the game starts; the cases are in docs/split-screen-design.md, 5.3.
 */
import { baseNames, type KeyNames } from "./keyNames";
import { PLACES, STANDARD_KEYS, createKeys, fixedKeys, mayChoose, type OwnKeys } from "./keyTable";

export const KEYS_STORAGE_KEY = "trudering-open-world.keys";
/** The form of the saved text. */
export const KEYS_VERSION = 1;

type Saved = Readonly<Record<string, unknown>>;
/** Each lifts a saved text of its version to the next one. */
type Lifts = Readonly<Record<number, (saved: Saved) => Saved>>;

const isRecord = (value: unknown): value is Saved => typeof value === "object" && value !== null;

/** Only what this game knows: a wrong entry is dropped, and the rest stays. */
function known(sets: unknown): OwnKeys {
  const own: Record<string, Record<string, readonly string[]>> = {};
  for (const { set, id } of PLACES) {
    const actions = isRecord(sets) ? sets[set] : undefined;
    const codes: unknown = isRecord(actions) ? actions[id] : undefined;
    const fits = (code: unknown) =>
      typeof code === "string" && mayChoose(code) && !fixedKeys(set).has(code);
    if (Array.isArray(codes) && codes.every(fits))
      (own[set] ??= {})[id] = [...new Set(codes as string[])];
  }
  return own;
}

export interface ReadKeys {
  readonly own: OwnKeys;
  /** A newer game wrote it: this one leaves it alone. */
  readonly newer: boolean;
}
export function readKeys(text: string | null, version = KEYS_VERSION, lifts: Lifts = {}): ReadKeys {
  const nothing = { own: {}, newer: false };
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? "null");
  } catch {
    return nothing;
  }
  if (!isRecord(saved) || !Number.isInteger(saved.version)) return nothing;
  const from = saved.version as number;
  if (from > version) return { own: {}, newer: true };
  for (let at = from; at < version; at++) {
    const lift = lifts[at];
    if (!lift) return nothing;
    saved = lift(saved as Saved);
  }
  return { own: known((saved as Saved).sets), newer: false };
}

/** The part of the browser that this file needs. `keyboard` is not in every browser. */
export interface KeyPage {
  readonly localStorage: Pick<Storage, "getItem" | "setItem">;
  readonly navigator: {
    readonly language: string;
    readonly keyboard?: { getLayoutMap(): Promise<KeyNames> };
  };
}

let page: KeyPage | undefined;
let keys = STANDARD_KEYS;
let names = baseNames("en");
let newer = false;
const listeners = new Set<() => void>();

/** The keys of now. */
export const ownKeys = () => keys;
/** What stands on the keys of this keyboard, as far as the browser tells. */
export const keyNames = () => names;

/** Calls the listener after each change of a key or of its name; the result ends that. */
export function onKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function tell() {
  for (const listener of listeners) listener();
}

/** Reads the saved keys, and asks the browser what stands on the keyboard. The start calls it once. */
export async function openKeys(from: KeyPage): Promise<void> {
  page = from;
  let text: string | null = null;
  try {
    text = from.localStorage.getItem(KEYS_STORAGE_KEY);
  } catch {
    // Blocked storage: the standard keys.
  }
  const read = readKeys(text);
  newer = read.newer;
  keys = createKeys(read.own);
  const { language, keyboard } = from.navigator;
  const base = baseNames(language);
  names = base;
  tell();
  try {
    const layout = await keyboard?.getLayoutMap();
    if (!layout) return;
    names = { get: (code) => layout.get(code) ?? base.get(code) };
    tell();
  } catch {
    // The browser does not tell: the table of names stays.
  }
}

/** New keys, at once. False when the browser does not keep them: they then hold until the page closes. */
export function saveKeys(own: OwnKeys): boolean {
  keys = createKeys(own);
  tell();
  if (!page || newer) return false;
  try {
    page.localStorage.setItem(
      KEYS_STORAGE_KEY,
      JSON.stringify({ version: KEYS_VERSION, sets: own }),
    );
    return true;
  } catch {
    return false;
  }
}
