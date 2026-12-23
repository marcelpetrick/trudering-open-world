// SPDX-License-Identifier: GPL-3.0-or-later

import type { SourceEntry } from "../ui/sources";
import type { ROOF_SURFACE, WALL_SURFACES } from "./surfaces";

export const lookTextures = {
  asphalt: {
    path: "textures/asphalt.webp",
    what: "Asphalt 02",
    text: "Rob Tuytel",
    licence: "CC0",
    url: "https://polyhaven.com/a/asphalt_02",
  },
  grass: {
    path: "textures/grass.webp",
    what: "Leafy Grass",
    text: "Charlotte Baglioni",
    licence: "CC0",
    url: "https://polyhaven.com/a/leafy_grass",
  },
  forestFloor: {
    path: "textures/forest-floor.webp",
    what: "Forest Floor",
    text: "eye-candy.xyz",
    licence: "CC0",
    url: "https://polyhaven.com/a/forest_floor",
  },
} as const satisfies Record<string, SourceEntry & { readonly path: string }>;

const polyHaven = (what: string, text: string, page: string) => ({
  what,
  text,
  licence: "CC0",
  url: `https://polyhaven.com/a/${page}`,
});

/** The images of the house finishes: `<name>.webp` and `<name>-normal.webp` in HOUSE_TEXTURES. */
export const HOUSE_TEXTURES = "textures/houses/";
export const houseTextures: Record<
  (typeof WALL_SURFACES)[number] | typeof ROOF_SURFACE,
  SourceEntry
> = {
  "plaster-smooth": polyHaven("Beige Wall 001", "Dimitrios Savva, Rico Cilliers", "beige_wall_001"),
  "plaster-rough": polyHaven("Beige Wall 002", "Dimitrios Savva, Rico Cilliers", "beige_wall_002"),
  brick: polyHaven("Red Bricks 04", "Rob Tuytel", "red_bricks_04"),
  clinker: polyHaven("Factory Brick", "Rob Tuytel", "factory_brick"),
  wood: polyHaven("Brown Planks 05", "Rob Tuytel", "brown_planks_05"),
  plinth: polyHaven("Plaster Grey 04", "Rob Tuytel", "plaster_grey_04"),
  "roof-tiles": polyHaven("Grey Roof 01", "Rob Tuytel", "grey_roof_01"),
};

export const lookTextureCredits: SourceEntry[] = [
  ...Object.values(houseTextures),
  ...Object.values(lookTextures),
];
