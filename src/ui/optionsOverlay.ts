// SPDX-License-Identifier: GPL-3.0-or-later
// The Options overlay (REQ-052, A-49): each choice of the player on and off. O, the Options
// button in the help or the Game options button of the touch settings opens it.
import type { GameOptions } from "../game/options";
import { POLICE } from "../police/rules";

/** The key that shows or hides the options (A-49). It is not a game key: the game never reads it. */
export const OPTIONS_KEY = "KeyO";

export interface OptionsModel {
  /** The choices to show when the dialog is mounted. */
  readonly options: GameOptions;
  /** Called at once when the player changes a checkbox. */
  onChange(name: keyof GameOptions, on: boolean): void;
}

const ROWS: readonly { name: keyof GameOptions; label: string; note: string }[] = [
  {
    name: "carDamage",
    label: "Car damage",
    note: "Off: crashes no longer harm your car. Damage it already has stays until you repair it.",
  },
  {
    name: "policeChases",
    label: "Police chases",
    note: `${POLICE.hitsToStart} crashes into cars, signs, lamps or traffic lights within ${POLICE.hitWindow} s start a police chase; off, no chase starts and a running one ends.`,
  },
  {
    name: "arrestScene",
    label: "Arrest scene",
    note: `After a catch, officers get out and beat you up as in a cartoon. Off: the catch only holds you for ${POLICE.holdTime} s.`,
  },
  {
    name: "mapTurns",
    label: "Map turns with me",
    note: "The way ahead is at the top of the small map. Off: north stays at the top.",
  },
  {
    name: "speedometer",
    label: "Speedometer",
    note: "A dial while you drive or fly. Off: the speed stands in the text at the top.",
  },
];

/** True for a plain press of O; Ctrl+O and the other shortcuts stay with the browser. */
export function isOptionsToggle(key: {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return key.code === OPTIONS_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

/**
 * Mount a closed Options dialog in its container. Open it with showModal(): the dialog then
 * traps focus, closes on Esc and gives the focus back.
 */
export function renderOptions(container: HTMLElement, model: OptionsModel): HTMLDialogElement {
  const document = container.ownerDocument;
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };

  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Options");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help options");
  const form = make("form");
  form.setAttribute("method", "dialog");
  const close = make("button", "Close");
  close.setAttribute("type", "submit");
  form.append(make("h2", "Options"), close);

  // The checkboxes stand outside the form, so Enter on one does not close the dialog.
  const rows = ROWS.flatMap(({ name, label, note }) => {
    const id = `option-${name}`;
    const box = document.createElement("input");
    box.setAttribute("type", "checkbox");
    box.setAttribute("name", name);
    box.setAttribute("aria-describedby", id);
    box.checked = model.options[name];
    box.addEventListener("change", () => model.onChange(name, box.checked));
    const line = make("label");
    line.append(box, make("span", label));
    const hint = make("p", note);
    hint.setAttribute("id", id);
    return [line, hint];
  });

  dialog.append(form, ...rows);
  container.replaceChildren(dialog);
  return dialog;
}
