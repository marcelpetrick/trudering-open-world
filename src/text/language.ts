// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the texts that the player reads, in the language of now. Code asks for a text at the
 * moment it shows it, and never keeps one: `say().door.stuck`. English is part of the game; other
 * languages come in with `setLanguage`. Another key (REQ-106) counts as another language: the texts
 * name it, so everybody who listens writes them anew.
 */
import { namesOf, type KeyWords } from "../input/keyNames";
import { keyNames, onKeys, ownKeys } from "../input/keyStore";
import { isKeyId, type KeyId } from "../input/keyTable";
import { en, english } from "./en";
import type { enMenus } from "./enMenus";
import { fillKeys } from "./fillKeys";
import type { Language, Words } from "./words";

/** The same keys, with a text or with a function that takes the same values. */
export type Widen<T> = T extends string
  ? string
  : T extends (values: infer V) => string
    ? (values: V) => string
    : { readonly [K in keyof T]: Widen<T[K]> };
/** Every language has all of these keys; one that is missing or too much does not compile. */
export type Texts = Widen<typeof en>;
export type MenuTexts = Widen<typeof enMenus>;

export interface Spoken {
  readonly language: Language;
  readonly start: Texts;
  /** The texts of the dialogs. The English ones come with the dialogs (sayMenu.ts). */
  readonly menus?: MenuTexts;
  readonly numbers: Words;
}
const ENGLISH: Spoken = { language: "en", start: en, numbers: english };

/** What stands for the key of an action that has none. */
export const NO_KEY = "–";
let spoken = ENGLISH;
const listeners = new Set<() => void>();

const wordsOnKeys = (): KeyWords => spoken.start.keyNames;
/** What stands on keys, in the language of now. */
export const namesNow = (codes: readonly string[]) => namesOf(codes, wordsOnKeys(), keyNames());
/** The first key of an action of a player alone: a sentence and a key cap name one key. */
export const keyNow = (id: KeyId) => namesNow(ownKeys().keysOf("alone", id))[0] ?? NO_KEY;
/** The texts with the keys of now in them. */
export const withKeys = <T>(texts: T): T =>
  fillKeys(texts, (id) => (isKeyId(id) ? keyNow(id) : undefined));

let start = withKeys(spoken.start);

/** The texts of the start in the language of now. */
export const say = (): Texts => start;
/** The texts of the dialogs, in another language than English; without the keys. */
export const otherMenus = (): MenuTexts | undefined => spoken.menus;
/** The language of now. */
export const language = (): Language => spoken.language;
/** The numbers in the language of now. */
export const numbers = (): Words => spoken.numbers;

function writeAnew() {
  start = withKeys(spoken.start);
  for (const listener of listeners) listener();
}
/** Another language, or English again. Everybody who listens writes their texts anew. */
export function setLanguage(next: Spoken = ENGLISH) {
  spoken = next;
  writeAnew();
}
onKeys(writeAnew);

/** Calls the listener after each change; the result ends that. */
export function onLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Writes texts that stay on the page: now, and again in each new language. */
export function inLanguage(write: () => void): () => void {
  write();
  return onLanguage(write);
}
