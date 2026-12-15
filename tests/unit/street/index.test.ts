// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstancedMesh, Mesh } from "three";
import { createStreetLife, loadStreetLife, parseStreetLife } from "../../../src/street";
import type { CanvasLike } from "../../../src/street";
import { fakeCanvas } from "./fakeCanvas";

// A real browser canvas fits the parameter type.
type CanvasFits = HTMLCanvasElement extends CanvasLike ? true : never;
const canvasFits: CanvasFits = true;

const data = parseStreetLife({
  markings: [
    {
      w: 0.12,
      p: [
        [0, 0],
        [10, 0],
      ],
    },
  ],
  manholes: [[5, 1]],
  signals: [{ x: 0, z: 5, heading: 0, kind: "car", group: 0 }],
  lamps: [[2, 5, -1.5708]],
  signs: [[4, 5, 0, "205"]],
  busStops: [],
  hedges: [],
  speedTraps: [{ x: 0, z: 0, heading: 0, limit: 50, reach: 3.75, camera: [0, 4.05] }],
});
const flat = { terrain: () => 0 };

afterEach(() => vi.unstubAllGlobals());

describe("street life", () => {
  it("fills missing lists and rejects what is not an object", () => {
    expect(parseStreetLife({}).lamps).toEqual([]);
    expect(() => parseStreetLife(null)).toThrow("streetlife.json must hold an object");
    expect(canvasFits).toBe(true);
  });

  it("draws everything in four meshes", () => {
    const canvas = fakeCanvas();
    const life = createStreetLife(data, flat, canvas);
    expect(life.group.name).toBe("Street life");
    expect(life.group.children.map((child) => child.name)).toEqual([
      "Road markings",
      "Street furniture",
      "Traffic signs",
      "Lights",
    ]);
    expect(life.drawCalls).toBe(4);
    // Each lens is a hexagon: 6 triangles.
    const lights = life.group.children[3] as InstancedMesh;
    expect(lights.geometry.getIndex()?.count).toBe(18);
    const meshes = life.group.children.slice(0, 3) as Mesh[];
    const solids = meshes.reduce(
      (sum, part) => sum + (part.geometry.getIndex()?.count ?? 0) / 3,
      0,
    );
    expect(life.triangles).toBe(solids + lights.count * 6);
    expect([canvas.width, canvas.height]).toEqual([1280, 128]);
  });

  it("lays the markings on the road surface and the rest on the terrain", () => {
    const ground = { terrain: () => 0, road: (x: number) => (x < 5 ? 0.3 : undefined) };
    const life = createStreetLife(data, ground, fakeCanvas());
    const position = (life.group.children[0] as Mesh).geometry.getAttribute("position");
    expect([position.getY(0), position.getY(position.count - 1)]).toEqual([
      Math.fround(0.32),
      Math.fround(0.01),
    ]);
  });

  it("leaves out empty meshes", () => {
    expect(createStreetLife(parseStreetLife({}), flat, fakeCanvas()).drawCalls).toBe(0);
  });

  it("recolours the lenses only when the light state changes", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    const lights = life.group.children[3] as InstancedMesh;
    const colors = lights.instanceColor;
    life.update(0, 0);
    const version = colors?.version ?? 0;
    expect(colors?.getX(2)).toBeCloseTo(0.1, 6); // green lens lit at 0 s
    life.update(1, 1000);
    expect(colors?.version).toBe(version);
    life.update(13, 13000);
    expect(colors?.version).toBe(version + 1);
    expect(colors?.getX(1)).toBe(1); // amber
  });

  it("flashes the camera that caught the car and reports the speed", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    life.update(0, 0);
    expect(life.observeCar({ x: -0.1, z: 0 }, { x: 0.1, z: 0 }, 10, 500)).toBeNull();
    const hit = life.observeCar({ x: -0.1, z: 0 }, { x: 0.1, z: 0 }, 15, 1000);
    expect(hit?.message).toBe("Speed camera! 54.0 km/h (limit 50 km/h)");
    expect(life.flashOpacity(1000)).toBe(0.6);
    life.update(1, 1000);
    const lights = life.group.children[3] as InstancedMesh;
    expect(lights.instanceColor?.getX(4)).toBe(1);
    expect(life.flashOpacity(1200)).toBe(0);
  });

  it("throws without a 2D canvas", () => {
    expect(() => createStreetLife(data, flat, fakeCanvas(null))).toThrow(
      "Street life needs a 2D canvas.",
    );
  });

  it("loads streetlife.json", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ lamps: [[0, 0, 0]] })));
    vi.stubGlobal("fetch", fetchMock);
    const life = await loadStreetLife("/world/streetlife.json", flat, fakeCanvas());
    expect(fetchMock).toHaveBeenCalledWith("/world/streetlife.json");
    expect(life.drawCalls).toBe(2);
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await expect(loadStreetLife("/missing.json", flat, fakeCanvas())).rejects.toThrow(
      "Could not load /missing.json (HTTP 404)",
    );
  });
});
