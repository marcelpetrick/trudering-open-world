// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the texts that the player reads, in the language of now. Code asks for a text at the
 * moment it shows it, and never keeps one: `say().door.stuck`. English is part of the game; other
 * languages come in with `setLanguage`.
 */
import { en, english } from "./en";
import type { enMenus } from "./enMenus";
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

let spoken = ENGLISH;
const listeners = new Set<() => void>();

/** The texts of the start in the language of now. */
export const say = (): Texts => spoken.start;
/** The texts of the dialogs, in another language than English. */
export const otherMenus = (): MenuTexts | undefined => spoken.menus;
/** The language of now. */
export const language = (): Language => spoken.language;
/** The numbers in the language of now. */
export const numbers = (): Words => spoken.numbers;

/** Another language, or English again. Everybody who listens writes their texts anew. */
export function setLanguage(next: Spoken = ENGLISH) {
  spoken = next;
  for (const listener of listeners) listener();
}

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
