// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the grass around the camera, in one draw call.
import {
  Frustum,
  PerspectiveCamera,
  Scene,
  ShaderChunk,
  ShaderLib,
  Texture,
  type DataTexture,
  type Mesh,
} from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMeadow, MOST_TRIANGLES, PLANTED, SIDE } from "../../../src/meadow/meadow";
import {
  CELL,
  CHUNK,
  REACH,
  TUFT_NUMBERS,
  TUFTS,
  type MeadowGround,
} from "../../../src/meadow/plants";
import { update as setWind } from "../../../src/trees/wind";

const BOUNDS = { xMin: -100, zMin: -100, xMax: 100, zMax: 100 };
const ALL = SIDE * SIDE;

function meadowOn(of: Partial<MeadowGround> = {}) {
  const lawnAt = vi.fn(() => 1);
  const meadow = createMeadow(
    { lawnAt, coverAt: () => undefined, heightAt: () => 0, openAt: () => 0, ...of },
    new Texture(),
    BOUNDS,
  );
  const { geometry, material } = meadow.mesh;
  const chunk = geometry.getAttribute("chunk");
  return {
    meadow,
    lawnAt,
    /** The groups of tufts in the picture. */
    listed: () => Array.from({ length: geometry.instanceCount / CHUNK }, (_, i) => chunk.getX(i)),
    triangles: () => (geometry.instanceCount * geometry.getAttribute("position").count) / 3,
    /** The shader as three.js hands it over, with the changes of the meadow. */
    shader: () => {
      const { vertexShader, fragmentShader } = ShaderLib.lambert;
      const made = { uniforms: {}, vertexShader, fragmentShader } as Record<string, unknown>;
      material.onBeforeCompile(made as never, undefined as never);
      return made as unknown as {
        uniforms: Record<string, { value: unknown }>;
        vertexShader: string;
        fragmentShader: string;
      };
    },
  };
}
/** A camera at the height of the eyes that looks north, or along `turn`. */
function eye(x = 0, z = 0, { y = 1.7, turn = 0, pitch = -0.2 } = {}) {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 5000);
  camera.rotation.order = "YXZ";
  camera.rotation.set(pitch, turn, 0);
  camera.position.set(x, y, z);
  return camera;
}

beforeEach(() => {
  setWind(100);
});

