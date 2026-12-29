// SPDX-License-Identifier: GPL-3.0-or-later
import { treeCredits } from "../../../src/trees/credits";
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEXTURE_CREDITS } from "../../../src/roads/credits";
import { ROAD_MATERIALS } from "../../../src/roads/materials";
import { collectSources } from "../../../src/ui/sources";

describe("road textures", () => {
  it("use the three shipped files and leave the paint plain", () => {
    expect(ROAD_MATERIALS.asphalt.texture).toBe("asphalt.webp");
    expect(ROAD_MATERIALS.paving.texture).toBe("paving.webp");
    expect(ROAD_MATERIALS.concrete.texture).toBe("concrete.webp");
    expect(ROAD_MATERIALS.paint.texture).toBeUndefined();
    const folder = new URL("../../../web/public/textures/roads/", import.meta.url);
    expect(readdirSync(folder).sort()).toEqual(["asphalt.webp", "concrete.webp", "paving.webp"]);
  });

  it("are credited once each, in the shape of the Sources dialog", () => {
    expect(TEXTURE_CREDITS).toEqual([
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
    ]);
    // Each texture is its own line next to the tree textures, the seven engine recordings, those of
    // the levers and the siren, the three recordings of the crows, the voice of the driver, the stars, two
    // libraries and the game itself.
    const lines = collectSources({ attribution: TEXTURE_CREDITS }).map((entry) => entry.what);
    expect(lines).toHaveLength(TEXTURE_CREDITS.length + treeCredits.length + 17);
    expect(lines).toContain("Concrete Pavement texture");
  });
});
