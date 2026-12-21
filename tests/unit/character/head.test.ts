// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it, vi } from "vitest";
import { FigureBuilder } from "../../../src/character/builder";
import { PALETTE, shade } from "../../../src/character/cloth";
import { addHead } from "../../../src/character/head";

it("shades the mouth line darker than the lip immediately below it", () => {
  const builder = new FigureBuilder();
  // Sample the continuous skull surface between the rows used to render the mesh.
  const sphere = vi.spyOn(builder, "sphere");
  addHead(builder);
  const skull = sphere.mock.calls[0]?.[2];
  if (!skull) throw new Error("Missing skull surface");
  expect(skull([0, 0, 1], 0, 0.678).color).toEqual(shade(PALETTE.lips, 0.6));
  expect(skull([0, 0, 1], 0, 0.688).color).toEqual(PALETTE.lips);
});
