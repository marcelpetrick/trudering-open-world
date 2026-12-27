// SPDX-License-Identifier: GPL-3.0-or-later
// The paint shop (REQ-050): the colours of the player's car, the stored choice, and the rule where
// painting works. Pure: the browser storage is passed in.
import { carStopsAt, type MissionPlayer } from "./mission";
import type { Place } from "./places";

/** The names of the colours are in src/text (REQ-084). */
export type ColourId =
  | "red"
  | "yellow"
  | "orange"
  | "green"
  | "turquoise"
  | "blue"
  | "violet"
  | "white"
  | "silver"
  | "black";

export interface CarColour {
  readonly id: ColourId;
  /** sRGB, as three.js takes it for a material. */
  readonly hex: number;
}

/** The paint of the new car (src/car/model.ts). */
export const FIRST_COLOUR: CarColour = { id: "red", hex: 0xb8142c };

export const CAR_COLOURS: readonly CarColour[] = [
  FIRST_COLOUR,
  { id: "yellow", hex: 0xf2c014 },
  { id: "orange", hex: 0xe0661a },
  { id: "green", hex: 0x2f7d46 },
  { id: "turquoise", hex: 0x1f9e9a },
  { id: "blue", hex: 0x1746c8 },
  { id: "violet", hex: 0x6a3d8f },
  { id: "white", hex: 0xf0f0ea },
  { id: "silver", hex: 0xa9afb3 },
  { id: "black", hex: 0x17191c },
];

export const PAINT_STORAGE_KEY = "trudering-open-world.car-colour";

/** The colour with this id; undefined for an unknown one. */
export function colourOf(id: string | null | undefined): CarColour | undefined {
  return CAR_COLOURS.find((colour) => colour.id === id);
}

function readColour(storage: () => Pick<Storage, "getItem">): CarColour | undefined {
  try {
    return colourOf(storage().getItem(PAINT_STORAGE_KEY));
  } catch {
    return undefined;
  }
}

export interface CarPaint {
  /** The colour that the player chose; undefined until then: each vehicle has its own first one. */
  readonly current: CarColour | undefined;
  /** Changes the colour at once and stores it until it is changed again. */
  set(id: string): void;
}

/** The storage comes from a getter, because reading window.localStorage itself can throw. */
export function createCarPaint(storage: () => Pick<Storage, "getItem" | "setItem">): CarPaint {
  let current = readColour(storage);
  return {
    get current() {
      return current;
    },
    set(id) {
      const chosen = (current = colourOf(id) ?? FIRST_COLOUR);
      try {
        storage().setItem(PAINT_STORAGE_KEY, chosen.id);
      } catch {
        // Blocked or full storage: the colour holds until the page closes.
      }
    },
  };
}

/**
 * The car repair shop that can paint the car now: the nearest one within 10 m of its visit point,
 * with the player in the car and below 10 km/h.
 */
export function paintShopAt(player: MissionPlayer, places: readonly Place[]): Place | undefined {
  const far = ({ visit }: Place) => Math.hypot(player.x - visit.x, player.z - visit.z);
  return places
    .filter(({ kind, visit }) => kind === "car_repair" && carStopsAt(player, visit))
    .toSorted((a, b) => far(a) - far(b))[0];
}
