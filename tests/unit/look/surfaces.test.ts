// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-033 and REQ-034, A-55: each finish has an image, and the drawn look stays without it.
import { DataArrayTexture, Texture, Vector3, type WebGLRenderer } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createHouseSurfaces,
  ROOF_SIZE,
  WALL_SIZE,
  WALL_SURFACES,
} from "../../../src/look/surfaces";

const image = (size: number) => new Texture({ width: size, height: size } as HTMLImageElement);

/** A loader that knows every file except the missing ones, and records what it was asked for. */
function loader(missing: string[] = [], sizes: Record<string, number> = {}) {
  const asked: string[] = [];
  const files = new Map<string, Texture>();
  /** The dispose calls of each file. */
  const freed = new Map<string, unknown>();
  const load = (name: string) => {
    asked.push(name);
    if (missing.includes(name)) return Promise.reject(new Error(`no ${name}`));
    const texture = image(sizes[name] ?? (name.startsWith("roof") ? ROOF_SIZE : WALL_SIZE));
    files.set(name, texture);
    freed.set(name, vi.spyOn(texture, "dispose"));
    return Promise.resolve(texture);
  };
  return { asked, files, freed, load };
}

/** `busy`: the graphics card still has other work. */
function fakeRenderer(card = { busy: false }) {
  const gl = {
    ...{ SYNC_GPU_COMMANDS_COMPLETE: 37143, SYNC_STATUS: 37140, UNSIGNALED: 37144 },
    ...{ fenceSync: () => ({}), deleteSync: vi.fn(), flush: vi.fn(), isContextLost: () => false },
    getSyncParameter: () => (card.busy ? 37144 : 37145),
  };
  const copies: [Texture, Texture, number][] = [];
  const renderer = {
    getContext: () => gl,
    copyTextureToTexture(from: Texture, to: Texture, _region: null, at: Vector3) {
      expect([at.x, at.y]).toEqual([0, 0]);
      copies.push([from, to, at.z]);
    },
  } as unknown as WebGLRenderer;
  return { renderer, copies };
}

afterEach(() => vi.restoreAllMocks());

