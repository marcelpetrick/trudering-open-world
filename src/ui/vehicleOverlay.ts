// SPDX-License-Identifier: GPL-3.0-or-later
// The vehicle menu (REQ-058): the vehicle of the player, its colour and its decal (REQ-083). G, the
// Vehicles button in the help or in the touch settings opens it. A choice counts at once; the bus and
// the bicycle may have to load first (REQ-073).
import type { VehicleId, VehicleSpec } from "../car/spec";
import type { VehicleAnswer, VehicleProblem } from "../game/vehicleChoice";
import { say } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import {
  colourChoice,
  decalChoice,
  showChoices,
  type ColourModel,
  type DecalModel,
} from "./colourChoice";
import { choiceInput, maker, mountDialog } from "./dialog";
import type { PaintDialog } from "./paintOverlay";
import { vehiclePicture } from "./vehiclePictures";

export interface VehicleMenuModel {
  readonly vehicles: readonly VehicleSpec[];
  /** The ID of the vehicle when the dialog is mounted; "" for a car that is not in the menu. */
  readonly chosen: string;
  /** Changes the vehicle; the answer is why it cannot, or undefined when it did. */
  onVehicle(id: VehicleId): VehicleAnswer;
  readonly colour: ColourModel;
  readonly decal: DecalModel;
}

/** The dialog, and how it learns of a choice in the paint shop (REQ-050). */
export type VehicleDialog = PaintDialog & {
  /** REQ-098: marks the vehicle that the player got elsewhere; "" marks none. */
  showVehicle(id: string): void;
};

/** The line about the vehicle that the player wants and does not have. */
interface Wanted {
  readonly id: VehicleId;
  readonly problem: VehicleProblem | "loading";
}

function lineOf({ id, problem }: Wanted): string {
  const { noRoom, problems, loading, notLoaded } = sayMenu().vehicles;
  if (problem === "crowded") return noRoom[id];
  if (problem !== "loading" && problem !== "notLoaded") return problems[problem];
  const lines: Partial<Record<VehicleId, string>> = problem === "loading" ? loading : notLoaded;
  return lines[id] ?? "";
}

/** Mounts a closed dialog in its container. Open it with showModal(), as the options. */
export function renderVehicles(container: HTMLElement, model: VehicleMenuModel): VehicleDialog {
  const colours = colourChoice("vehicle-colour", model.colour);
  const decals = decalChoice("vehicle-decal", model.decal);
  let current = model.chosen;
  /** The vehicle that has not come, and why; the menu forgets it when it closes. */
  let wanted: Wanted | undefined;
  /** Counts the choices: an answer to an older one says nothing any more. */
  let choices = 0;
  let inputs: readonly HTMLInputElement[] = [];
  const status = maker(container.ownerDocument)("p");
  status.setAttribute("role", "status");
  function tell(next: typeof wanted) {
    wanted = next;
    status.textContent = next ? lineOf(next) : "";
  }
  /** The vehicle has come, or the line says why not. The radio buttons show the one of now. */
  function answered(id: VehicleId, problem: Wanted["problem"] | undefined) {
    tell(problem && { id, problem });
    showVehicle(problem ? current : id);
  }
  function showVehicle(id: string) {
    current = id;
    inputs.forEach((one, at) => (one.checked = model.vehicles[at]?.id === id));
  }
  function choose(id: VehicleId) {
    const choice = ++choices;
    const answer = model.onVehicle(id);
    if (!(answer instanceof Promise)) {
      answered(id, answer);
      return;
    }
    answered(id, "loading");
    void answer.then((problem) => {
      if (choice === choices) answered(id, problem);
    });
  }
  const dialog = mountDialog(container, "help paint vehicles", (make) => {
    const { title, legend, names, drives } = sayMenu().vehicles;
    tell(wanted);
    const group = make("fieldset");
    group.setAttribute("class", "vehicle-list");
    group.append(make("legend", legend));
    inputs = model.vehicles.map(({ id, maxSpeed }) => {
      const note = `vehicle-${id}`;
      const input = choiceInput(
        make,
        { type: "radio", name: "vehicle", value: id, "aria-describedby": note },
        id === current,
        () => {
          choose(id);
        },
      );
      const line = make("label");
      const speed = say().mode.speed({ kmh: Math.round(maxSpeed * 3.6) });
      const picture = make("span");
      picture.setAttribute("style", vehiclePicture(id));
      line.append(input, picture, make("strong", names[id]), make("span", speed));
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
  return Object.assign(dialog, showChoices(colours, decals), { showVehicle });
}
