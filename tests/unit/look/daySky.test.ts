// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the sky of the day: a cheap one on low, and that of three.js with sun and clouds on high.
import { Color, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { SUN_AND_CLOUDS } from "../../../src/look/clouds";
import { createFlatSky, dressSky } from "../../../src/look/daySky";
import { onScreen } from "../../../src/look/dome";
import { DAY } from "../../../src/look/light";
import { clearSky } from "../../../src/look/sky";

/** The uniforms that a shader asks for, without those that three.js gives to each one. */
const asked = (shader: string) =>
  [...shader.matchAll(/uniform \w+ (\w+);/g)].map(([, name]) => name).sort();

describe("REQ-075 the sky of the day on low", () => {
  const horizon = new Color(0xadc9df);
  const dome = createFlatSky(DAY.toSun, horizon);
  const { fragmentShader, uniforms } = dome.material;

  it("has a sun and clouds, and each uniform that its shader asks for", () => {
    expect(fragmentShader).toContain(SUN_AND_CLOUDS);
    expect(asked(fragmentShader)).toEqual(Object.keys(uniforms).sort());
    // The second read of the picture is for high alone.
    expect(fragmentShader).not.toContain("#define SKY_FINE");
    const picture = (uniforms.skyClouds?.value as { image: { width: number } }).image;
    expect(picture.width).toBe(128);
  });

  it("puts the sun where the shadows point to", () => {
    const { x, y, z } = DAY.toSun;
    const length = Math.hypot(x, y, z);
    const sun = uniforms.skySun?.value as { toArray(): number[] };
    [x, y, z].forEach((part, axis) => expect(sun.toArray()[axis]).toBeCloseTo(part / length, 12));
  });

  it("ends in the colour of the haze, as it is on the screen", () => {
    expect((uniforms.skyHorizon?.value as Color).toArray()).toEqual(onScreen(horizon).toArray());
  });
});

describe("REQ-075 the sky of the day on high", () => {
  const haze = new Color(0.5, 0.6, 0.7);
  const clear = () => clearSky(new Vector3().copy(DAY.toSun).normalize());
  const sky = dressSky(clear(), DAY.toSun, haze);
  const { fragmentShader, vertexShader, uniforms } = sky.material;

  it("has the clouds with their second layer, and each uniform that its shaders ask for", () => {
    expect(fragmentShader.startsWith("#define SKY_FINE\n")).toBe(true);
    expect(fragmentShader.split("withSunAndClouds(")).toHaveLength(3);
    expect(asked(vertexShader + fragmentShader)).toEqual(Object.keys(uniforms).sort());
    expect((uniforms.skyHorizon?.value as Color).toArray()).toEqual(onScreen(haze).toArray());
  });

  it("goes over into the haze after the tone curve, once", () => {
    const [before, after] = fragmentShader.split("#include <tonemapping_fragment>");
    expect(before).toContain("vec3 way = direction;");
    expect(after).toContain("mix( skyHorizon, gl_FragColor.rgb,");
  });

  it("is drawn behind everything, from wherever the camera stands", () => {
    expect([sky.renderOrder, sky.frustumCulled, sky.scale.x]).toEqual([1000, false, 10_000]);
  });

  it("says so when three.js has another shader", () => {
    const other = clear();
    other.material.fragmentShader = "void main() {}";
    expect(() => dressSky(other, DAY.toSun, haze)).toThrow("update its patch");
  });
});
