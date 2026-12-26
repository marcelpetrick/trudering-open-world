// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the patches of the tone curve and of the haze.
import { ShaderChunk } from "three";
import { describe, expect, it } from "vitest";
import { HAZE, TONE, installGrade } from "../../../src/look/grade";

describe("REQ-079 the grade", () => {
  const before = { ...ShaderChunk };

  it("puts the tone curve and the haze into three.js, once", () => {
    installGrade();
    const tone = ShaderChunk.tonemapping_pars_fragment;
    expect(tone).toContain(TONE);
    expect(tone.split("vec3 CustomToneMapping(")).toHaveLength(2);
    expect(ShaderChunk.fog_fragment).toContain(HAZE);
    // The linear fog of other scenes stays.
    expect(ShaderChunk.fog_fragment).toContain("smoothstep( fogNear, fogFar, vFogDepth )");
    const once = [tone, ShaderChunk.fog_fragment];
    installGrade();
    expect([ShaderChunk.tonemapping_pars_fragment, ShaderChunk.fog_fragment]).toEqual(once);
  });

  it("fails loudly when three.js has changed", () => {
    ShaderChunk.fog_fragment = "other";
    expect(() => installGrade()).toThrow("fog_fragment has changed: update the grade patch");
    Object.assign(ShaderChunk, before);
  });
});
