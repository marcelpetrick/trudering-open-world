// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A dialog of the game: a bar with the title and Close that stays in view, and what stands below.
 * Its words come from src/text, so it fills itself again in another language (REQ-084). The
 * <dialog> stays the same: an open one stays open.
 */
import { inLanguage, say } from "../text/language";

/** Makes elements with an optional text. */
export const maker =
  (document: Document) =>
  (tag: string, text = ""): HTMLElement => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
export type Make = ReturnType<typeof maker>;

/** A checkbox or a radio button; `attributes` has its type and its name. */
export function choiceInput(
  make: Make,
  attributes: Readonly<Record<string, string>>,
  checked: boolean,
  onChange: (input: HTMLInputElement) => void,
): HTMLInputElement {
  const input = make("input") as HTMLInputElement;
  for (const [name, value] of Object.entries(attributes)) input.setAttribute(name, value);
  input.checked = checked;
  input.addEventListener("change", () => onChange(input));
  return input;
}

export interface DialogParts {
  readonly title: string;
  /** What stands in the bar after Close. */
  readonly bar?: readonly HTMLElement[];
  readonly content: readonly HTMLElement[];
}

/**
 * Mounts a closed dialog in its container; `look` is its class. Open it with showModal(): the dialog
 * then traps focus, closes on Esc and gives the focus back. `fill` makes what it shows, and runs
 * again after a change of the language: it has to show the choices of that moment.
 */
export function mountDialog(
  container: HTMLElement,
  look: string,
  fill: (make: Make) => DialogParts,
): HTMLDialogElement {
  const make = maker(container.ownerDocument);
  const dialog = make("dialog") as HTMLDialogElement;
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", look);
  /** In every language the dialog has the same controls in the same order. */
  const controls = () => [...dialog.querySelectorAll<HTMLElement>("button, input")];
  inLanguage(() => {
    const { scrollTop } = dialog;
    const { activeElement } = container.ownerDocument;
    const focused = dialog.open ? controls().findIndex((one) => one === activeElement) : -1;
    const { title, bar = [], content } = fill(make);
    dialog.setAttribute("aria-label", title);
    // What the player chooses stands outside the form, so Enter there does not close the dialog.
    const form = make("form");
    form.setAttribute("method", "dialog");
    const close = make("button", say().close);
    close.setAttribute("type", "submit");
    form.append(make("h2", title), close, ...bar);
    dialog.replaceChildren(form, ...content);
    if (!dialog.open) return;
    if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });
    dialog.scrollTop = scrollTop;
  });
  container.replaceChildren(dialog);
  return dialog;
}