describe("REQ-079 the meadow", () => {
  it("is one mesh that is hidden until there is grass in the picture", () => {
    const { meadow, listed } = meadowOn();
    expect((meadow.mesh as Mesh).visible).toBe(false);
    meadow.update(eye(), [], ALL);
    expect(meadow.mesh.visible).toBe(true);
    expect(meadow.mesh.children).toEqual([]);
    expect(meadow.mesh.castShadow).toBe(false);
    expect(meadow.mesh.receiveShadow).toBe(true);
    expect(listed().length).toBeGreaterThan(50);
    expect(new Set(listed()).size).toBe(listed().length);
  });

  it("makes no draw call on bare land, from the plane and when it looks at the sky", () => {
    const street = meadowOn({ coverAt: () => "bare" });
    street.meadow.update(eye(), [], ALL);
    expect(street.meadow.mesh.visible).toBe(false);
    const { meadow, lawnAt } = meadowOn();
    meadow.update(eye(0, 0, { y: REACH }), [], ALL);
    expect(meadow.mesh.visible).toBe(false);
    expect(lawnAt).not.toHaveBeenCalled();
    meadow.update(eye(0, 0, { pitch: 1.2 }), [], ALL);
    expect(meadow.mesh.visible).toBe(false);
  });

  it("never has more triangles than its limit, whichever way the camera looks", () => {
    const { meadow, triangles } = meadowOn();
    let most = 0;
    for (let turn = 0; turn < 6.3; turn += 0.2)
      for (const pitch of [-1.5, -0.8, -0.3, 0]) {
        meadow.update(eye(1, 2, { turn, pitch }), [], ALL);
        most = Math.max(most, triangles());
      }
    expect(most).toBeGreaterThan(5000);
    expect(most).toBeLessThanOrEqual(MOST_TRIANGLES);
    // A view so wide that all of the lawn is in it meets the limit.
    const wide = eye(1, 2, { y: 8, pitch: -1.57 });
    wide.fov = 170;
    wide.updateProjectionMatrix();
    meadow.update(wide, [], ALL);
    expect(triangles()).toBeLessThanOrEqual(MOST_TRIANGLES);
    expect(triangles()).toBeGreaterThan(MOST_TRIANGLES - 100);
  });

  it("lists the nearest squares first, and only those in view", () => {
    const { meadow, listed } = meadowOn();
    meadow.update(eye(1, 1), [], ALL);
    const rows = [...new Set(listed().map((chunk) => Math.floor((chunk * CHUNK) / TUFTS)))];
    // The camera looks north from the square (0, 0). It does not see its feet, and nothing south of it.
    const half = (SIDE - 1) / 2;
    const north = rows.map((row) => {
      const cz = Math.floor(row / SIDE);
      return cz > half ? cz - SIDE : cz;
    });
    expect(rows[0]).toBe((SIDE - 1) * SIDE);
    for (const cz of north) expect(cz).toBeLessThan(0);
    expect(Math.min(...north)).toBeLessThan(-4);
  });

  it("plants a few squares in a picture, and none while the camera stays in its square", () => {
    const { meadow, lawnAt } = meadowOn();
    setWind(100 + 1 / 60);
    meadow.update(eye());
    expect(lawnAt).toHaveBeenCalledTimes((PLANTED / 60) * TUFTS);
    // Slow pictures plant as many in the same time, and a clock that stands still plants one.
    setWind(100 + 1 / 60 + 0.1);
    meadow.update(eye());
    expect(lawnAt).toHaveBeenCalledTimes((PLANTED / 60 + PLANTED / 10) * TUFTS);
    meadow.update(eye());
    expect(lawnAt).toHaveBeenCalledTimes((PLANTED / 60 + PLANTED / 10 + 1) * TUFTS);
    meadow.update(eye(), [], ALL);
    expect(lawnAt).toHaveBeenCalledTimes(ALL * TUFTS);
    meadow.update(eye(1, 1));
    expect(lawnAt).toHaveBeenCalledTimes(ALL * TUFTS);
    // One square on, only a new column comes in, and the rest keeps its place.
    meadow.update(eye(CELL + 1, 1), [], ALL);
    expect(lawnAt).toHaveBeenCalledTimes((ALL + SIDE) * TUFTS);
  });

  it("sends only the new rows, and the list only when it changes", () => {
    const { meadow, shader } = meadowOn();
    const chunk = meadow.mesh.geometry.getAttribute("chunk") as unknown as { version: number };
    const texture = shader().uniforms.meadowTufts?.value as Texture & {
      updateRanges: { count: number }[];
    };
    meadow.update(eye(), [], ALL);
    const version = chunk.version;
    texture.updateRanges.length = 0;
    meadow.update(eye(), [], ALL);
    expect(chunk.version).toBe(version);
    expect(texture.updateRanges).toHaveLength(0);
    meadow.update(eye(CELL + 1, 1), [], 3);
    expect(texture.updateRanges.map(({ count }) => count)).toEqual(
      Array(3).fill(TUFTS * TUFT_NUMBERS),
    );
  });

  it("lists nothing again while the camera stands still and nothing is planted (REQ-073)", () => {
    const { meadow, listed } = meadowOn();
    const asked = vi.spyOn(Frustum.prototype, "intersectsBox");
    /** Whether a picture made a new list. */
    const lists = (camera = eye(), most = ALL) => {
      asked.mockClear();
      meadow.update(camera, [], most);
      return asked.mock.calls.length > 0;
    };
    expect(lists(eye(), 200)).toBe(true);
    const some = listed();
    // More squares are planted, then none is missing.
    expect(lists()).toBe(true);
    const all = listed();
    expect(all.length).toBeGreaterThan(some.length);
    expect(lists()).toBe(false);
    expect(listed()).toEqual(all);
    expect(meadow.mesh.visible).toBe(true);
    expect(lists(eye(0, 0, { turn: 0.01 }))).toBe(true);
    expect(lists(eye(0.01))).toBe(true);
    expect(lists()).toBe(true);
    expect(listed()).toEqual(all);
    asked.mockRestore();
  });

  it("asks for each row once, however long no grass is in view", () => {
    const { meadow, shader } = meadowOn();
    const texture = shader().uniforms.meadowTufts?.value as Texture;
    for (let x = 0; x < 6 * SIDE; x++) meadow.update(eye(x * CELL, 0, { pitch: 1.2 }), [], ALL);
    expect(texture.updateRanges).toHaveLength(ALL);
  });

  it("leaves nothing of the old square in the last group of a row", () => {
    let half = false;
    const { meadow, shader } = meadowOn({
      coverAt: (x) => (half && x % CELL > 1.2 ? "bare" : undefined),
    });
    meadow.update(eye(), [], ALL);
    half = true;
    const far = SIDE * CELL;
    meadow.update(eye(far, 0), [], ALL);
    const { data } = (shader().uniforms.meadowTufts?.value as { image: { data: Float32Array } })
      .image;
    // The square at the camera has the row of the first square.
    const xs = Array.from({ length: TUFTS }, (_, tuft) => data[tuft * TUFT_NUMBERS] as number);
    const count = xs.findIndex((x) => x < far);
    expect(count).toBeGreaterThan(10);
    expect(count % CHUNK).not.toBe(0);
    const end = Math.ceil(count / CHUNK) * CHUNK;
    expect(xs.slice(count, end)).toEqual(Array(end - count).fill(0));
  });

  it("grows from the ground: each tuft knows when it was planted", () => {
    const { meadow, shader } = meadowOn();
    setWind(42);
    meadow.update(eye(), [], ALL);
    const { uniforms } = shader();
    const { data } = (uniforms.meadowTufts?.value as { image: { data: Float32Array } }).image;
    expect(data[6]).toBe(42);
    // It goes with the wind of the trees.
    expect(uniforms.treeTime?.value).toBe(42);
  });

  it("gives way to the player and to a vehicle", () => {
    const { meadow, shader } = meadowOn();
    const { uniforms } = shader();
    const lines = () =>
      (uniforms.meadowPress?.value as { toArray(): number[] }[]).map((line) => line.toArray());
    const car = { x: 5, z: 6, heading: Math.PI / 2, half: 2, radius: 0.8 };
    meadow.update(eye(), [{ x: 1, z: 2, radius: 0.3 }, car], ALL);
    const [walker, driven] = lines();
    expect(walker).toEqual([1, 2, 1, 2]);
    (driven as number[]).forEach((value, i) => {
      expect(value).toBeCloseTo([3, 6, 7, 6][i] as number);
    });
    const radii = uniforms.meadowPressed?.value as { toArray(): number[] };
    expect(radii.toArray()).toEqual([0.3, 0.8]);
    // Who has gone presses nothing.
    meadow.update(eye(), [undefined, car], ALL);
    expect((lines()[0] as number[])[0]).toBeGreaterThan(1e5);
    expect(radii.toArray()).toEqual([0, 0.8]);
  });

  it("keeps the light, the shadows and the haze of three.js", () => {
    const { shader } = meadowOn();
    const { vertexShader, fragmentShader } = shader();
    for (const step of ["shadowmap_vertex", "fog_vertex", "project_vertex"])
      expect(vertexShader).toContain(`#include <${step}>`);
    for (const step of ["lights_lambert_pars_fragment", "lights_fragment_begin", "fog_fragment"])
      expect(fragmentShader).toContain(`#include <${step}>`);
    expect(fragmentShader).not.toContain("normal *= faceDirection");
    expect(ShaderChunk.normal_fragment_begin).toContain("normal *= faceDirection");
  });

  it("says which step of the shader is gone after an update of three.js", () => {
    const { material } = meadowOn().meadow.mesh;
    expect(() => {
      material.onBeforeCompile(
        { uniforms: {}, vertexShader: "", fragmentShader: "" } as never,
        undefined as never,
      );
    }).toThrow("Shader step #include <common> not found.");
  });

  it("leaves the scene and frees what it has", () => {
    const { meadow, shader } = meadowOn();
    const scene = new Scene().add(meadow.mesh);
    const freed = vi.fn();
    meadow.mesh.geometry.addEventListener("dispose", freed);
    meadow.mesh.material.addEventListener("dispose", freed);
    const { uniforms } = shader();
    (uniforms.meadowTufts?.value as Texture).addEventListener("dispose", freed);
    meadow.dispose();
    expect(scene.children).toEqual([]);
    expect(freed).toHaveBeenCalledTimes(3);
  });

  it("REQ-080 sends every square to a new graphics card, not only the ones planted since", () => {
    const { meadow, shader } = meadowOn();
    const tufts = shader().uniforms.meadowTufts?.value as DataTexture;
    meadow.update(eye(), [], ALL);
    const all = tufts.updateRanges.length;
    expect(all).toBeGreaterThan(100);
    // The old card has them; then one more is planted before the first picture of the new card.
    tufts.clearUpdateRanges();
    const { version } = tufts;
    meadow.renew();
    expect(tufts.updateRanges).toHaveLength(all);
    expect(tufts.version).toBeGreaterThan(version);
    meadow.renew();
    expect(tufts.updateRanges).toHaveLength(all);
  });

  it("REQ-080 sends only the squares with grass to a new graphics card", () => {
    // Lawn in the north of the player, a street in the south.
    const { meadow, shader } = meadowOn({ coverAt: (_x, z) => (z > 0 ? "bare" : undefined) });
    const tufts = shader().uniforms.meadowTufts?.value as DataTexture;
    meadow.update(eye(), [], ALL);
    const planted = tufts.updateRanges.map(({ start }) => start);
    expect(planted.length).toBeGreaterThan(100);
    expect(planted.length).toBeLessThan(ALL * 0.6);
    tufts.clearUpdateRanges();
    meadow.renew();
    const sent = tufts.updateRanges.map(({ start }) => start);
    expect(new Set(sent)).toEqual(new Set(planted));
    expect(sent).toHaveLength(planted.length);
  });

  it("does not catch up a long pause in one picture", () => {
    const { meadow, shader } = meadowOn();
    const tufts = shader().uniforms.meadowTufts?.value as DataTexture;
    setWind(110);
    meadow.update(eye());
    expect(tufts.updateRanges.length).toBeLessThanOrEqual(0.1 * PLANTED);
  });
});
