// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the light of the street lamps and of the traffic, drawn from above in one draw call.
import {
  Color,
  HalfFloatType,
  UnsignedByteType,
  Vector3,
  type InstancedBufferGeometry,
  type Mesh,
  type Object3D,
  type ShaderMaterial,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { MAP_HEIGHT } from "../../../src/look/lampLight";
import { createLampMap, fieldFor, MAP_PIXELS, MOST_PATCHES } from "../../../src/night/lampMap";

/** A renderer that notes what it is told; `floats`: the card can draw into half floats. */
function fakeRenderer(floats = true) {
  const steps: string[] = [];
  let alpha = 1;
  let target: WebGLRenderTarget | null = null;
  const renderer = {
    extensions: { has: vi.fn((name: string) => floats && name === "EXT_color_buffer_float") },
    getClearColor: (into: Color) => into.set(0x123456),
    getClearAlpha: () => alpha,
    setClearColor: (colour: Color | number, next: number) => {
      alpha = next;
      steps.push(`clear ${new Color(colour).getHexString()} ${next}`);
    },
    getRenderTarget: () => target,
    setRenderTarget: (next: WebGLRenderTarget | null) => {
      target = next;
      steps.push(next ? "map" : "screen");
    },
    render: (scene: Object3D) => steps.push(`draw ${scene.children.length}`),
  };
  return { renderer: renderer as unknown as WebGLRenderer, steps };
}
const LEVEL = new Vector3(0, 0, -1);

describe("REQ-075 the piece of land that the map shows", () => {
  it("is 256 m wide near the ground, most of it ahead of the camera", () => {
    const field = fieldFor(new Vector3(100, 5, 200), LEVEL, 0);
    expect(field.edge).toBe(256);
    expect(field.x).toBeCloseTo(100, 0);
    expect(field.z).toBeCloseTo(200 - 0.3 * 256, 0);
  });

  it("moves in whole pixels, so that the pools of light do not swim", () => {
    const pixel = 256 / MAP_PIXELS;
    for (const x of [0.1, 7.31, -93.77]) {
      const field = fieldFor(new Vector3(x, 5, 2 * x), LEVEL, 0);
      expect(field.x / pixel).toBeCloseTo(Math.round(field.x / pixel), 9);
      expect(field.z / pixel).toBeCloseTo(Math.round(field.z / pixel), 9);
    }
  });

  it("lies around the camera when that looks straight down", () => {
    const field = fieldFor(new Vector3(8, 30, 4), new Vector3(0, -1, 0), 0);
    expect([field.x, field.z]).toEqual([8, 4]);
  });

  it("grows with the height above the ground, up to four times", () => {
    const edges = [40, 80, 400].map((y) => fieldFor(new Vector3(0, y + 13, 0), LEVEL, 13).edge);
    expect(edges).toEqual([256, 512, 1024]);
  });
});

describe("REQ-075 the map", () => {
  const field = { x: 10, z: -20, edge: 256 };
  const parts = (scene: Object3D) => {
    const mesh = scene.children[0] as Mesh<InstancedBufferGeometry, ShaderMaterial>;
    return { mesh, geometry: mesh.geometry, uniforms: mesh.material.uniforms };
  };

  it("draws all patches in one call, and leaves the renderer as it was", () => {
    const { renderer, steps } = fakeRenderer();
    const map = createLampMap(renderer);
    map.begin(field);
    map.pool(12, 13, -18, 11, [1, 0.8, 0.6]);
    map.beam({ x: 0, y: 13, z: 0 }, 0, [2, 2, 2]);
    map.draw(renderer);
    // Height 0 is the lowest place of all: so any patch is higher.
    expect(steps).toEqual(["map", "clear 000000 0", "draw 1", "screen", "clear 123456 1"]);
    const { geometry, uniforms } = parts(map.scene);
    expect(geometry.instanceCount).toBe(2);
    expect(uniforms.field?.value).toEqual(new Vector3(10, -20, 1 / 256));
  });

  it("gives the renderer back also when the draw call fails (REQ-080)", () => {
    const { renderer, steps } = fakeRenderer();
    renderer.render = () => {
      throw new Error("lost");
    };
    const map = createLampMap(renderer);
    map.begin(field);
    expect(() => {
      map.draw(renderer);
    }).toThrow("lost");
    expect(steps).toEqual(["map", "clear 000000 0", "screen", "clear 123456 1"]);
  });

  it("holds a fiftieth of the light in bytes, which end at 1", () => {
    for (const [floats, scale] of [
      [true, 1],
      [false, 50],
    ] as const) {
      const map = createLampMap(fakeRenderer(floats).renderer);
      expect(map.scale).toBe(scale);
      expect(parts(map.scene).uniforms.scale?.value).toBe(scale);
    }
  });

  it("keeps half floats where the card can draw them, else bytes", () => {
    expect(createLampMap(fakeRenderer().renderer).texture.type).toBe(HalfFloatType);
    expect(createLampMap(fakeRenderer(false).renderer).texture.type).toBe(UnsignedByteType);
  });

  it("writes place, size, light and the height of the ground of a pool", () => {
    const { renderer } = fakeRenderer();
    const map = createLampMap(renderer);
    map.begin(field);
    map.pool(12, 13, -18, 11, [1, 0.5, 0.25]);
    const { geometry } = parts(map.scene);
    const row = (name: string) =>
      [0, 1, 2, 3].map((k) => geometry.getAttribute(name).getComponent(0, k));
    const [low, range] = MAP_HEIGHT;
    expect(row("place").slice(0, 2)).toEqual([12, -18]);
    expect(row("place")[2]).toBeCloseTo((13 - low) / range, 6);
    expect(row("place")[3]).toBe(0);
    expect(row("span")).toEqual([0, 1, 11, 11]);
    expect(row("tint").slice(0, 3)).toEqual([1, 0.5, 0.25]);
  });

  it("lays a beam ahead of its lamps", () => {
    const { renderer } = fakeRenderer();
    const map = createLampMap(renderer);
    map.begin(field);
    // Heading a quarter turn: towards +x.
    map.beam({ x: 5, y: 13, z: 7 }, Math.PI / 2, [1, 1, 1]);
    const { geometry } = parts(map.scene);
    const place = geometry.getAttribute("place");
    const span = geometry.getAttribute("span");
    expect(span.getX(0)).toBeCloseTo(1, 6);
    expect(span.getY(0)).toBeCloseTo(0, 6);
    const half = span.getW(0);
    expect(place.getX(0)).toBeCloseTo(5 + half, 5);
    expect(place.getY(0)).toBeCloseTo(7, 5);
    expect(place.getW(0)).toBe(1);
    expect(half).toBeGreaterThan(span.getZ(0));
  });

  it("leaves out what does not reach the map", () => {
    const { renderer } = fakeRenderer();
    const map = createLampMap(renderer);
    map.begin(field);
    map.pool(10 + 128 + 10, 13, -20, 11, [1, 1, 1]);
    expect(map.count).toBe(1);
    map.pool(10 + 128 + 12, 13, -20, 11, [1, 1, 1]);
    map.pool(10, 13, -20 - 128 - 12, 11, [1, 1, 1]);
    expect(map.count).toBe(1);
  });

  it("leaves out the beam of a car that is too far away", () => {
    const map = createLampMap(fakeRenderer().renderer);
    map.begin(field);
    // The beam is 27 m long, so it still reaches in from 26 m outside of the edge.
    map.beam({ x: 10, y: 13, z: -20 - 128 - 26 }, 0, [1, 1, 1]);
    expect(map.count).toBe(1);
    map.beam({ x: 10, y: 13, z: -20 - 128 - 28 }, 0, [1, 1, 1]);
    expect(map.count).toBe(1);
  });

  it("takes no more patches than it has places, and begins anew in each picture", () => {
    const { renderer } = fakeRenderer();
    const map = createLampMap(renderer);
    map.begin(field);
    for (let i = 0; i < MOST_PATCHES + 5; i++) map.pool(10, 13, -20, 11, [1, 1, 1]);
    expect(map.count).toBe(MOST_PATCHES);
    map.begin(field);
    expect(map.count).toBe(0);
  });
});
