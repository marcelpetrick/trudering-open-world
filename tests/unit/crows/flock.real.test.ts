// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-070 acceptance: the flock on the shipped sports ground. The crows find the pitches, sit on
// real goals, masts and trees, and fly for minutes without going through a house or a trunk.
import { Group, Mesh, Vector3, type BufferGeometry } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { heightAt, parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { parseTrees } from "../../../src/game/trees";
import { repackTrees } from "../../../src/look/format2";
import { createSolids, type Solids } from "../../../src/plane/solids";
import { shadowCells } from "../../../src/shadows";
import { parseStreetLife } from "../../../src/street";
import type { OrientedSite } from "../../../src/street/furniture";
import { createTouch } from "../../../src/crows/obstacles";
import { CROWS, openCrows, type OpenedCrows } from "../../../src/crows/open";
import { thingPerches, treePerches } from "../../../src/crows/perches";
import { onSportsGround, readPitches, type Pitch, type Spot } from "../../../src/crows/pitches";
import type { Neighbours } from "../../../src/crows/scares";
import { worldFile, worldJson, worldTerrain } from "../worldFile";

const manifest = worldJson("manifest.json") as { terrain: TerrainGrid; sports: Spot };
const field = parseTerrain(manifest.terrain, worldTerrain(manifest.terrain));
const groundAt = (x: number, z: number) => heightAt(field, x, z);
const trees = parseTrees(repackTrees(worldFile("trees.bin"), worldFile("tree-landclass.bin")));
const collider = createCollider(parseCollision(worldFile("collision.bin.gz")), trees);
const street = parseStreetLife(worldJson("streetlife.json"));
const pitches = readPitches(street.goals, manifest.sports);
const STEP = 1 / 60;

describe("REQ-070 the crows in the shipped world", () => {
  let crows: OpenedCrows;
  /** The houses alone, to ask them without the code of the flight. */
  let walls: Solids;
  const { goals, floodlights: masts } = street;
  const air = { touch: () => 0, contact: { depth: 0, nx: 0, ny: 0, nz: 0 } };
  /** The goals and the masts alone. */
  const posts = createTouch({ goals, masts, pitches, solids: air, groundAt });
  /** A place on a wall or a roof. */
  let brick: Vector3;

  beforeAll(async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene } = await loader.parseAsync(worldFile("buildings.glb.gz"), "");
    const meshes: Mesh[] = [];
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const mesh = object as Mesh;
      if (mesh.geometry.index) mesh.geometry = mesh.geometry.toNonIndexed();
      meshes.push(mesh);
    });
    const houses = shadowCells(meshes).map(({ geometry }) => geometry);
    const corners = (houses[0] as BufferGeometry).getAttribute("position");
    const corner = (i: number) => new Vector3().fromBufferAttribute(corners, i);
    brick = corner(0).add(corner(1)).add(corner(2)).divideScalar(3);
    walls = createSolids({ houses, plants: [], groundAt: () => -1000 });
    crows = await openCrows({
      ...{ street, trees, pitches, groundAt },
      solids: createSolids({ houses, plants: trees, groundAt }),
      breaks: () => [],
      leans: () => false,
      compile: () => Promise.resolve(),
      scene: new Group(),
    });
  }, 120_000);

  it("find the pitches of the Bezirkssportanlage", () => {
    const middles = pitches.map(({ x, z }) => [Math.round(x), Math.round(z)]);
    expect(middles).toEqual([
      [-2197, -286],
      [-2160, -378],
      [-2125, -461],
      [-2198, -474],
      [-2236, -377],
      [-2065, -390],
    ]);
    // On the running track, and at the start of the game.
    expect(onSportsGround(pitches, -2068, -387)).toBe(true);
    expect(onSportsGround(pitches, 0, 0)).toBe(false);
  });

  it("keep off the goals on the meadow of the school beside it", () => {
    const meadow = [
      [-2080.1, -677, 0.36, 7.32],
      [-2004.2, -648.4, -2.78, 7.32],
    ] as const;
    expect(readPitches([...street.goals, ...meadow], manifest.sports)).toEqual(pitches);
  });

  it("have goals, masts and trees to sit on", () => {
    const things = thingPerches(street.goals, street.floodlights, pitches, groundAt);
    expect(things.length).toBeGreaterThan(10);
    expect(treePerches(trees, pitches, groundAt).length).toBeGreaterThan(20);
  });

  it("fly, eat and flee for four minutes, never through a house or a trunk", () => {
    // The check itself finds a wall.
    walls.prepare(brick.x, brick.z);
    expect(walls.touch(brick.x + 0.01, brick.y + 0.01, brick.z, 0.1)).toBeGreaterThan(0);
    const [mastX, mastZ] = masts[0] as OrientedSite;
    expect(posts(mastX, groundAt(mastX, mastZ) + 5, mastZ, 0.05)).toBeDefined();
    // The first frames sort the houses and trees around for the flight.
    for (let frame = 0; frame < 400; frame++) crows.show(0);
    const { x, z } = pitches[0] as Pitch;
    const hand = { x, z, y: groundAt(x, z) + 1.2, heading: 0 };
    const player = { state: "foot", x, z, heading: 0, speed: 0, height: 0 } as const;
    const around: Neighbours = {
      ...{ players: [player], cars: [], planes: [], people: [], cats: [] },
    };
    const flown = new Set<number>();
    const seen = { walls: 0, trunks: 0, posts: 0, low: 0, away: 0 };
    let followers = 0;
    for (let step = 0; step < 240 * 60; step++) {
      if (step % (60 * 60) === 10 * 60) crows.feed(hand);
      // Once a minute a car crosses the pitch.
      const drives = step % (60 * 60) > 50 * 60;
      const car = { x: x - 60 + (step % 600) / 5, z, speed: 12 };
      crows.step(STEP, drives ? { ...around, cars: [car] } : around);
      followers = Math.max(followers, crows.flock.followers);
      for (const crow of crows.flock.crows) {
        if (crow.mode === "air") flown.add(crow.id);
        walls.prepare(crow.x, crow.z);
        if (walls.touch(crow.x, crow.y, crow.z, 0.1) > 0) seen.walls++;
        const { goal } = crow;
        const lands = Math.hypot(crow.x - goal.x, crow.y - goal.y, crow.z - goal.z) < 1;
        if (crow.mode === "air" && !lands && posts(crow.x, crow.y, crow.z, 0.05)) seen.posts++;
        const ground = groundAt(crow.x, crow.z);
        if (crow.y < ground + 1.5 && collider.clearance(crow.x, crow.z, 0.05) < 0.05) seen.trunks++;
        if (crow.y < ground - 0.05) seen.low++;
        if (!onSportsGround(pitches, crow.x, crow.z, 80)) seen.away++;
      }
    }
    expect(seen).toEqual({ walls: 0, trunks: 0, posts: 0, low: 0, away: 0 });
    expect(flown.size).toBe(CROWS);
    const { fed, eaten, frights } = crows.flock.stats;
    expect(fed).toBe(4);
    expect(eaten).toBeGreaterThan(20);
    expect(frights).toBeGreaterThan(0);
    // From the fourth feeding on one crow goes along with the player.
    expect(followers).toBe(1);
  }, 240_000);
});
