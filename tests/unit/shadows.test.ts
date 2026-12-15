// SPDX-License-Identifier: GPL-3.0-or-later
// Sun shadows in two maps: a cached one for buildings and trees, one per frame for the car and walker.
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Layers,
  Mesh,
  Object3D,
  ShaderChunk,
} from "three";
import { describe, expect, it } from "vitest";
import {
  MOVER_LAYER,
  STATIC_SHADOW_LAYER,
  createSun,
  installShadowPatch,
  markMovers,
  patchShadowChunk,
  shadowCells,
} from "../../src/shadows";

const original = ShaderChunk.lights_fragment_begin;
const moverShadow = "getShadow( directionalShadowMap[ 1 ]";

/** Three.js unrolls the light loop the same way before it compiles a shader. */
function unroll(chunk: string, lights: number) {
  return chunk.replace(
    /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*NUM_DIR_LIGHTS\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/,
    (_match, _start: string, body: string) =>
      Array.from({ length: lights }, (_, i) =>
        body.replace(/\[\s*i\s*\]/g, `[ ${i} ]`).replace(/UNROLLED_LOOP_INDEX/g, String(i)),
      ).join(""),
  );
}

describe("patchShadowChunk", () => {
  it("darkens the sun (first directional light) with the second light's shadow too", () => {
    const patched = patchShadowChunk(original);
    expect(original).not.toContain(moverShadow);
    expect(patched.split(moverShadow)).toHaveLength(2);
    const loop = patched.indexOf("for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ )");
    const block = patched.indexOf(moverShadow);
    expect(block).toBeGreaterThan(loop);
    expect(block).toBeLessThan(patched.indexOf("#pragma unroll_loop_end", loop));
    // Both copies of the loop body get the block, but only light 0's copy passes its #if.
    // The third lookup of map 1 is light 1's own shadow.
    const unrolled = unroll(patched, 2);
    expect(unrolled).toContain("( 0 == 0 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )");
    expect(unrolled).toContain("( 1 == 0 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )");
    expect(unrolled.split(moverShadow)).toHaveLength(4);
  });

  it("refuses a chunk without the directional shadow line, so a three.js update fails loudly", () => {
    expect(() => patchShadowChunk("void main() {}")).toThrow(
      "lights_fragment_begin has changed: update the mover shadow patch",
    );
  });

  it("installs the patch once", () => {
    installShadowPatch();
    const once = ShaderChunk.lights_fragment_begin;
    expect(once).toBe(patchShadowChunk(original));
    installShadowPatch();
    expect(ShaderChunk.lights_fragment_begin).toBe(once);
  });
});

function onLayer(layer: number) {
  const layers = new Layers();
  layers.set(layer);
  return layers;
}

describe("createSun", () => {
  it("lights with the sun and casts static shadows into a cached map", () => {
    const { sun } = createSun();
    expect(sun.intensity).toBe(2.1);
    expect(sun.castShadow).toBe(true);
    expect(sun.shadow.autoUpdate).toBe(false);
    expect(sun.shadow.mapSize.toArray()).toEqual([1024, 1024]);
    const { camera } = sun.shadow;
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-100, 100, 100, -100]);
    expect(camera.layers.test(onLayer(0))).toBe(true);
    expect(camera.layers.test(onLayer(STATIC_SHADOW_LAYER))).toBe(true);
    expect(camera.layers.test(onLayer(MOVER_LAYER))).toBe(false);
  });

  it("adds no light for the movers and redraws their map every frame", () => {
    const { movers } = createSun();
    expect(movers.intensity).toBe(0);
    expect(movers.castShadow).toBe(true);
    expect(movers.shadow.autoUpdate).toBe(true);
    expect(movers.shadow.mapSize.toArray()).toEqual([1024, 1024]);
    const { camera } = movers.shadow;
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-100, 100, 100, -100]);
    expect(camera.layers.test(onLayer(MOVER_LAYER))).toBe(true);
    expect(camera.layers.test(onLayer(0))).toBe(false);
    expect(camera.layers.test(onLayer(STATIC_SHADOW_LAYER))).toBe(false);
  });

  it("lists the sun before the mover light, as the patch expects", () => {
    const { sun, movers, objects } = createSun();
    expect(objects).toEqual([sun, sun.target, movers, movers.target]);
  });

  it("re-centres both maps when the focus moves more than 12 m, and redraws the static one", () => {
    const { sun, movers, follow } = createSun();
    expect(follow(10, 2, 20)).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
    for (const light of [sun, movers]) {
      expect(light.target.position.toArray()).toEqual([10, 2, 20]);
      expect(light.position.toArray()).toEqual([-75, 147, -35]);
    }
    sun.shadow.needsUpdate = false;
    expect(follow(22, 5, 20)).toBe(false);
    expect(follow(10, 5, 8)).toBe(false);
    expect(sun.shadow.needsUpdate).toBe(false);
    expect(sun.target.position.toArray()).toEqual([10, 2, 20]);
    expect(follow(22.01, 3, 20)).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
    for (const light of [sun, movers]) {
      expect(light.target.position.toArray()).toEqual([22.01, 3, 20]);
      expect(light.position.toArray()).toEqual([22.01 - 85, 148, -35]);
    }
  });
});

describe("markMovers", () => {
  it("moves every part of a model to the mover layer", () => {
    const root = new Group();
    const child = new Group();
    const part = new Mesh();
    child.add(part);
    root.add(child, new Object3D());
    markMovers(root);
    root.traverse((object) => expect(object.layers.mask).toBe(1 << MOVER_LAYER));
  });
});

function triangles(...corners: number[][]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(corners.flat(), 3));
  return geometry;
}

describe("shadowCells", () => {
  it("copies the triangles into one shadow-only mesh per 200 m cell, in world space", () => {
    const near = new Mesh(
      triangles([0, 0, 0], [3, 0, 0], [0, 3, 0], [190, 0, 10], [199, 0, 10], [199, 6, 10]),
    );
    const moved = new Mesh(triangles([0, 0, 0], [3, 0, 0], [0, 3, 3]));
    const parent = new Group();
    parent.position.set(-1, 0, 400);
    parent.add(moved);
    const cells = shadowCells([near, moved]);
    expect(cells).toHaveLength(2);
    const positions = cells.map((cell) => [...cell.geometry.getAttribute("position").array]);
    expect(positions).toEqual([
      [0, 0, 0, 3, 0, 0, 0, 3, 0, 190, 0, 10, 199, 0, 10, 199, 6, 10],
      [-1, 0, 400, 2, 0, 400, -1, 3, 403],
    ]);
    // A triangle goes by its centre: x = (−1 + 2 − 1) / 3 ≥ 0, z = 401 → cell (0, 2).
    for (const cell of cells) {
      expect(cell.castShadow).toBe(true);
      expect(cell.receiveShadow).toBe(false);
      expect(cell.layers.mask).toBe(1 << STATIC_SHADOW_LAYER);
      expect(cell.geometry.boundingSphere?.radius).toBeGreaterThan(0);
    }
    expect(cells[1]?.geometry.boundingSphere?.center.toArray()).toEqual([0.5, 1.5, 401.5]);
  });

  it("splits triangles of one mesh by the cell of their centre", () => {
    const mesh = new Mesh(
      triangles([-1, 0, 0], [0.5, 0, 0], [-1, 0, 1], [1, 0, 0], [2, 0, 0], [1, 0, -1]),
    );
    expect(shadowCells([mesh]).map((cell) => cell.geometry.getAttribute("position").count)).toEqual(
      [3, 3],
    );
    expect(shadowCells([])).toEqual([]);
  });
});
