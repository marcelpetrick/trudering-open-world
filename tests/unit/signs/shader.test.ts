// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045: the street-sign plate shader edit, checked against the shaders of the pinned three.js.
import { ShaderLib } from "three";
import { describe, expect, it } from "vitest";
import { BACK, EDGE, FRONT } from "../../../src/signs/geometry";
import { injectChunk, patchPlateShader } from "../../../src/signs/shader";

describe("injectChunk", () => {
  it("adds code after the chunk include", () => {
    expect(injectChunk("a\n#include <map_fragment>\nb", "map_fragment", "c")).toBe(
      "a\n#include <map_fragment>\nc\nb",
    );
  });

  it("replaces the chunk include when asked", () => {
    expect(injectChunk("a\n#include <uv_vertex>\nb", "uv_vertex", "c", true)).toBe("a\nc\nb");
  });

  it("throws with the chunk name when the include is gone", () => {
    expect(() => injectChunk("void main() {}", "uv_vertex", "c")).toThrow(
      "Street signs: shader chunk uv_vertex is missing.",
    );
  });
});

describe("patchPlateShader", () => {
  const shader = () => ({
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  });

  it("places each plate vertex from its anchor and size, and maps it into the atlas", () => {
    const patched = shader();
    patchPlateShader(patched);
    expect(patched.vertexShader.startsWith("attribute vec2 plateAnchor;\n")).toBe(true);
    expect(patched.vertexShader).not.toContain("#include <uv_vertex>");
    expect(patched.vertexShader).toContain("vMapUv = plateUv.xy + plateFace * plateUv.zw;");
    expect(patched.vertexShader).toContain("#include <begin_vertex>\ntransformed.xy = platePoint;");
  });

  it("shows the name on the front only, as each street has a plate on both sides of the pole", () => {
    const patched = shader();
    patchPlateShader(patched);
    const limit = /vPlateEdge = step\(([\d.]+), platePart\);/.exec(patched.vertexShader)?.[1];
    // As in GLSL: 0 below the limit, 1 from it on. 1 is bare metal.
    const metal = (part: number) => (part < Number(limit) ? 0 : 1);
    expect([FRONT, BACK, EDGE].map(metal)).toEqual([0, 1, 1]);
  });

  it("paints the back and the edge as metal and keeps the face bright", () => {
    const patched = shader();
    patchPlateShader(patched);
    const fragment = patched.fragmentShader;
    expect(fragment.startsWith("varying float vPlateEdge;\n")).toBe(true);
    expect(fragment).toContain("#include <map_fragment>\ndiffuseColor.rgb = mix(");
    expect(fragment).toContain("#include <metalnessmap_fragment>\nroughnessFactor = mix(");
    expect(fragment).toContain("#include <emissivemap_fragment>\ntotalEmissiveRadiance +=");
  });

  it("stops on a shader without the expected chunks", () => {
    expect(() => patchPlateShader({ vertexShader: "", fragmentShader: "" })).toThrow(
      "Street signs: shader chunk uv_vertex is missing.",
    );
  });
});
