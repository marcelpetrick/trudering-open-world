// SPDX-License-Identifier: GPL-3.0-or-later
import { Mesh, MeshStandardMaterial, ShaderLib, type BufferGeometry } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { patchShader, ROAD_MATERIALS } from "../../../src/roads/materials";
import {
  dashPieces,
  groundHeight,
  markingGeometry,
  markingMesh,
  subdivide,
} from "../../../src/street/markings";

afterEach(() => vi.unstubAllGlobals());

describe("road marking dashes", () => {
  it("keeps a solid line whole", () => {
    expect(
      dashPieces([
        [0, 0],
        [10, 0],
      ]),
    ).toEqual([
      [
        [0, 0],
        [10, 0],
      ],
    ]);
  });

  it("cuts 3 m dashes with 6 m gaps from the start, across vertices", () => {
    const line: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 20],
    ];
    expect(dashPieces(line, [3, 6])).toEqual([
      [
        [0, 0],
        [3, 0],
      ],
      [
        [4, 5],
        [4, 8],
      ],
      [
        [4, 14],
        [4, 17],
      ],
    ]);
    expect(
      dashPieces(
        [
          [0, 0],
          [2, 0],
          [2, 3],
        ],
        [3, 6],
      ),
    ).toEqual([
      [
        [0, 0],
        [2, 0],
        [2, 1],
      ],
    ]);
  });

  it("drops a dash that would be cut short at the end, and skips repeated points", () => {
    expect(
      dashPieces(
        [
          [0, 0],
          [0, 0],
          [10, 0],
        ],
        [3, 6],
      ),
    ).toEqual([
      [
        [0, 0],
        [3, 0],
      ],
    ]);
  });

  it("subdivides long segments so the strip follows the ground", () => {
    expect(
      subdivide(
        [
          [0, 0],
          [5, 0],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [5 / 3, 0],
      [10 / 3, 0],
      [5, 0],
    ]);
    expect(
      subdivide(
        [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
    expect(
      subdivide(
        [
          [0, 0],
          [0, 0],
          [1, 0],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });
});

describe("ground height", () => {
  const terrain = (x: number, z: number) => x + z;

  it("takes the drawn road surface and falls back to the terrain off the road", () => {
    const road = (x: number) => (x < 5 ? 1.5 : undefined);
    const ground = groundHeight({ terrain, road });
    expect([ground(1, 2), ground(6, 2)]).toEqual([1.5, 8]);
    expect(groundHeight({ terrain })(3, 4)).toBe(7);
  });
});

describe("marking geometry", () => {
  const flat = (x: number, z: number) => 0.5 + x * 0 + z * 0;

  it("builds one white strip per dash, lifted above the road", () => {
    const geometry = markingGeometry(
      [
        {
          w: 0.5,
          p: [
            [0, 0],
            [2, 0],
          ],
        },
      ],
      [],
      flat,
    );
    const position = geometry.getAttribute("position");
    expect(position.count).toBe(4);
    expect(Array.from(position.array)).toEqual(
      [0, 0.52, -0.25, 0, 0.52, 0.25, 2, 0.52, -0.25, 2, 0.52, 0.25].map(Math.fround),
    );
    expect(Array.from(geometry.getIndex()?.array ?? [])).toEqual([0, 1, 2, 1, 3, 2]);
    expect(Array.from(geometry.getAttribute("color").array.slice(0, 3))).toEqual(
      [0.92, 0.92, 0.9].map(Math.fround),
    );
  });

  it("drops a line that collapses to one point and keeps reversals finite", () => {
    const collapsed = markingGeometry(
      [
        {
          w: 0.12,
          p: [
            [5, 5],
            [5, 5],
          ],
        },
      ],
      [],
      flat,
    );
    expect(collapsed.getAttribute("position").count).toBe(0);
    const reversal = markingGeometry(
      [
        {
          w: 0.12,
          p: [
            [0, 0],
            [1, 0],
            [0, 0],
          ],
        },
      ],
      [],
      flat,
    );
    const positions = Array.from(reversal.getAttribute("position").array);
    expect(positions).toHaveLength(18);
    expect(positions.every(Number.isFinite)).toBe(true);
    // At the turn the strip lies across the incoming segment.
    expect(positions.slice(6, 12)).toEqual([1, 0.52, -0.06, 1, 0.52, 0.06].map(Math.fround));
  });

  it("adds dark manhole covers as hexagons", () => {
    const geometry = markingGeometry([], [[3, 4]], flat);
    expect(geometry.getAttribute("position").count).toBe(7);
    expect(geometry.getIndex()?.count).toBe(18);
    expect(geometry.getAttribute("position").getY(0)).toBeCloseTo(0.51, 6);
  });
});

describe("REQ-079 the manhole covers of high quality", () => {
  const flat = () => 0.5;
  const line = {
    w: 0.5,
    p: [
      [0, 0],
      [2, 0],
    ] as const,
  };
  const page = (search: string) => ({
    location: { search },
    localStorage: { getItem: () => null, setItem: () => undefined },
    matchMedia: () => ({ matches: true }),
  });
  const numbers = (geometry: BufferGeometry, name: string) =>
    Array.from(geometry.getAttribute(name).array);
  const rounded = (values: readonly number[]) => values.map((value) => Number(value.toFixed(4)));

  it("are one square each, on which the shader draws a circle", () => {
    const geometry = markingGeometry([line], [[3, 4]], flat, true);
    // The line has 4 corners, and so has the cover.
    expect(rounded(numbers(geometry, "position").slice(12))).toEqual([
      2.5, 0.52, 3.5, 3.5, 0.52, 3.5, 2.5, 0.52, 4.5, 3.5, 0.52, 4.5,
    ]);
    expect(Array.from(geometry.getIndex()?.array ?? []).slice(6)).toEqual([4, 6, 5, 5, 6, 7]);
    // Metres from the middle of the cover, moved by 10 m; 0 on a line.
    expect(numbers(geometry, "across")).toEqual([
      ...[0, 0, 0, 0, 0, 0, 0, 0],
      ...[9.5, 9.5, 10.5, 9.5, 9.5, 10.5, 10.5, 10.5],
    ]);
  });

  it("lie along the slope of the street, but not up a kerb", () => {
    const heights = (heightAt: (x: number, z: number) => number) => {
      const geometry = markingGeometry([], [[3, 4]], heightAt, true);
      return rounded(numbers(geometry, "position").filter((_, at) => at % 3 === 1));
    };
    // 4 % up along x and 2 % down along z, from 0.05 m at the middle, and 2 cm of lift.
    expect(heights((x, z) => 0.01 + 0.04 * x - 0.02 * z)).toEqual([0.06, 0.1, 0.04, 0.08]);
    expect(heights((x) => (x > 3.05 ? 0.12 : 0))).toEqual([0.02, 0.02, 0.02, 0.02]);
  });

  it("follow the quality of the page, and low quality keeps its hexagons", () => {
    const corners = () => markingGeometry([], [[3, 4]], flat).getAttribute("position").count;
    expect(corners()).toBe(7);
    vi.stubGlobal("window", page("?quality=low"));
    expect(corners()).toBe(7);
    vi.stubGlobal("window", page("?quality=high"));
    expect(corners()).toBe(4);
    expect(markingGeometry([line], [[3, 4]], flat, false).hasAttribute("across")).toBe(false);
  });

  /** The markings as street life builds them, and their fragment shader. */
  const built = (high: boolean) => {
    const material = new MeshStandardMaterial({ vertexColors: true });
    const compile = (shader: Parameters<typeof patchShader>[0]) =>
      patchShader(shader, ROAD_MATERIALS.paint, true);
    material.onBeforeCompile = compile;
    const key = material.customProgramCacheKey();
    const mesh = markingMesh(markingGeometry([line], [[3, 4]], flat, high), material);
    const shader = { ...ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader as never, undefined as never);
    const plain = { ...ShaderLib.standard, uniforms: {} };
    compile(plain);
    return { material, compile, key, mesh, shader, plain };
  };

  it("leave the material and the shader of low quality as they were", () => {
    const { material, compile, key, mesh, shader, plain } = built(false);
    expect(mesh).toBeInstanceOf(Mesh);
    expect(material.onBeforeCompile === compile).toBe(true);
    expect(material.customProgramCacheKey()).toBe(key);
    expect(mesh.receiveShadow).toBe(false);
    expect(shader.fragmentShader).toBe(plain.fragmentShader);
  });

  it("are round iron with a ring around it, and go before they can flicker", () => {
    const { material, key, mesh, shader, plain } = built(true);
    const { fragmentShader } = shader;
    expect(material.customProgramCacheKey()).not.toBe(key);
    expect(shader.vertexShader).toBe(plain.vertexShader);
    expect(fragmentShader).toContain("float away = length(place);");
    // The studs become one grey before they are thinner than two pixels.
    expect(fragmentShader).toContain("float fine = 1.0 - smoothstep(0.010, 0.022, metre);");
    // The fade of the street comes first in the shader, so the cover multiplies and keeps it.
    const fade = fragmentShader.indexOf("smoothstep(85.0, 115.0,");
    const own = fragmentShader.indexOf("diffuseColor.a *= smoothstep(-metre, metre,");
    expect(fade).toBeGreaterThan(0);
    expect(own).toBeGreaterThan(fade);
    expect(fragmentShader).not.toMatch(/diffuseColor\.a = /);
    // The lines take no shadow, as before; a cover does.
    expect(mesh.receiveShadow).toBe(true);
    expect(fragmentShader).toContain("bool coverShadow = receiveShadow && onCover;");
  });

  it("shine only in the light that falls on them", () => {
    const { shader, plain } = built(true);
    const glow = (source: string) => source.match(/totalEmissiveRadiance|gl_FragColor/g)?.length;
    expect(glow(shader.fragmentShader)).toBe(glow(plain.fragmentShader));
    // All that is new stands before the light is worked out.
    const lit = "#include <lights_fragment_begin>";
    const after = (source: string) => source.slice(source.indexOf(lit));
    expect(after(shader.fragmentShader)).toBe(after(plain.fragmentShader));
  });

  it("stop when an update of three.js moves a place in the shader", () => {
    const { material } = built(true);
    const fragmentShader = ShaderLib.standard.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      "",
    );
    const shader = { ...ShaderLib.standard, fragmentShader, uniforms: {} };
    expect(() => material.onBeforeCompile(shader as never, undefined as never)).toThrow(
      "Shader anchor #include <normal_fragment_maps> not found.",
    );
  });
});
