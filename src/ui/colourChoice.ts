// SPDX-License-Identifier: GPL-3.0-or-later
// The colours of the vehicle as radio buttons (REQ-050, REQ-058): the paint shop and the vehicle
// menu show the same ones, and a choice in one of them shows in the other.
import type { CarColour } from "../missions/paint";

export interface ColourModel {
  readonly colours: readonly CarColour[];
  /** The ID of the colour that the vehicle has when the dialog is mounted. */
  readonly chosen: string;
  onChoose(id: string): void;
}

/** `name` groups the radio buttons; each dialog needs its own. */
export function renderColours(document: Document, name: string, model: ColourModel) {
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  // The radio buttons stand outside the form, so Enter on one does not close the dialog.
  const group = make("fieldset");
  group.append(make("legend", "Colour"));
  const inputs = model.colours.map(({ id, name: label, hex }) => {
    const input = document.createElement("input");
    input.setAttribute("type", "radio");
    input.setAttribute("name", name);
    input.setAttribute("value", id);
    input.checked = id === model.chosen;
    input.addEventListener("change", () => model.onChoose(id));
    const swatch = make("span");
    swatch.setAttribute("style", `background: #${hex.toString(16).padStart(6, "0")}`);
    const line = make("label");
    line.append(input, swatch, make("span", label));
    group.append(line);
    return { id, input };
  });
  return {
    group,
    /** Marks a colour that was chosen elsewhere. */
    show: (id: string) => {
      for (const { id: own, input } of inputs) input.checked = own === id;
    },
  };
}
