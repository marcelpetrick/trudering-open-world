// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080: the colour of the horizon, also when the graphics card goes away meanwhile.
import { BackSide, Vector3, type WebGLRenderer } from "three";
import { describe, expect, it, vi } from "vitest";
import { USUAL_HORIZON, clearSky, horizonColor } from "../../../src/look/sky";

type Read = (...of: [unknown, number, number, number, number, Float32Array]) => Promise<unknown>;

/** A renderer that draws nothing; `read` answers for the graphics card. */
function rendererWith(read: Read, lost: () => boolean) {
  const renderer = {
    getContext: () => ({ isContextLost: lost }),
    ...{ getRenderTarget: () => null, setRenderTarget: () => undefined },
    ...{ render: vi.fn(), readRenderTargetPixelsAsync: vi.fn(read) },
  };
  return { renderer, colour: () => horizonColor(renderer as unknown as WebGLRenderer, sky) };
}
const sky = clearSky(new Vector3(0, 1, 0));
const never = () => new Promise<never>(() => undefined);

it("REQ-079 the sky has the uniforms that its shaders ask for, and is drawn behind everything", () => {
  const { uniforms, vertexShader, fragmentShader, side, depthWrite } = clearSky(
    new Vector3(0, 1, 0),
  ).material;
  const asked = [...`${vertexShader}${fragmentShader}`.matchAll(/uniform \w+ (\w+);/g)].map(
    ([, name]) => name,
  );
  expect(asked.sort()).toEqual(Object.keys(uniforms).sort());
  expect([side, depthWrite]).toEqual([BackSide, false]);
  expect(fragmentShader).toContain("vec3 direction = normalize(");
  // It draws no clouds and no sun of its own, so the baked light has none.
  expect([uniforms.cloudCoverage?.value, uniforms.showSunDisc?.value]).toEqual([0, 0]);
});

describe("REQ-073, REQ-080 the colour of the horizon", () => {
  it("is the average of all pictures around", async () => {
    const { colour, renderer } = rendererWith(
      (_target, _x, _y, _width, _height, pixels) => {
        pixels.forEach((_, i) => (pixels[i] = i < pixels.length / 2 ? 1 + (i % 4) : 3 + (i % 4)));
        return Promise.resolve();
      },
      () => false,
    );
    expect((await colour()).toArray()).toEqual([2, 3, 4]);
    expect(renderer.render).toHaveBeenCalledTimes(8);
  });

  it("is the usual one on a card that is gone already, and does not ask it", async () => {
    const { colour, renderer } = rendererWith(never, () => true);
    expect((await colour()).toArray()).toEqual([...USUAL_HORIZON]);
    expect(renderer.readRenderTargetPixelsAsync).not.toHaveBeenCalled();
  });

  it("is the usual one when the card goes away and never answers", async () => {
    let lost = false;
    const { colour } = rendererWith(
      () => {
        lost = true;
        return never();
      },
      () => lost,
    );
    expect((await colour()).toArray()).toEqual([...USUAL_HORIZON]);
  });

  it("is the usual one when the card says no", async () => {
    const { colour } = rendererWith(
      () => Promise.reject(new Error("lost")),
      () => false,
    );
    expect((await colour()).toArray()).toEqual([...USUAL_HORIZON]);
  });
});