describe("house surfaces", () => {
  it("loads nothing before the first frame asks for it, and then only once", async () => {
    const { asked, load } = loader();
    const surfaces = createHouseSurfaces(load, true);
    expect(asked).toEqual([]);
    surfaces.start();
    surfaces.start();
    await surfaces.settled();
    expect(asked.toSorted()).toEqual(
      [...WALL_SURFACES, "roof-tiles"].flatMap((name) => [name, `${name}-normal`]).toSorted(),
    );
  });

  it("starts the download when a capture waits for it", async () => {
    const { asked, load } = loader();
    const surfaces = createHouseSurfaces(load, false);
    await surfaces.settled();
    expect(asked).toEqual([...WALL_SURFACES, "roof-tiles"]);
  });

  it("shows the drawn look until the images are on the graphics card", async () => {
    const { files, freed, load } = loader();
    const { renderer, copies } = fakeRenderer();
    const surfaces = createHouseSurfaces(load, true);
    const { uniforms } = surfaces;
    expect(uniforms.lookWallReady.value).toEqual([0, 0, 0, 0, 0, 0]);
    expect(uniforms.lookWallRelief.value).toEqual([0, 0, 0, 0, 0, 0]);
    expect([uniforms.lookRoofReady.value, uniforms.lookRoofRelief.value]).toEqual([0, 0]);
    // Before the first frame there is no graphics card to copy to.
    await surfaces.settled();
    expect(uniforms.lookWallReady.value).toEqual([0, 0, 0, 0, 0, 0]);
    surfaces.attach(renderer);
    await surfaces.settled();
    expect(uniforms.lookWallReady.value).toEqual([1, 1, 1, 1, 1, 1]);
    expect(uniforms.lookWallRelief.value).toEqual([1, 1, 1, 1, 1, 1]);
    expect(copies).toHaveLength(12);
    WALL_SURFACES.forEach((name, layer) => {
      expect(copies).toContainEqual([files.get(name), uniforms.lookWallColours.value, layer]);
      expect(copies).toContainEqual([
        files.get(`${name}-normal`),
        uniforms.lookWallNormals.value,
        layer,
      ]);
      expect(freed.get(name)).toHaveBeenCalledOnce();
    });
    expect([uniforms.lookRoofReady.value, uniforms.lookRoofRelief.value]).toEqual([1, 1]);
    expect(uniforms.lookRoofTiles.value).toBe(files.get("roof-tiles"));
    expect(uniforms.lookRoofNormal.value).toBe(files.get("roof-tiles-normal"));
  });

  it("REQ-073 copies one finish at a time, and only when the graphics card has room", async () => {
    const { load } = loader();
    const card = { busy: true };
    const { renderer, copies } = fakeRenderer(card);
    const surfaces = createHouseSurfaces(load, true);
    surfaces.attach(renderer);
    const moment = () => new Promise((done) => setTimeout(done, 20));
    await moment();
    expect(copies).toHaveLength(0);
    const { push } = copies;
    copies.push = (copy) => {
      card.busy = true;
      return push.call(copies, copy);
    };
    for (const count of [2, 4, 6]) {
      card.busy = false;
      await vi.waitFor(() => expect(copies).toHaveLength(count));
      await moment();
      expect(copies).toHaveLength(count);
      expect(surfaces.uniforms.lookWallReady.value.filter(Boolean)).toHaveLength(count / 2);
    }
  });

  it("copies the images once, also when several materials share them", async () => {
    const { load } = loader();
    const { renderer, copies } = fakeRenderer();
    const surfaces = createHouseSurfaces(load, true);
    surfaces.attach(renderer);
    surfaces.attach(renderer);
    surfaces.start();
    await surfaces.settled();
    await surfaces.settled();
    expect(copies).toHaveLength(12);
  });

  it("keeps the drawn look of the finishes whose file is missing or has a wrong size", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { load } = loader(["brick", "wood-normal", "roof-tiles"], { clinker: 256 });
    const { renderer } = fakeRenderer();
    const surfaces = createHouseSurfaces(load, true);
    surfaces.attach(renderer);
    await surfaces.settled();
    const { uniforms } = surfaces;
    // plaster-smooth, plaster-rough, brick, clinker, wood, plinth
    expect(uniforms.lookWallReady.value).toEqual([1, 1, 0, 0, 1, 1]);
    expect(uniforms.lookWallRelief.value).toEqual([1, 1, 0, 0, 0, 1]);
    expect([uniforms.lookRoofReady.value, uniforms.lookRoofRelief.value]).toEqual([0, 0]);
    expect(uniforms.lookRoofTiles.value).toBeNull();
    expect(warn.mock.calls.map(([text]) => text as string).toSorted()).toEqual([
      "House texture brick is missing; its finish stays drawn.",
      "House texture clinker is missing; its finish stays drawn.",
      "House texture roof-tiles is missing; its finish stays drawn.",
      "House texture wood-normal is missing; its finish stays drawn.",
    ]);
  });

  it("REQ-080 copies the images again after a lost graphics context, without a new download", async () => {
    const { asked, load } = loader();
    const { renderer, copies } = fakeRenderer();
    const surfaces = createHouseSurfaces(load, true);
    const { uniforms } = surfaces;
    const ready = () => [
      ...[...uniforms.lookWallReady.value, ...uniforms.lookWallRelief.value],
      ...[uniforms.lookRoofReady.value, uniforms.lookRoofRelief.value],
    ];
    surfaces.attach(renderer);
    await surfaces.settled();
    surfaces.restore();
    expect(ready()).toEqual(Array.from({ length: 14 }, () => 0));
    // The materials compile again in the next picture.
    surfaces.attach(renderer);
    await surfaces.settled();
    expect(ready()).toEqual(Array.from({ length: 14 }, () => 1));
    expect([copies.length, asked.length]).toEqual([24, 14]);
  });

  it("asks for no normal maps on low quality", async () => {
    const { asked, load } = loader();
    const { renderer, copies } = fakeRenderer();
    const surfaces = createHouseSurfaces(load, false);
    surfaces.attach(renderer);
    await surfaces.settled();
    expect(surfaces.relief).toBe(false);
    expect(asked.some((name) => name.endsWith("-normal"))).toBe(false);
    expect(copies).toHaveLength(WALL_SURFACES.length);
    expect(surfaces.uniforms.lookWallReady.value).toEqual([1, 1, 1, 1, 1, 1]);
    expect(surfaces.uniforms.lookWallRelief.value).toEqual([0, 0, 0, 0, 0, 0]);
    expect(surfaces.uniforms.lookRoofRelief.value).toBe(0);
    expect(surfaces.uniforms.lookWallNormals.value.image.width).toBe(1);
  });

  it("reserves mipmapped, repeating layers without a copy in main memory", () => {
    const { uniforms } = createHouseSurfaces(loader().load, true);
    const colours = uniforms.lookWallColours.value;
    expect(colours).toBeInstanceOf(DataArrayTexture);
    expect(colours.image).toEqual({ data: null, width: 512, height: 512, depth: 6 });
    expect(colours.source.dataReady).toBe(false);
    expect(colours.generateMipmaps).toBe(true);
    expect(colours.colorSpace).toBe("srgb");
    expect(uniforms.lookWallNormals.value.colorSpace).toBe("");
    expect(colours.version).toBe(1);
  });
});
