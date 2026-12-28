// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: things that no light falls on follow one number, so they do not glow at night.
import { Group, Mesh, MeshBasicMaterial, type ShaderMaterial } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createCarEffects } from "../../../src/fx/index";
import { DAY, light, unlit } from "../../../src/look/light";
import { dimWithLight, DIM_SMOKE } from "../../../src/look/unlit";
import { createTargetMarker } from "../../../src/missions/marker";
import { createSteam } from "../../../src/npc/steam";

afterEach(() => {
  light.set(DAY);
});

/** What three.js does just before it draws the thing. */
const draw = (mesh: Mesh) => {
  (mesh.onBeforeRender as unknown as () => void)();
};

describe("a thing with one colour", () => {
  it("has its own colour by day and a part of it at night, however often it is drawn", () => {
    const mesh = dimWithLight(new Mesh(undefined, new MeshBasicMaterial({ color: 0xff8040 })));
    const { color } = mesh.material;
    const day = color.toArray();
    draw(mesh);
    expect(color.toArray()).toEqual(day);
    light.set({ unlit: 0.25 });
    draw(mesh);
    draw(mesh);
    color.toArray().forEach((part, i) => expect(part).toBeCloseTo((day[i] ?? 9) / 4, 12));
    light.set({ unlit: 1 });
    draw(mesh);
    expect(color.toArray()).toEqual(day);
  });

  it("is the mark of an errand", () => {
    const { mesh } = createTargetMarker(() => 0);
    const { color } = mesh.material as MeshBasicMaterial;
    const { b } = color;
    light.set({ unlit: 0.25 });
    draw(mesh);
    expect(color.b).toBeCloseTo(b / 4, 12);
  });
});

describe("smoke, dust and steam", () => {
  const [smoke] = createCarEffects().group.children;
  const materials = {
    smoke: (smoke as Mesh).material as ShaderMaterial,
    steam: createSteam(new Group()).points.material,
  };

  it.each(["smoke", "steam"] as const)("get darker with the shared number: %s", (name) => {
    const { uniforms, vertexShader } = materials[name];
    expect(uniforms.unlit).toBe(unlit);
    expect(vertexShader).toContain(DIM_SMOKE);
  });

  it("leaves flames as they are: they add light and have no cover", () => {
    expect(DIM_SMOKE).toContain("if (tint.a > 0.0)");
  });
});
