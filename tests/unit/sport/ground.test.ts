// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-069: the pitches and the track, drawn on the ground when the player comes near.
import { readFileSync } from "node:fs";
import {
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  ShaderLib,
  type BufferGeometry,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { parseTerrain } from "../../../src/game/terrainHeight";
import { parseRoads } from "../../../src/roads/format";
import { createRoadMaterials, patchShader, ROAD_MATERIALS } from "../../../src/roads/materials";
import { createRoads } from "../../../src/roads/mesh";
import { createSportsGround, SPORTS_LOAD, SPORTS_VIEW } from "../../../src/sport/ground";

const file = () => {
  const bytes = readFileSync(new URL("../../fixtures/sports_pitch.bin", import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const size = 61;
const field = parseTerrain(
  { width: size, height: size, step: 2, xMin: -60, zMin: -60, heightUnit: 0.01 },
  new Int16Array(size * size).fill(700).buffer,
);
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe("the sports ground", () => {
  it("loads once, when the player comes near, and shows only from near", async () => {
    const load = vi.fn(() => Promise.resolve(file()));
    const warn = vi.fn();
    const ground = createSportsGround(load, field, { x: 0, z: 0 }, warn);
    ground.update(SPORTS_LOAD + 1, 0);
    expect(load).not.toHaveBeenCalled();
    ground.update(SPORTS_LOAD - 1, 0);
    ground.update(SPORTS_LOAD - 2, 0);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    ground.update(SPORTS_VIEW + 1, 0);
    expect(ground.group.visible).toBe(false);
    ground.update(0, SPORTS_VIEW - 1);
    expect(ground.group.visible).toBe(true);
    const names = ground.group.children.map(({ name }) => name);
    expect(names).toEqual(["roads paint", "roads turf"]);
    for (const child of ground.group.children) {
      if (!(child instanceof Mesh)) throw new Error("Not a mesh");
      const position = (child.geometry as BufferGeometry).getAttribute("position");
      const y = position.getY(0);
      expect(y).toBeGreaterThan(7.02);
      expect(y).toBeLessThan(7.06);
    }
  });

  it("shows the pitches from far, with the stripes of the mower", async () => {
    const ground = createSportsGround(
      () => Promise.resolve(file()),
      field,
      { x: 0, z: 0 },
      vi.fn(),
    );
    ground.update(0, 0);
    await flush();
    const camera = new PerspectiveCamera(60, 1, 0.1, 1400);
    camera.position.set(0, 40, 500);
    camera.updateMatrixWorld(true);
    const turf = ground.group.getObjectByName("roads turf");
    if (!(turf instanceof Mesh)) throw new Error("Not a mesh");
    turf.onBeforeRender(
      ...([undefined, undefined, camera] as unknown as Parameters<Mesh["onBeforeRender"]>),
    );
    // The streets end at 115 m; the pitches must not.
    expect((turf as unknown as { _multiDrawCount: number })._multiDrawCount).toBeGreaterThan(0);
    // Nothing is added later, so nothing empty goes to the graphics card (REQ-073).
    const batch = createRoads(parseRoads(file()), field).find(
      ({ material }) => material === "turf",
    );
    expect((turf.geometry as BufferGeometry).getAttribute("position").count).toBe(
      (batch?.positions.length ?? 0) / 3,
    );
    const along = (turf.geometry as BufferGeometry).getAttribute("across").array;
    expect(Math.max(...along)).toBeCloseTo(20, 1);
  });

  it("stays without the pitches when the file cannot be loaded", async () => {
    const warn = vi.fn();
    const load = vi.fn(() => Promise.reject(new Error("HTTP 404")));
    const ground = createSportsGround(load, field, { x: 0, z: 0 }, warn);
    ground.update(0, 0);
    await flush();
    ground.update(0, 0);
    expect(load).toHaveBeenCalledTimes(1);
    // REQ-080: the guard counts it.
    expect(warn.mock.calls).toEqual([["The sports ground did not load: HTTP 404"]]);
    expect(ground.group.children).toEqual([]);
  });

  it("carries the metres along the pitch for the stripes of the mower", () => {
    const turf = parseRoads(file()).meshes.find(({ material }) => material === "turf");
    const along = [...(turf?.across ?? [])].filter((_, i) => i % 2 === 0);
    expect(Math.min(...along)).toBeCloseTo(-20, 1);
    expect(Math.max(...along)).toBeCloseTo(20, 1);
  });

  it.each(["turf", "lawn", "track", "court", "sand"] as const)("has a look for %s", (name) => {
    const material = createRoadMaterials({})[name];
    expect(material).toBeInstanceOf(MeshStandardMaterial);
    expect(material.map).toBeNull();
    const shader = { ...ShaderLib.standard, uniforms: {} };
    patchShader(shader, ROAD_MATERIALS[name], false);
    const mown = name === "turf" || name === "lawn";
    expect(shader.fragmentShader.includes("float stripe")).toBe(mown);
  });
});
