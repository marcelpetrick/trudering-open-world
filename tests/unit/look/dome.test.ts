// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: what the skies of the day and of the night have in common.
import { BackSide, Color, SRGBColorSpace } from "three";
import { describe, expect, it } from "vitest";
import { createDome, onScreen } from "../../../src/look/dome";

describe("a dome", () => {
  it("is seen from inside, behind everything, and hides nothing", () => {
    const dome = createDome("sky", "void main() {}", { tint: { value: 1 } });
    const { side, depthWrite, uniforms, fog } = dome.material;
    expect([side, depthWrite, fog]).toEqual([BackSide, false, false]);
    expect(uniforms).toEqual({ tint: { value: 1 } });
    expect([dome.name, dome.frustumCulled, dome.renderOrder]).toEqual(["sky", false, 1000]);
    // At the far end of the depth, wherever the camera stands.
    expect(dome.material.vertexShader).toContain("gl_Position.z = gl_Position.w;");
    expect(dome.material.vertexShader).toContain("mat3( viewMatrix ) * position");
  });
});

it("a colour as it is on the screen", () => {
  const colour = new Color(0xadc9df);
  expect(onScreen(colour).toArray()).toEqual(
    Object.values(colour.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace)),
  );
});
