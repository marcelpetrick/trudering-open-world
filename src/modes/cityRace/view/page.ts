// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: the small tools of the display and of the two dialogs of the city race. */

/** Makes elements with a class and a text. */
export const maker =
  (document: Document) =>
  <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, look = "", text = "") => {
    const element = document.createElement(tag);
    if (look) element.setAttribute("class", look);
    element.textContent = text;
    return element;
  };
export type Make = ReturnType<typeof maker>;

/** Writes a text when it is another one, so that the page lays out nothing without a reason. */
export function write(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}
/** Shows or hides an element, with the same care. */
export function reveal(element: HTMLElement, shown: boolean) {
  if (element.hidden === shown) element.hidden = !shown;
}
