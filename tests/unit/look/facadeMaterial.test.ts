// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the shader text of the walls and roofs, as three.js would build it. The numbers of the
// mirror and the downpipe run here: mix, clamp and vec3 mean the same as in the shader.
import { ShaderLib, type MeshStandardMaterial, type WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";
import {
  createFacadeMaterial,
  createPlinthMaterial,
  createRoofMaterial,
} from "../../../src/look/facadeMaterial";
import { PIPE_ASIDE, PIPE_HALF, PUBLIC_MARK } from "../../../src/look/facadeGeometry";
import { createHouseSurfaces } from "../../../src/look/surfaces";
import { glowUniforms } from "../../../src/night/windowGlow";

type Make = typeof createFacadeMaterial;
const { vertexShader, fragmentShader } = ShaderLib.standard;

/** The shader of a material on high (with relief) or low; the images are never asked for. */
function compiled(make: Make, relief: boolean, source = { vertexShader, fragmentShader }) {
  const surfaces = {
    ...createHouseSurfaces(() => Promise.reject(new Error("no image")), relief),
    attach: () => undefined,
  };
  const material: MeshStandardMaterial = make(surfaces);
  const shader = { ...source, uniforms: {} as Record<string, unknown> };
  type Shader = Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader as unknown as Shader, undefined as unknown as WebGLRenderer);
  return shader;
}

type Value = number | number[];
const each = (value: Value, at: number) => (typeof value === "number" ? value : (value[at] ?? NaN));
const LANGUAGE = {
  vec3: (...parts: number[]) => (parts.length === 1 ? Array(3).fill(parts[0]) : parts) as number[],
  mix: (from: number[], to: number[], share: Value) =>
    from.map((value, at) => value + ((to[at] ?? NaN) - value) * each(share, at)),
  clamp: (value: number, low: number, high: number) => Math.min(high, Math.max(low, value)),
};

/** The right side of the line of the shader that sets this number, as a function of its inputs. */
function line(text: string, name: string, inputs: readonly string[]) {
  const code = new RegExp(`(?:float|vec3) ${name} = ([^;]+);`).exec(text)?.[1];
  if (!code) throw new Error(`The shader does not set ${name}.`);
  const words = Object.keys(LANGUAGE);
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the text is our own shader
  const run = new Function(...words, ...inputs, `return ${code};`) as (...all: unknown[]) => Value;
  return (...values: unknown[]) => run(...Object.values(LANGUAGE), ...values);
}

const MIRRORS: [string, Make][] = [
  ["walls", createFacadeMaterial],
  ["roofs", createRoofMaterial],
];

describe.each(MIRRORS)("REQ-079 the sky in the panes of the %s", (_, make) => {
  const high = compiled(make, true);
  const view = line(high.fragmentShader, "view", ["cloud", "open", "lookNight"]);

  it("gets more light and clouds by day", () => {
    expect(view(0, 1, 0)).toEqual([3.2, 3.2, 3.2]);
    expect(view(1, 1, 0)).toEqual([5.4, 4.9, 4.5]);
  });

  it("is the plain dark sky at night: no gain and no clouds", () => {
    for (const cloud of [0, 0.5, 1]) {
      for (const channel of view(cloud, 1, 1) as number[]) expect(channel).toBeCloseTo(1, 12);
    }
  });

  it("stands above the dark line of the roofs by day and at night", () => {
    for (const night of [0, 1]) expect(view(0, 0, night)).toEqual([0.55, 0.57, 0.54]);
  });

  it("follows the time of day of the lit windows", () => {
    expect(high.fragmentShader.match(/uniform float lookNight;/g)).toHaveLength(1);
    expect(high.uniforms.lookNight).toBe(glowUniforms.lookNight);
  });

  it("is missing on low, which keeps the light of three.js", () => {
    const { fragmentShader: low } = compiled(make, false);
    expect(low).not.toContain("mirrored");
    expect(low).toContain("#include <lights_fragment_end>");
    expect(high.fragmentShader).toContain("radiance *= mix(vec3(1.0), view,");
  });
});

it("REQ-079 the roofs do not ask for the time of day on low", () => {
  expect(compiled(createRoofMaterial, false).uniforms).not.toHaveProperty("lookNight");
});

