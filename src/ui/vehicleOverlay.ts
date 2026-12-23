// SPDX-License-Identifier: GPL-3.0-or-later
// The vehicle menu (REQ-058): the red car, the buggy or the tank, and its colour. G, the Vehicles
// button in the help or in the touch settings opens it. A choice counts at once.
import type { VehicleSpec } from "../car/spec";
import { renderColours, type ColourModel } from "./colourChoice";

/** The key that shows or hides the menu (A-58). It is not a game key: the game never reads it. */
export const VEHICLES_KEY = "KeyG";

export interface VehicleMenuModel {
  readonly vehicles: readonly VehicleSpec[];
  /** The ID of the vehicle when the dialog is mounted. */
  readonly chosen: string;
  /** Changes the vehicle; the answer is why it cannot, or undefined when it did. */
  onVehicle(id: string): string | undefined;
  readonly colour: ColourModel;
}

/** The dialog, and how it learns of a colour chosen in the paint shop (REQ-050). */
export type VehicleDialog = HTMLDialogElement & { showColour(id: string): void };

/** True for a plain press of G; Ctrl+G and the other shortcuts stay with the browser. */
export function isVehiclesToggle(key: {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return key.code === VEHICLES_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

/** Mounts a closed dialog in its container. Open it with showModal(), as the options. */
export function renderVehicles(container: HTMLElement, model: VehicleMenuModel): VehicleDialog {
  const document = container.ownerDocument;
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Vehicles");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help paint vehicles");
  const form = make("form");
  form.setAttribute("method", "dialog");
  const close = make("button", "Close");
  close.setAttribute("type", "submit");
  // In the bar that stays at the top: a small phone shows only a part of the menu.
  const problem = make("p");
  problem.setAttribute("role", "status");
  form.append(make("h2", "Vehicles"), close, problem);
  dialog.addEventListener("close", () => {
    problem.textContent = "";
  });

  let current = model.chosen;
  const group = make("fieldset");
  group.setAttribute("class", "vehicle-list");
  group.append(make("legend", "Vehicle"));
  const inputs = model.vehicles.map(({ id, name, drives, maxSpeed }) => {
    const note = `vehicle-${id}`;
    const input = document.createElement("input");
    input.setAttribute("type", "radio");
    input.setAttribute("name", "vehicle");
    input.setAttribute("value", id);
    input.setAttribute("aria-describedby", note);
    input.checked = id === current;
    input.addEventListener("change", () => {
      problem.textContent = model.onVehicle(id) ?? "";
      if (problem.textContent === "") current = id;
      for (const one of inputs) one.input.checked = one.id === current;
    });
    const line = make("label");
    line.append(input, make("strong", name), make("span", `${Math.round(maxSpeed * 3.6)} km/h`));
    const hint = make("p", drives);
    hint.setAttribute("id", note);
    group.append(line, hint);
    return { id, input };
  });
  const { group: colours, show } = renderColours(document, "vehicle-colour", model.colour);
  dialog.append(form, group, colours);
  container.replaceChildren(dialog);
  return Object.assign(dialog, { showColour: show });
}
