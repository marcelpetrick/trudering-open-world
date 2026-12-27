// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: a language for the tests. Every text of it stands in ⟦ ⟧, so a text without these signs is
// one that the code writes by itself, and that no other language can have.
import { en } from "../../../src/text/en";
import { enMenus } from "../../../src/text/enMenus";
import type { Spoken } from "../../../src/text/language";
import { words } from "../../../src/text/words";
import type { TestElement } from "../ui/testDom";

function mark(part: unknown): unknown {
  if (typeof part === "string") return `⟦${part}⟧`;
  if (typeof part === "function")
    return (...values: unknown[]) => `⟦${(part as (...of: unknown[]) => string)(...values)}⟧`;
  if (Array.isArray(part)) return part.map(mark);
  return Object.fromEntries(
    Object.entries(part as object).map(([key, value]) => [key, mark(value)]),
  );
}
export const markAll = <T>(texts: T): T => mark(texts) as T;

export const MARKED: Spoken = {
  language: "de",
  start: markAll(en),
  menus: markAll(enMenus),
  numbers: words("de"),
};

/** The words in the text that stand in no ⟦ ⟧, apart from units and names of the test itself. */
export function unmarked(text: string, known: readonly string[] = []): string[] {
  let rest = text;
  for (let before = ""; rest !== before;) {
    before = rest;
    rest = rest.replaceAll(/⟦[^⟦⟧]*⟧/g, " ");
  }
  for (const name of known) rest = rest.replaceAll(name, " ");
  return rest.match(/\p{L}+/gu) ?? [];
}

/** Every word of the element and of its labels that stands in no text of the language. */
export function strays(element: TestElement, known: readonly string[] = []): string[] {
  const own = ["aria-label", "data-label"].map((name) => element.attributes.get(name) ?? "");
  return [
    ...[element.textContent, ...own].flatMap((text) => unmarked(text, known)),
    ...element.children.flatMap((child) => strays(child, known)),
  ];
}
