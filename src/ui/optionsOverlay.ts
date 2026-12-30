// SPDX-License-Identifier: GPL-3.0-or-later
// The Options overlay (REQ-052, A-49): the language and each choice of the player. O, the Options
// button in the help or the Game options button of the touch settings opens it.
import { DISPLAY_CHOICES, type DisplayOptions, type GameOptions } from "../game/options";
import { createLater } from "../guard/later";
import { goTo } from "../modes/goTo";
import { TIMES, type TimeOfDay } from "../night/timeOfDay";
import { POLICE } from "../police/rules";
import { chooseLanguage, LANGUAGE_NAMES, LANGUAGES, tagOf } from "../text/choice";
import { language } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import type { Language } from "../text/words";
import { choiceInput, maker, mountDialog } from "./dialog";
import type { SizeNote } from "./textSize";

export interface OptionsModel {
  /** The version without its "v". */
  readonly version: string;
  /** The choices to show when the dialog is mounted. */
  readonly options: GameOptions;
  /** Called at once when the player changes a checkbox. */
  onChange(name: keyof GameOptions, on: boolean): void;
  /** REQ-072: the choices about the looks, as radio buttons. */
  readonly display: {
    readonly current: DisplayOptions;
    onChange<Name extends keyof DisplayOptions>(name: Name, value: DisplayOptions[Name]): void;
    /** Writes the note about the text size now and after each change of it. */
    watchNote(show: (size: SizeNote) => void): void;
  };
  /** REQ-075: day and night; left out until the night is complete. */
  readonly time?: {
    readonly now: TimeOfDay;
    /** Resolves with false when the night does not load. */
    set(time: TimeOfDay): Promise<boolean>;
  };
}

const ROWS = [
  "carDamage",
  "policeChases",
  "arrestScene",
  "mapTurns",
  "speedometer",
  "smoothPicture",
] as const;

/** The line below the text sizes: what shows, and why it is less than the choice. */
export function sizeText({ choice, shown, largest }: SizeNote): string {
  const { size } = sayMenu().options;
  if (choice !== "auto" && choice > largest) return size.tooLarge({ choice, shown });
  const limited = largest < 200;
  if (choice === "auto")
    return limited ? size.automaticLimited({ shown, largest }) : size.automatic({ shown });
  return limited ? size.chosenLimited({ shown, largest }) : size.chosen({ shown });
}

