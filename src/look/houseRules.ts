// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-033, A-55: fixed rules that make the houses of the world data look like Trudering.
import { PUBLIC_USE, type HouseStyles } from "./houseStyle";

/** Rows of the appearance table: the OpenStreetMap tags of a building, null where one is missing. */
export type OsmRows = Readonly<Record<string, readonly (string | number | null)[] | undefined>>;
/** Places in a row (OSM_FIELDS in pipeline/appearance.py). */
const TAGGED_USE = 0;
const TAGGED_COLOUR = 1;
const TAGGED_MATERIAL = 3;

/** Render colours of the area: mostly white and cream, some pale yellow, few others. */
export const PLASTER_COLOURS: readonly string[] = [
  "#f0ede5",
  "#efe2c2",
  "#ebd292",
  "#e2d3b8",
  "#f0ede5",
  "#d3cfc5",
  "#efe2c2",
  "#dcbd84",
  "#ebd292",
  "#f0ede5",
  "#efe2c2",
  "#e4b99e",
  "#f1e9d6",
  "#ebd292",
  "#c3d0ae",
  "#f0ede5",
  "#efe2c2",
  "#e2d3b8",
  "#b9cbd5",
];

/** The largest distance between the channels of a render colour, in sRGB levels. */
const MAX_SPREAD = 88;
/** Fresh white paint reflects about 88 % of the light; a brighter wall loses its texture. */
const MAX_LEVEL = 242;

/**
 * Makes a loud colour (#rrggbb) pale: its brightest channel stays, the others move towards it.
 * Then darkens a colour that no paint reaches.
 */
export function calmColour(colour: string): string {
  const channels = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
  const high = Math.max(...channels);
  const spread = high - Math.min(...channels);
  const pale = Math.min(1, MAX_SPREAD / spread);
  const dim = Math.min(1, MAX_LEVEL / high);
  return `#${channels
    .map((channel) => Math.round((high - (high - channel) * pale) * dim))
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * The bus shelters that the survey has as buildings; the game leaves its own ones out there
 * (STOP_REPAIRS in src/street/index.ts). Without this they are huts with a front door.
 */
const SHELTERS: ReadonlySet<string> = new Set(["7310721", "2069663", "15290222", "1614857"]);
const SHELTER_STYLE: HouseStyles[string] = ["concrete", "#c4c6c3", "metal", 0, 0, false, null];

/** The uses of a building where nobody lives, so hardly a window is lit at night (REQ-075). */
const PUBLIC_TAGS: ReadonlySet<unknown> = new Set(
  (
    "school kindergarten retail supermarket kiosk commercial office industrial warehouse " +
    "sports_centre fire_station church chapel civic public parish_hall"
  ).split(" "),
);

/** One untagged brick house in five stays brick. */
const staysBrick = (key: number) => (key >>> 4) % 5 === 3;

/**
 * Bare brick is rare in Trudering: brick and clinker walls without an OpenStreetMap material
 * become plaster, except for one house in five. Plaster shows the mapped colour or one from
 * the local palette. Loud mapped colours of plaster and concrete become pale. Four buildings
 * are bus shelters. Schools, shops and offices get a mark for their windows at night.
 */
export function localStyles(styles: HouseStyles, rows: OsmRows): HouseStyles {
  const local: Record<string, HouseStyles[string]> = {};
  for (const [key, style] of Object.entries(styles)) {
    const id = Number(key);
    const [given, colour, roof, storeys, details, ...rest] = style;
    const tagged = rows[key]?.[TAGGED_COLOUR] != null;
    const guessed = (given === "brick" || given === "clinker") && !rows[key]?.[TAGGED_MATERIAL];
    const finish = guessed && (tagged || !staysBrick(id)) ? "plaster" : given;
    const own =
      finish === "plaster" && !tagged
        ? (PLASTER_COLOURS[(id >>> 7) % PLASTER_COLOURS.length] as string)
        : colour;
    const calm = finish === "plaster" || finish === "concrete" ? calmColour(own) : own;
    const use = PUBLIC_TAGS.has(rows[key]?.[TAGGED_USE]) ? PUBLIC_USE : 0;
    local[key] = SHELTERS.has(key)
      ? SHELTER_STYLE
      : [finish, calm, roof, storeys, details | use, ...rest];
  }
  return local;
}

/** A stable whole number from 0 to 255 for the small differences between buildings. */
export function buildingSeed(id: number): number {
  return Math.imul(id, 2654435761) >>> 24;
}
