// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { lookTextureCredits } from "../../../src/look/credits";

it("ships one credited CC0 WebP per texture role within the byte budget", () => {
  expect(lookTextureCredits.map(({ path, text }) => [path, text])).toEqual([
    ["textures/plaster.webp", "Charlotte Baglioni"],
    ["textures/roof-tiles.webp", "Amal Kumar"],
    ["textures/asphalt.webp", "Rob Tuytel"],
    ["textures/grass.webp", "Charlotte Baglioni"],
    ["textures/forest-floor.webp", "eye-candy.xyz"],
  ]);
  for (const { path, licence, url } of lookTextureCredits) {
    expect(licence).toBe("CC0");
    expect(new URL(url).origin).toBe("https://polyhaven.com");
    const file = readFileSync(new URL(`../../../web/public/${path}`, import.meta.url));
    expect(file.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(file.subarray(8, 12).toString("ascii")).toBe("WEBP");
    expect(file.readUInt32LE(4) + 8).toBe(file.length);
    expect(file.length).toBeLessThan(400_000);
  }
});
