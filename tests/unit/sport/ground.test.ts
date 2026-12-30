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
import {
  createGrounds,
  createSportsGround,
  SPORTS_LOAD,
  SPORTS_VIEW,
  type GroundPlaces,
} from "../../../src/sport/ground";

const file = () => {
  const bytes = readFileSync(new URL("../../fixtures/sports_pitch.bin", import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const size = 61;
const field = parseTerrain(
  { width: size, height: size, step: 2, xMin: -60, zMin: -60, heightUnit: 0.01 },
  new Int16Array(size * size).fill(700).buffer,
);
/** As the road worker lays it on the ground. */
const laid = () => createRoads(parseRoads(file()), field);
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe("the sports ground", () => {
  it("shows only after its shaders are built, so no picture waits for them (REQ-073)", async () => {
    let built: ((value: unknown) => void) | undefined;
    const compile = vi.fn(() => new Promise((resolve) => (built = resolve)));
    const load = () => Promise.resolve(laid());
    const ground = createSportsGround(load, { x: 0, z: 0 }, vi.fn(), { compile });
    ground.update(0, 0);
    await flush();
    expect(compile).toHaveBeenCalledTimes(1);
    expect(ground.group.children).toEqual([]);
    built?.(undefined);
    await ground.settled();
    const drawn: string[] = [];
    ground.group.traverse((part) => part instanceof Mesh && drawn.push(part.name));
    expect(drawn).toEqual(["roads paint", "roads turf"]);
  });

  it("loads once, when the player comes near, and shows only from near", async () => {
    const load = vi.fn(() => Promise.resolve(laid()));
    const warn = vi.fn();
    const ground = createSportsGround(load, { x: 0, z: 0 }, warn);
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

  it("REQ-104 loads and shows when one of the views is near", async () => {
    const load = vi.fn(() => Promise.resolve(laid()));
    const ground = createSportsGround(load, { x: 0, z: 0 }, vi.fn());
    ground.update(5000, 0, [{ position: { x: SPORTS_LOAD + 1, z: 0 } }]);
    expect(load).not.toHaveBeenCalled();
    ground.update(5000, 0, [{ position: { x: 0, z: SPORTS_VIEW - 1 } }]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(ground.group.visible).toBe(true);
    ground.update(5000, 0);
    expect(ground.group.visible).toBe(false);
    await flush();
  });

  it("shows the pitches from far, with the stripes of the mower", async () => {
    const ground = createSportsGround(() => Promise.resolve(laid()), { x: 0, z: 0 }, vi.fn());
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
    const ground = createSportsGround(load, { x: 0, z: 0 }, warn);
    ground.update(0, 0);
    await flush();
    ground.update(0, 0);
    expect(load).toHaveBeenCalledTimes(1);
    // REQ-080: the guard counts it.
    expect(warn.mock.calls).toEqual([["The sports ground did not load: HTTP 404"]]);
    expect(ground.group.children).toEqual([]);
  });

  it("tries a ground that failed again at the next visit, not in each frame (REQ-080)", async () => {
    const load = vi
      .fn(() => Promise.resolve(laid()))
      .mockRejectedValueOnce(new Error("The network is gone"));
    const ground = createSportsGround(load, { x: 0, z: 0 }, vi.fn());
    for (const x of [0, 1, 2]) {
      ground.update(x, 0);
      await flush();
    }
    expect(load).toHaveBeenCalledTimes(1);
    ground.update(SPORTS_LOAD + 1, 0);
    ground.update(0, 0);
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(ground.group.children).toHaveLength(2);
    ground.update(SPORTS_LOAD + 1, 0);
    ground.update(0, 0);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("has its own name in the scene and in the warning", async () => {
    const warn = vi.fn();
    const load = () => Promise.reject(new Error("HTTP 404"));
    const yard = createSportsGround(load, { x: 0, z: 0 }, warn, {
      name: "Yard of the school",
    });
    expect(yard.group.name).toBe("Yard of the school");
    yard.update(0, 0);
    await flush();
    expect(warn.mock.calls).toEqual([["The yard of the school did not load: HTTP 404"]]);
    expect(createSportsGround(load, { x: 0, z: 0 }, warn).group.name).toBe("Sports ground");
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

describe("the sports ground and the school yards (REQ-018, REQ-069)", () => {
  // As the pipeline writes them (pipeline/yards.py), far enough apart to load one by one.
  const world: GroundPlaces = {
    files: {
      sports: "sports.bin",
      yardTurner: "yard-turner.bin",
      yardMarkgraf: "yard-markgraf.bin",
      yardFeldberg: "yard-feldberg.bin",
    },
    sports: { x: -5000, z: 0 },
    yards: {
      yardTurner: { x: 0, z: 0 },
      yardMarkgraf: { x: 5000, z: 0 },
      yardFeldberg: { x: 0, z: 5000 },
    },
  };
  const setup = (places: GroundPlaces, broken?: string) => {
    const load = vi.fn((name: string) =>
      name === broken ? Promise.reject(new Error("HTTP 404")) : Promise.resolve(laid()),
    );
    const warn = vi.fn();
    return { load, warn, grounds: createGrounds(places, load, warn) };
  };
  const loaded = ({ load }: ReturnType<typeof setup>) => load.mock.calls.map(([name]) => name);

  it("loads each ground alone, when the player comes near it", async () => {
    const all = setup(world);
    expect(all.grounds.groups.map(({ name }) => name)).toEqual([
      "Sports ground",
      "Yard of the Turnerschule",
      "Yard of the Markgrafenschule",
      "Yard of the Feldbergschule",
    ]);
    all.grounds.update(2500, 2500);
    expect(loaded(all)).toEqual([]);
    const drawn = () =>
      all.grounds.groups.map(({ children, visible }) => visible && children.length);
    for (const [x, z, name, picture] of [
      [0, 0, "yard-turner.bin", [false, 2, false, false]],
      [5000, 0, "yard-markgraf.bin", [false, false, 2, false]],
      [0, 5000, "yard-feldberg.bin", [false, false, false, 2]],
      [-5000, 0, "sports.bin", [2, false, false, false]],
    ] as const) {
      all.grounds.update(x, z);
      await flush();
      expect(loaded(all).at(-1)).toBe(name);
      expect(drawn()).toEqual(picture);
    }
    expect(all.load).toHaveBeenCalledTimes(4);
    expect(all.warn).not.toHaveBeenCalled();
  });

  it("says when all that loads is there, so a picture can wait for it", async () => {
    const all = setup(world, "yard-markgraf.bin");
    await all.grounds.settled();
    all.grounds.update(0, 0);
    all.grounds.update(5000, 0);
    expect(all.grounds.groups[1]?.children).toHaveLength(0);
    await all.grounds.settled();
    expect(all.grounds.groups.map(({ children }) => children.length)).toEqual([0, 2, 0, 0]);
    expect(all.warn).toHaveBeenCalledTimes(1);
  });

  it("leaves the others when one file is broken, and says which one", async () => {
    const here = { x: 0, z: 0 };
    const yards = { yardTurner: here, yardMarkgraf: here, yardFeldberg: here };
    const all = setup({ ...world, sports: here, yards }, "yard-markgraf.bin");
    all.grounds.update(0, 0);
    await flush();
    expect(all.grounds.groups.map(({ children }) => children.length)).toEqual([2, 2, 0, 2]);
    expect(all.warn.mock.calls).toEqual([
      ["The yard of the Markgrafenschule did not load: HTTP 404"],
    ]);
  });

  it("draws an older world as before: the sports ground alone", () => {
    const { sports } = world;
    const all = setup({ files: { sports: "sports.bin" }, ...(sports && { sports }) });
    expect(all.grounds.groups.map(({ name }) => name)).toEqual(["Sports ground"]);
    all.grounds.update(0, 0);
    expect(all.load).not.toHaveBeenCalled();
    all.grounds.update(-5000, 0);
    expect(loaded(all)).toEqual(["sports.bin"]);
  });

  it("leaves out a ground without a file or without a place", () => {
    expect(setup({ files: world.files }).grounds.groups).toEqual([]);
    expect(setup({ ...world, files: {} }).grounds.groups).toEqual([]);
    const one = setup({ ...world, yards: { yardMarkgraf: { x: 0, z: 0 } } });
    expect(one.grounds.groups.map(({ name }) => name)).toEqual([
      "Sports ground",
      "Yard of the Markgrafenschule",
    ]);
  });
});
