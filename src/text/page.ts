// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the texts of elements that are markup (index.html, src/touch/dom.ts). The attribute
 * data-text names the key of the text, and data-label that of the name for screen readers.
 */
import { say } from "./language";

/** The text with a key such as "touch.fly.name"; a unit test looks up every key of the markup. */
export const textAt = (key: string) =>
  key
    .split(".")
    .reduce<unknown>((part, name) => (part as Record<string, unknown>)[name], say()) as string;

/** Writes all of them below `root` in the language of now. */
export function applyTexts(root: Pick<ParentNode, "querySelectorAll">) {
  for (const element of root.querySelectorAll<HTMLElement>("[data-text]"))
    element.textContent = textAt(element.getAttribute("data-text") as string);
  for (const element of root.querySelectorAll<HTMLElement>("[data-label]"))
    element.setAttribute("aria-label", textAt(element.getAttribute("data-label") as string));
}
