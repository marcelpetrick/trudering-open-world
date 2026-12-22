// SPDX-License-Identifier: GPL-3.0-or-later
// The paint shop dialog (REQ-050): C or the touch Paint button opens it while the car stands at a
// car repair shop. A colour goes on the car at once.
import { PAINT_KEY } from "../game/input";
import type { CarColour } from "../missions/paint";

export interface PaintModel {
  readonly colours: readonly CarColour[];
  /** The ID of the colour that the car has when the dialog is mounted. */
  readonly chosen: string;
  onChoose(id: string): void;
}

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
export function renderPaint(container: HTMLElement, model: PaintModel): HTMLDialogElement {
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

  // The radio buttons stand outside the form, so Enter on one does not close the dialog.
  const group = make("fieldset");
  group.append(make("legend", "Colour"));
  for (const { id, name, hex } of model.colours) {
    const input = document.createElement("input");
    input.setAttribute("type", "radio");
    input.setAttribute("name", "car-colour");
    input.setAttribute("value", id);
    input.checked = id === model.chosen;
    input.addEventListener("change", () => model.onChoose(id));
    const swatch = make("span");
    swatch.setAttribute("style", `background: #${hex.toString(16).padStart(6, "0")}`);
    const label = make("label");
    label.append(input, swatch, make("span", name));
    group.append(label);
  }
  dialog.append(form, group);
  container.replaceChildren(dialog);
  return dialog;
}
