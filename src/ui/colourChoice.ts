// SPDX-License-Identifier: GPL-3.0-or-later
// The colours and the decals of the vehicle as radio buttons (REQ-050, REQ-058, REQ-083): the paint
// shop and the vehicle menu show the same ones, and a choice in one of them shows in the other.
import type { DecalId } from "../car/decalChoice";
import type { CarColour } from "../missions/paint";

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
  readonly name: string;
  /** The CSS background of the small picture before the name. */
  readonly picture: string;
}

/** `name` groups the radio buttons; each dialog needs its own. */
function renderChoices(
  document: Document,
  legend: string,
  name: string,
  choices: readonly Choice[],
  model: DecalModel,
) {
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  // The radio buttons stand outside the form, so Enter on one does not close the dialog.
  const group = make("fieldset");
  group.append(make("legend", legend));
  const inputs = choices.map(({ id, name: label, picture }) => {
    const input = document.createElement("input");
    input.setAttribute("type", "radio");
    input.setAttribute("name", name);
    input.setAttribute("value", id);
    input.checked = id === model.chosen;
    input.addEventListener("change", () => model.onChoose(id));
    const swatch = make("span");
    swatch.setAttribute("style", `background: ${picture}`);
    const line = make("label");
    line.append(input, swatch, make("span", label));
    group.append(line);
    return { id, input };
  });
  return {
    group,
    /** Marks one that was chosen elsewhere. */
    show: (id: string) => {
      for (const { id: own, input } of inputs) input.checked = own === id;
    },
  };
}

export function renderColours(document: Document, name: string, model: ColourModel) {
  const colours = model.colours.map(({ id, name, hex }) => ({
    ...{ id, name, picture: `#${hex.toString(16).padStart(6, "0")}` },
  }));
  return renderChoices(document, "Colour", name, colours, model);
}

/** A small picture of 24 × 24 on blue paint. */
const drawn = (shapes: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='#1746c8' d='M0 0h24v24H0z'/>${shapes}</svg>`,
  )}")`;

const DECALS: Readonly<Record<DecalId, Omit<Choice, "id">>> = {
  none: { name: "None", picture: "#1746c8" },
  stripes: {
    name: "Racing stripes",
    picture: drawn("<path fill='#fff' d='M6 0h4v24H6zM14 0h4v24h-4z'/>"),
  },
  hearts: {
    name: "Hearts",
    picture: drawn(
      "<path fill='#d3123f' stroke='#fff' stroke-width='1.5' d='M12 21l-7-7a4.9 4.9 0 0 1 7-7 4.9 4.9 0 0 1 7 7z'/>",
    ),
  },
  number: {
    name: "Number 7",
    picture: drawn(
      "<circle cx='12' cy='12' r='9' fill='#fff'/><path fill='none' stroke='#1746c8' stroke-width='2.4' d='M8.5 7.8h7l-4 9'/>",
    ),
  },
};

export function renderDecals(document: Document, name: string, model: DecalModel) {
  const decals = Object.entries(DECALS).map(([id, decal]) => ({ id, ...decal }));
  return renderChoices(document, "Decal", name, decals, model);
}
