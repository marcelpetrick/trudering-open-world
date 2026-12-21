// SPDX-License-Identifier: GPL-3.0-or-later

import type { SourceEntry } from "../ui/sources";

export const lookTextures = {
  plaster: {
    path: "textures/plaster.webp",
    what: "Plastered Wall 02",
    text: "Charlotte Baglioni",
    licence: "CC0",
    url: "https://polyhaven.com/a/plastered_wall_02",
  },
  roofTiles: {
    path: "textures/roof-tiles.webp",
    what: "Clay Roof Tiles",
    text: "Amal Kumar",
    licence: "CC0",
    url: "https://polyhaven.com/a/clay_roof_tiles",
  },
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

export const lookTextureCredits = Object.values(lookTextures);

export const houseSurfaceTextures = {
  concrete: { path: "textures/roads/concrete.webp" },
  paving: { path: "textures/roads/paving.webp" },
} as const;
