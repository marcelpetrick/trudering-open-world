// SPDX-License-Identifier: GPL-3.0-or-later
// The paint shop dialog (REQ-050): C or the touch Paint button opens it while the car stands at a
// car repair shop. A colour and a decal (REQ-083) go on the car at once.
import { sayMenu } from "../text/sayMenu";
import {
  colourChoice,
  decalChoice,
  showChoices,
  type ColourModel,
  type DecalModel,
} from "./colourChoice";
import { mountDialog } from "./dialog";

/** The dialog, and how it learns of a choice in the vehicle menu (REQ-058). */
export type PaintDialog = HTMLDialogElement & {
  showColour(id: string): void;
  /** `finish`: the vehicle of now would have white stripes in blue (CR-11). */
  showDecal(id: string, finish: boolean): void;
};

/** Mounts a closed dialog in its container. Open it with showModal(), as the options. */
export function renderPaint(
  container: HTMLElement,
  colour: ColourModel,
  decal: DecalModel,
): PaintDialog {
  const colours = colourChoice("car-colour", colour);
  const decals = decalChoice("car-decal", decal);
  const dialog = mountDialog(container, "help paint", (make) => ({
    title: sayMenu().paint.title,
    content: [colours.build(make), decals.build(make)],
  }));
  return Object.assign(dialog, showChoices(colours, decals));
}
