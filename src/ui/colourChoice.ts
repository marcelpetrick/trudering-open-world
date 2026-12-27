// SPDX-License-Identifier: GPL-3.0-or-later
// The colours and the decals of the vehicle as radio buttons (REQ-050, REQ-058, REQ-083): the paint
// shop and the vehicle menu show the same ones, and a choice in one of them shows in the other.
import { DECAL_IDS, STRIPED_COLOUR, type DecalId } from "../car/decalChoice";
import type { CarColour } from "../missions/paint";
import { sayMenu } from "../text/sayMenu";
import { choiceInput, type Make } from "./dialog";

export interface DecalModel {
  /** The ID of the choice that the vehicle has when the dialog is mounted. */
  readonly chosen: string;
  onChoose(id: string): void;
}

export interface ColourModel extends DecalModel {
  readonly colours: readonly CarColour[];
}

interface Choice {
  readonly id: string;
  /** The CSS background of the small picture before the name. */
  readonly picture: string;
}

/** The words of a group: its legend, and the name of each choice. */
interface Words {
  readonly legend: string;
  readonly names: Readonly<Record<string, string>>;
}

/** `name` groups the radio buttons; each dialog needs its own. */
function choicesOf(
  name: string,
  choices: readonly Choice[],
  model: DecalModel,
  words: () => Words,
) {
  let current = model.chosen;
  let inputs: readonly HTMLInputElement[] = [];
  const swatches = new Map<string, HTMLElement>();
  /** The pictures that are not those of the list now. */
  const pictures = new Map<string, string>();
  return {
    /** The group with the choice of now. The radio buttons stand outside the form of the dialog. */
    build(make: Make) {
      const { legend, names } = words();
      const group = make("fieldset");
      group.append(make("legend", legend));
      inputs = choices.map(({ id, picture }) => {
        const input = choiceInput(make, { type: "radio", name, value: id }, id === current, () => {
          current = id;
          model.onChoose(id);
        });
        const swatch = make("span");
        swatch.setAttribute("style", `background: ${pictures.get(id) ?? picture}`);
        swatches.set(id, swatch);
        const line = make("label");
        line.append(input, swatch, make("span", names[id]));
        group.append(line);
        return input;
      });
      return group;
    },
    /** Marks one that was chosen elsewhere. */
    show: (id: string) => {
      current = id;
      inputs.forEach((input, index) => (input.checked = choices[index]?.id === id));
    },
    /** Gives a choice another small picture, also in the next language. */
    picture(id: string, picture: string) {
      pictures.set(id, picture);
      swatches.get(id)?.setAttribute("style", `background: ${picture}`);
    },
  };
}

export function colourChoice(name: string, model: ColourModel) {
  const plain = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;
  const colours = model.colours.map(({ id, hex }) => ({ id, picture: plain(hex) }));
  const choices = choicesOf(name, colours, model, () => {
    const { colour, colours: names } = sayMenu().paint;
    return { legend: colour, names };
  });
  const [striped] = colours.filter(({ id }) => id === STRIPED_COLOUR);
  return {
    ...choices,
    /** CR-11: whether the vehicle of now gets white stripes with the blue paint. */
    finish(on: boolean) {
      if (striped) choices.picture(striped.id, on ? PICTURES.stripes : striped.picture);
    },
  };
}

/** A small picture of 24 × 24 on blue paint. */
const drawn = (shapes: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='#1746c8' d='M0 0h24v24H0z'/>${shapes}</svg>`,
  )}")`;

const PICTURES: Readonly<Record<DecalId, string>> = {
  none: "#1746c8",
  stripes: drawn("<path fill='#fff' d='M6 0h4v24H6zM14 0h4v24h-4z'/>"),
  hearts: drawn(
    "<path fill='#d3123f' stroke='#fff' stroke-width='1.5' d='M12 21l-7-7a4.9 4.9 0 0 1 7-7 4.9 4.9 0 0 1 7 7z'/>",
  ),
  number: drawn(
    "<circle cx='12' cy='12' r='9' fill='#fff'/><path fill='none' stroke='#1746c8' stroke-width='2.4' d='M8.5 7.8h7l-4 9'/>",
  ),
};

export function decalChoice(name: string, model: DecalModel) {
  const decals = DECAL_IDS.map((id) => ({ id, picture: PICTURES[id] }));
  return choicesOf(name, decals, model, () => {
    const { decal, decals: names } = sayMenu().paint;
    return { legend: decal, names };
  });
}

/** How a dialog with both groups learns of a choice that was made elsewhere. */
export const showChoices = (
  colours: ReturnType<typeof colourChoice>,
  decals: ReturnType<typeof decalChoice>,
) => ({
  showColour: colours.show,
  showDecal(id: string, finish: boolean) {
    decals.show(id);
    colours.finish(finish);
  },
});
