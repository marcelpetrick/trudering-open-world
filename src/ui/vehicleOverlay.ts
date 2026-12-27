// SPDX-License-Identifier: GPL-3.0-or-later
// The vehicle menu (REQ-058): the red car, the buggy or the tank, its colour and its decal
// (REQ-083). G, the Vehicles button in the help or in the touch settings opens it. A choice counts at once.
import type { VehicleId, VehicleSpec } from "../car/spec";
import type { VehicleProblem } from "../game/vehicleChoice";
import { say } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import { colourChoice, decalChoice, type ColourModel, type DecalModel } from "./colourChoice";
import { choiceInput, maker, mountDialog } from "./dialog";
import type { PaintDialog } from "./paintOverlay";

export interface VehicleMenuModel {
  readonly vehicles: readonly VehicleSpec[];
  /** The ID of the vehicle when the dialog is mounted. */
  readonly chosen: string;
  /** Changes the vehicle; the answer is why it cannot, or undefined when it did. */
  onVehicle(id: VehicleId): VehicleProblem | undefined;
  readonly colour: ColourModel;
  readonly decal: DecalModel;
}

/** The dialog, and how it learns of a choice in the paint shop (REQ-050). */
export type VehicleDialog = PaintDialog;

/** Mounts a closed dialog in its container. Open it with showModal(), as the options. */
export function renderVehicles(container: HTMLElement, model: VehicleMenuModel): VehicleDialog {
  const colours = colourChoice("vehicle-colour", model.colour);
  const decals = decalChoice("vehicle-decal", model.decal);
  let current = model.chosen;
  /** The vehicle that could not come, and why; the menu forgets it when it closes. */
  let refused: { readonly id: VehicleId; readonly problem: VehicleProblem } | undefined;
  const status = maker(container.ownerDocument)("p");
  status.setAttribute("role", "status");
  function tell(next: typeof refused) {
    refused = next;
    const { noRoom, problems } = sayMenu().vehicles;
    if (!next) status.textContent = "";
    else status.textContent = next.problem === "crowded" ? noRoom[next.id] : problems[next.problem];
  }
  const dialog = mountDialog(container, "help paint vehicles", (make) => {
    const { title, legend, names, drives } = sayMenu().vehicles;
    tell(refused);
    const group = make("fieldset");
    group.setAttribute("class", "vehicle-list");
    group.append(make("legend", legend));
    const inputs = model.vehicles.map(({ id, maxSpeed }) => {
      const note = `vehicle-${id}`;
      const input = choiceInput(
        make,
        { type: "radio", name: "vehicle", value: id, "aria-describedby": note },
        id === current,
        () => {
          const problem = model.onVehicle(id);
          tell(problem && { id, problem });
          if (!problem) current = id;
          inputs.forEach((one, at) => (one.checked = model.vehicles[at]?.id === current));
        },
      );
      const line = make("label");
      const speed = say().mode.speed({ kmh: Math.round(maxSpeed * 3.6) });
      line.append(input, make("strong", names[id]), make("span", speed));
      const hint = make("p", drives[id]);
      hint.setAttribute("id", note);
      group.append(line, hint);
      return input;
    });
    return {
      title,
      // In the bar that stays at the top: a small phone shows only a part of the menu.
      bar: [status],
      content: [group, colours.build(make), decals.build(make)],
    };
  });
  dialog.addEventListener("close", () => tell(undefined));
  return Object.assign(dialog, { showColour: colours.show, showDecal: decals.show });
}