/** Mounts a closed Options dialog in its container. Open it with showModal(). */
export function renderOptions(container: HTMLElement, model: OptionsModel): HTMLDialogElement {
  // The choices of now: the dialog fills itself again in another language.
  const options = { ...model.options };
  const display = { ...model.display.current };
  let size: SizeNote | undefined;
  // A screen reader says what a new choice does.
  const statusLine = () => {
    const line = maker(container.ownerDocument)("p");
    line.setAttribute("role", "status");
    return line;
  };
  const sizeLine = statusLine();
  const languageLine = statusLine();
  const timeLine = statusLine();
  const keysLine = statusLine();
  let keysButton: HTMLElement | undefined;
  /** REQ-106: the dialog of the keys loads when the player asks for it. */
  const keysDialog = createLater({
    async load() {
      const { createKeysDialog } = await import("./keysDialog");
      // Another key fills the options anew, so the browser cannot give the focus back.
      return createKeysDialog(container.ownerDocument.defaultView as Window, () => {
        keysButton?.focus();
      });
    },
    failed: () => (keysLine.textContent = sayMenu().keys.failed),
  });
  let languageButtons: readonly HTMLInputElement[] = [];
  let timeButtons: readonly HTMLInputElement[] = [];
  let time = model.time?.now;
  /** REQ-084: the dialog fills itself again when the language is here. */
  async function changeLanguage(next: Language) {
    languageLine.textContent = "";
    if (await chooseLanguage(next)) return;
    languageLine.textContent = sayMenu().options.languageFailed;
    languageButtons.forEach((button, index) => (button.checked = LANGUAGES[index] === language()));
  }
  /** The night loads when it is chosen; without it the day stays. */
  async function changeTime(next: TimeOfDay) {
    timeLine.textContent = "";
    time = next;
    if (await model.time?.set(next)) return;
    time = "day";
    timeLine.textContent = sayMenu().options.timeFailed;
    timeButtons.forEach((button, index) => (button.checked = TIMES[index] === time));
  }

  const dialog = mountDialog(container, "help options", (make) => {
    const text = sayMenu().options;
    const notes = {
      ...{ carDamage: text.carDamage.note, mapTurns: text.mapTurns.note },
      ...{ speedometer: text.speedometer.note, smoothPicture: text.smoothPicture.note },
      policeChases: text.policeChases.note({
        hits: POLICE.hitsToStart,
        seconds: POLICE.hitWindow,
      }),
      arrestScene: text.arrestScene.note({ seconds: POLICE.holdTime }),
    };
    const rows = ROWS.flatMap((name) => {
      const id = `option-${name}`;
      const attributes = { type: "checkbox", name, "aria-describedby": id };
      const box = choiceInput(make, attributes, options[name], ({ checked }) => {
        options[name] = checked;
        model.onChange(name, checked);
      });
      const line = make("label");
      line.append(box, make("span", text[name].label));
      const hint = make("p", notes[name]);
      hint.setAttribute("id", id);
      return [line, hint];
    });

    /** A row of radio buttons for one choice, with a note below. */
    function segments<Value extends string | number>(
      name: string,
      legend: string,
      choices: readonly { readonly value: Value; readonly words: string; readonly lang?: string }[],
      now: Value,
      choose: (value: Value) => void,
      hint: HTMLElement,
    ) {
      const note = `note-${name}`;
      hint.setAttribute("id", note);
      const set = make("fieldset");
      set.setAttribute("class", "segments");
      set.append(make("legend", legend));
      const buttons = choices.map(({ value, words, lang }) => {
        const attributes = { type: "radio", name, value: String(value), "aria-describedby": note };
        const button = choiceInput(make, attributes, value === now, () => choose(value));
        const line = make("label");
        const text = make("span", words);
        if (lang) text.setAttribute("lang", lang);
        line.append(button, text);
        set.append(line);
        return button;
      });
      set.append(hint);
      return { set, buttons };
    }
    const wordsOf = (value: DisplayOptions[keyof DisplayOptions]) =>
      typeof value === "number" ? text.percent({ percent: value }) : text.choices[value];
    const looks = <Name extends keyof DisplayOptions>(
      name: Name,
      legend: string,
      choices: readonly DisplayOptions[Name][],
      hint: HTMLElement,
    ) =>
      segments(
        name,
        legend,
        choices.map((value) => ({ value, words: wordsOf(value) })),
        display[name],
        (value: DisplayOptions[Name]) => {
          display[name] = value;
          model.display.onChange(name, value);
        },
        hint,
      ).set;
    const languages = segments(
      "language",
      text.language,
      LANGUAGES.map((value) => ({
        ...{ value, words: LANGUAGE_NAMES[value], lang: tagOf(value) },
      })),
      language(),
      (next) => void changeLanguage(next),
      languageLine,
    );
    languageButtons = languages.buttons;
    const times =
      time &&
      segments(
        "time",
        text.time,
        TIMES.map((value) => ({ value, words: text.choices[value] })),
        time,
        (next) => void changeTime(next),
        timeLine,
      );
    timeButtons = times?.buttons ?? [];
    const keys = make("fieldset");
    keys.setAttribute("class", "segments");
    keysButton = make("button", sayMenu().keys.open);
    keysButton.setAttribute("type", "button");
    keysButton.addEventListener("click", () => {
      keysLine.textContent = "";
      keysDialog.use((keys) => {
        // The player may have closed the options while it loaded.
        if (dialog.open) keys.open();
      });
    });
    keys.append(make("legend", sayMenu().keys.legend), keysButton, keysLine);
    // REQ-104: the start screen of the race says what it needs, also on a touch device.
    const two = make("fieldset");
    two.setAttribute("class", "segments");
    const race = make("button", sayMenu().twoPlayers.open);
    race.setAttribute("type", "button");
    race.addEventListener("click", () => {
      goTo(container.ownerDocument.defaultView as Window, true);
    });
    two.append(
      make("legend", sayMenu().twoPlayers.legend),
      race,
      make("p", sayMenu().twoPlayers.note),
    );
    sizeLine.textContent = size ? sizeText(size) : "";
    const details = make("p", text.details({ version: model.version }));
    return {
      title: text.title,
      content: [
        languages.set,
        two,
        looks("textSize", text.textSize, DISPLAY_CHOICES.textSize, sizeLine),
        ...(times ? [times.set] : []),
        ...rows,
        keys,
        looks("fpsBox", text.fpsBox, DISPLAY_CHOICES.fpsBox, details),
      ],
    };
  });
  model.display.watchNote((next) => {
    size = next;
    sizeLine.textContent = sizeText(next);
  });
  return dialog;
}
