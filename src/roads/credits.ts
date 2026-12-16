// SPDX-License-Identifier: GPL-3.0-or-later
import type { SourceEntry } from "../ui/sources";

/** Credit for a texture in web/public/textures/roads/, in the shape of the Sources dialog. */
export interface TextureCredit extends SourceEntry {
  readonly file: string;
}

/** Textures shipped with the roads (REQ-017), all CC0 1.0 from Poly Haven, 1024 px. */
export const TEXTURE_CREDITS: readonly TextureCredit[] = [
  {
    file: "asphalt.webp",
    what: "Clean Asphalt texture",
    text: "Dimitrios Savva, Poly Haven",
    licence: "CC0 1.0",
    url: "https://polyhaven.com/a/clean_asphalt",
  },
  {
    file: "paving.webp",
    what: "Concrete Pavement texture",
    text: "Charlotte Baglioni, Poly Haven",
    licence: "CC0 1.0",
    url: "https://polyhaven.com/a/concrete_pavement",
  },
  {
    file: "concrete.webp",
    what: "Concrete Floor 02 texture",
    text: "Rob Tuytel, Poly Haven",
    licence: "CC0 1.0",
    url: "https://polyhaven.com/a/concrete_floor_02",
  },
];
