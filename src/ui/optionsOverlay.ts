// SPDX-License-Identifier: GPL-3.0-or-later
// The Options overlay (REQ-052, A-49): each choice of the player on and off. O, the Options
// button in the help or the Game options button of the touch settings opens it.
import { DISPLAY_CHOICES, type DisplayOptions, type GameOptions } from "../game/options";
import { POLICE } from "../police/rules";

/** The key that shows or hides the options (A-49). It is not a game key: the game never reads it. */
export const OPTIONS_KEY = "KeyO";

export interface OptionsModel {
  /** The choices to show when the dialog is mounted. */
  readonly options: GameOptions;
  /** Called at once when the player changes a checkbox. */
  onChange(name: keyof GameOptions, on: boolean): void;
  /** REQ-072: the choices about the looks, as radio buttons. */
  readonly display: {
    readonly current: DisplayOptions;
    onChange<Name extends keyof DisplayOptions>(name: Name, value: DisplayOptions[Name]): void;
    /** Writes the note about the text size now and after each change of it. */
    watchNote(show: (text: string) => void): void;
  };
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

/** The words on the buttons of the choices that are not on or off. */
const WORDS: Readonly<Record<string, string>> = {
  auto: "Automatic",
  off: "Off",
  small: "Small",
  large: "Large",
};

const FPS_NOTE =
  "Frames per second at the top right, with a graph of the last 10 s. A narrow or low window shows it small.";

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

  /** A row of radio buttons for one choice, with a note below. */
  function segments<Name extends keyof DisplayOptions>(
    name: Name,
    legend: string,
    choices: readonly DisplayOptions[Name][],
  ) {
    const set = make("fieldset");
    set.setAttribute("class", "segments");
    const hint = make("p");
    hint.setAttribute("id", `note-${name}`);
    set.append(make("legend", legend));
    for (const value of choices) {
      const input = document.createElement("input");
      input.setAttribute("type", "radio");
      input.setAttribute("name", name);
      input.setAttribute("value", String(value));
      input.setAttribute("aria-describedby", `note-${name}`);
      input.checked = model.display.current[name] === value;
      input.addEventListener("change", () => model.display.onChange(name, value));
      const line = make("label");
      line.append(input, make("span", WORDS[String(value)] ?? `${value} %`));
      set.append(line);
    }
    set.append(hint);
    return { set, hint };
  }
  const size = segments("textSize", "Text size", DISPLAY_CHOICES.textSize);
  // A screen reader says what a new choice does.
  size.hint.setAttribute("role", "status");
  model.display.watchNote((text) => {
    size.hint.textContent = text;
  });
  const box = segments("fpsBox", "Frame rate box", DISPLAY_CHOICES.fpsBox);
  box.hint.textContent = FPS_NOTE;

  dialog.append(form, size.set, ...rows, box.set);
  container.replaceChildren(dialog);
  return dialog;
}
