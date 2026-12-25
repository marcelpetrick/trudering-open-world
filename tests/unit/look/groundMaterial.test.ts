// SPDX-License-Identifier: GPL-3.0-or-later
import { NearestFilter, RedFormat, Texture } from "three";
import { expect, it } from "vitest";
import { prepareMask } from "../../../src/look/groundMaterial";

it("keeps one byte per place of the land-class mask, and no smaller copies (REQ-073)", () => {
  const mask = new Texture();
  prepareMask(mask);
  expect(mask.format).toBe(RedFormat);
  expect(mask.generateMipmaps).toBe(false);
  expect([mask.minFilter, mask.magFilter]).toEqual([NearestFilter, NearestFilter]);
});