describe("REQ-079 the drawn downpipe", () => {
  const { fragmentShader: high } = compiled(createFacadeMaterial, true);

  it("moves with the view, but never past the end of its wall", () => {
    const shift = line(high, "pipeShift", ["slide"]);
    const room = PIPE_ASIDE - PIPE_HALF;
    expect(shift({ x: 1 })).toBeCloseTo(0.07, 12);
    expect(shift({ x: -1 })).toBeCloseTo(-0.07, 12);
    // The slide goes up to 5 at a flat angle.
    expect(shift({ x: 5 })).toBeCloseTo(room, 3);
    expect(shift({ x: -5 })).toBeCloseTo(-room, 3);
    expect(high).toContain("vec2 pipeCell = vec2(uv.x - vLookDoor.x - pipeShift,");
  });

  it("is with its clips as wide as the place that the geometry keeps free", () => {
    const half = line(high, "pipeHalf", ["clip"]);
    expect(half(1)).toBeCloseTo(PIPE_HALF, 12);
    expect(half(0)).toBeCloseTo(0.05, 12);
  });

  it("is drawn on high only, and hides the glass behind it", () => {
    expect(high).toContain("surface = mix(surface, pipeColour * (1.0 - 0.25 * clip), pipe);");
    expect(high).toContain("glass *= 1.0 - pipe;");
    const low = compiled(createFacadeMaterial, false).fragmentShader;
    expect(low).toContain("float pipe = 0.0;");
    expect(low).not.toContain("pipeCell");
  });
});

describe("REQ-075 the lit windows of public buildings", () => {
  const { fragmentShader: text } = compiled(createFacadeMaterial, false);

  it("know them by the part of the storeys behind the point", () => {
    const code = /bool publicUse = ([^;]+);/
      .exec(text)?.[1]
      ?.replace("vLookFacadeLayout.w", "layout");
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the text is our own shader
    const marked = new Function("layout", "storeys", `return ${code};`) as (
      layout: number,
      storeys: number,
    ) => boolean;
    expect(marked(3 + PUBLIC_MARK, 3)).toBe(true);
    expect(marked(3, 3)).toBe(false);
    // Between the corners of a wall the number can move a little.
    expect([marked(3.0001, 3), marked(2.9999, 3)]).toEqual([false, false]);
  });

  it("are as few and as cold as those of a hall, near and far", () => {
    expect(text).toContain("float wide = large || publicUse ? 1.0 : 0.0;");
    expect(text).toMatch(/vec3 far = \(wide > 0\.5 \? vec3\(0\.720, 0\.870, 1\.000\) :/);
  });
});

describe("the anchors of the house shaders", () => {
  const ALL: [string, Make, string[]][] = [
    [
      "walls",
      createFacadeMaterial,
      [
        "color_fragment",
        "roughnessmap_fragment",
        "emissivemap_fragment",
        "normal_fragment_maps",
        "lights_physical_fragment",
        "lights_fragment_end",
      ],
    ],
    [
      "roofs",
      createRoofMaterial,
      [
        "color_fragment",
        "roughnessmap_fragment",
        "normal_fragment_maps",
        "lights_physical_fragment",
        "lights_fragment_end",
      ],
    ],
    ["plinths", createPlinthMaterial, ["color_fragment", "normal_fragment_maps"]],
  ];

  it.each(ALL)("stops for the %s when three.js has moved one", (_, make, anchors) => {
    for (const anchor of ["common", ...anchors].map((name) => `#include <${name}>`)) {
      const moved = { vertexShader, fragmentShader: fragmentShader.replace(anchor, "") };
      expect(() => compiled(make, true, moved), anchor).toThrow(anchor);
    }
    for (const anchor of ["#include <common>", "#include <begin_vertex>"]) {
      const moved = { vertexShader: vertexShader.replace(anchor, ""), fragmentShader };
      expect(() => compiled(make, true, moved), anchor).toThrow(anchor);
    }
  });

  it.each(ALL)("gives each number and picture that the shader of the %s reads", (_, make) => {
    for (const relief of [true, false]) {
      const { fragmentShader: text, uniforms } = compiled(make, relief);
      const names = [...text.matchAll(/uniform (?:\w+ )?\w+ (look\w+)[;[]/g)].map(
        ([, name]) => name,
      );
      expect(names.length).toBeGreaterThan(1);
      for (const name of names) expect(uniforms).toHaveProperty(name as string);
    }
  });
});
