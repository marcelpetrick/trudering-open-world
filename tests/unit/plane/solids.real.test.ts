// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-057 acceptance: 60 low flights at top speed through the shipped streets, gardens and roofs
// never cross a drawn house triangle, the ground or a trunk, and always go on.
import { readFileSync } from "node:fs";
import { Box3, Mesh, Ray, Vector3 } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { heightAt, parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { parseTrees } from "../../../src/game/trees";
import { repackTrees } from "../../../src/look/format2";
import { FAST_SPEED, launchPlane, PLANE_RADIUS, stepPlane } from "../../../src/plane/flight";
import { createSolids } from "../../../src/plane/solids";
import { shadowCells } from "../../../src/shadows";

const folder = new URL("../../../web/public/world/turnerschule/", import.meta.url);
function binary(name: string) {
  const bytes = readFileSync(new URL(name, folder));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
const manifest = JSON.parse(readFileSync(new URL("manifest.json", folder), "utf8")) as {
  terrain: TerrainGrid;
  files: { terrain: string };
};
const field = parseTerrain(manifest.terrain, binary(manifest.files.terrain));
const groundAt = (x: number, z: number) => heightAt(field, x, z);
const trees = parseTrees(repackTrees(binary("trees.bin"), binary("tree-landclass.bin")));
const collider = createCollider(parseCollision(binary("collision.bin")), trees);

/** The same sequence in every run. */
let seed = 57;
function random() {
  seed = (seed * 48_271) % 2_147_483_647;
  return seed / 2_147_483_647;
}

describe("REQ-057 the plane in the shipped world", () => {
  let cells: Mesh[] = [];
  beforeAll(async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene } = await loader.parseAsync(binary("buildings.glb"), "");
    const meshes: Mesh[] = [];
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const mesh = object as Mesh;
      if (mesh.geometry.index) mesh.geometry = mesh.geometry.toNonIndexed();
      meshes.push(mesh);
    });
    cells = shadowCells(meshes);
  }, 60_000);

  /** The triangles (nine numbers each) whose box touches the box around the path. */
  function near(path: readonly Vector3[], triangles: ArrayLike<number>) {
    const at = (i: number) => triangles[i] as number;
    const box = new Box3().setFromPoints([...path]);
    const found: number[] = [];
    for (let t = 0; t < triangles.length; t += 9) {
      if (Math.max(at(t), at(t + 3), at(t + 6)) < box.min.x) continue;
      if (Math.min(at(t), at(t + 3), at(t + 6)) > box.max.x) continue;
      if (Math.max(at(t + 2), at(t + 5), at(t + 8)) < box.min.z) continue;
      if (Math.min(at(t + 2), at(t + 5), at(t + 8)) > box.max.z) continue;
      for (let i = t; i < t + 9; i++) found.push(at(i));
    }
    return found;
  }

  /** How often the path goes through a triangle. */
  function crossings(path: readonly Vector3[]) {
    const ray = new Ray();
    const [a, b, c, hit] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const around = cells.flatMap(({ geometry }) =>
      near(path, geometry.getAttribute("position").array),
    );
    let count = 0;
    for (let i = 1; i < path.length; i++) {
      const [from, to] = [path[i - 1], path[i]] as [Vector3, Vector3];
      const length = from.distanceTo(to);
      if (length === 0) continue;
      ray.set(from, to.clone().sub(from).divideScalar(length));
      const triangles = near([from, to], around);
      for (let t = 0; t < triangles.length; t += 9) {
        a.fromArray(triangles, t);
        b.fromArray(triangles, t + 3);
        c.fromArray(triangles, t + 6);
        if (ray.intersectTriangle(a, b, c, false, hit) && hit.distanceTo(from) <= length) count++;
      }
    }
    return count;
  }

  it("never crosses a wall, a roof, the ground or a trunk, and never hangs", () => {
    const solids = createSolids({
      houses: cells.map((cell) => cell.geometry),
      plants: trees,
      groundAt,
    });
    let hits = 0;
    let flights = 0;
    while (flights < 60) {
      const x = (random() - 0.5) * 1600;
      const z = (random() - 0.5) * 1600;
      const heading = random() * 2 * Math.PI;
      if (collider.insideFootprint(x, z)) continue;
      const label = `flight ${flights++} from ${x.toFixed(1)}, ${z.toFixed(1)} at ${heading.toFixed(2)}`;
      const plane = launchPlane({ x, z }, heading, { solids });
      const path = [new Vector3(plane.x, plane.y, plane.z)];
      const around = trees.filter((tree) => Math.hypot(tree.x - x, tree.z - z) < 7 * FAST_SPEED);
      let lowest = Infinity;
      let nearest = Infinity;
      for (let step = 0; step < 360; step++) {
        // Down to the street and along it, with short climbs over low roofs.
        const rise = step % 120 < 90 ? -1 : 1;
        stepPlane(plane, { forward: 1, turn: 0, rise, fast: true }, { solids });
        if (plane.bump > 4) hits++;
        path.push(new Vector3(plane.x, plane.y, plane.z));
        lowest = Math.min(lowest, plane.y - groundAt(plane.x, plane.z));
        for (const tree of around) {
          const away = Math.hypot(plane.x - tree.x, plane.z - tree.z);
          if (away > nearest) continue;
          const up = plane.y - groundAt(tree.x, tree.z);
          // Trunks lean a little; low down they stand where the data puts them.
          if (up < 3 && up < tree.height) nearest = away;
        }
      }
      expect(lowest, label).toBeGreaterThan(0.95 * PLANE_RADIUS);
      expect(nearest, label).toBeGreaterThan(0.9 * PLANE_RADIUS);
      expect(crossings(path), label).toBe(0);
      const second = path.slice(-120).map((place) => place.distanceTo(path.at(-1) as Vector3));
      expect(Math.max(...second), `${label} goes on`).toBeGreaterThan(5);
    }
    // The flights did meet something.
    expect(hits).toBeGreaterThan(60);
  }, 120_000);
});
