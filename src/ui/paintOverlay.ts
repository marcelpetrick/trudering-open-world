// SPDX-License-Identifier: GPL-3.0-or-later
// The paint shop dialog (REQ-050): C or the touch Paint button opens it while the car stands at a
// car repair shop. A colour goes on the car at once.
import { PAINT_KEY } from "../game/input";
import { renderColours, type ColourModel } from "./colourChoice";

/** The dialog, and how it learns of a colour chosen in the vehicle menu (REQ-058). */
export type PaintDialog = HTMLDialogElement & { showColour(id: string): void };

/** True for a plain press of C; Ctrl+C and the other shortcuts stay with the browser. */
export function isPaintToggle(key: {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return key.code === PAINT_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

/** Mounts a closed dialog in its container. Open it with showModal(), as the options. */
export function renderPaint(container: HTMLElement, model: ColourModel): PaintDialog {
  const document = container.ownerDocument;
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Paint the car");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help paint");
  const form = make("form");
  form.setAttribute("method", "dialog");
  const close = make("button", "Close");
  close.setAttribute("type", "submit");
  form.append(make("h2", "Paint the car"), close);

  const { group, show } = renderColours(document, "car-colour", model);
  dialog.append(form, group);
  container.replaceChildren(dialog);
  return Object.assign(dialog, { showColour: show });
}
