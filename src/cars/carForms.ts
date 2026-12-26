// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The mesh of every body type at two levels of detail (REQ-077). At one level all types have the
 * same triangles and only their points differ, so that one instanced mesh can draw them all.
 */
import { CAR_DESIGNS, type CarDesign } from "./carDesigns";
import { Mold, type CarForm } from "./carMold";
import {
  addDriver,
  addFace,
  addGround,
  addPlates,
  addSeats,
  addTop,
  addTrim,
  addWheels,
  type PartDetail,
} from "./carParts";
import { CAR_SHAPES, type CarShape } from "./carShapes";
import { addCabin, addShell, createGlasshouse, type ShellDetail } from "./carShell";
import { createSkin } from "./carSkin";

interface Detail {
  readonly shell: ShellDetail;
  readonly parts: PartDetail;
  /** Height (m) of the dark ground: higher from afar, where the depth buffer is coarse. */
  readonly ground: number;
}

/** Near and far. */
const LEVELS: readonly Detail[] = [
  {
    shell: {
      ...{ corner: 4, arch: 11, side: 36, split: true, open: true, housings: true },
      rows: [0, 0.09, 0.25, 0.45, 0.6, 0.68, 0.86, 0.95, 1],
      across: [0, 0.3, 0.6, 0.84, 0.95, 0.955, 1],
      glass: [0, 0.055, 0.34, 0.64, 0.93, 1],
      screen: [0, 0.35, 0.68, 0.93, 1],
    },
    parts: { wheel: 22, near: true, lift: 0.007, cells: [6, 2] },
    ground: 0.015,
  },
  {
    shell: {
      ...{ corner: 2, arch: 7, side: 20, split: false, open: false, housings: false },
      rows: [0, 0.2, 0.45, 0.68, 0.9, 1],
      across: [0, 0.55, 1],
      glass: [0, 0.055, 0.93, 1],
      screen: [0, 0.93, 1],
    },
    parts: { wheel: 14, near: false, lift: 0.014, cells: [3, 1] },
    ground: 0.05,
  },
];
export const LEVEL_COUNT = LEVELS.length;

function build(shape: CarShape, design: CarDesign, { shell, parts, ground }: Detail): CarForm {
  const mold = new Mold();
  const skin = createSkin(shape, design);
  const house = createGlasshouse(design, skin, shape.height);
  addShell(mold, design, skin, shell);
  addCabin(mold, design, house, shell);
  addWheels(mold, shape, design, parts);
  addFace(mold, design, skin, parts);
  addTrim(mold, shape, design, skin, house, parts);
  if (parts.near) addSeats(mold, shape, design, skin);
  mold.mirror();
  addPlates(mold, design, skin, parts);
  addTop(mold, design, house, parts);
  if (parts.near) addDriver(mold, shape, design);
  addGround(mold, shape, ground);
  return mold.form();
}

const forms = new Map<string, CarForm>();

/** The mesh of a type (an index into CAR_SHAPES) at a level: 0 near, 1 far. */
export function carForm(variant: number, level: number): CarForm {
  const key = `${variant} ${level}`;
  const known = forms.get(key);
  if (known) return known;
  const form = build(
    CAR_SHAPES[variant] as CarShape,
    CAR_DESIGNS[variant] as CarDesign,
    LEVELS[level] as Detail,
  );
  forms.set(key, form);
  return form;
}
