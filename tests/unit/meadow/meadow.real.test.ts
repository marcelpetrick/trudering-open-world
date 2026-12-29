// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: no blade of the meadow stands on a street, on a court, on a ramp or in a house of the
// shipped map.
import { describe, expect, it } from "vitest";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { parseTerrain } from "../../../src/game/terrainHeight";
import { COURT_FILES, courtsOf } from "../../../src/meadow/open";
import { meadowGround, type MeadowPlaces } from "../../../src/meadow/ground";
import { CELL, plantCell, TUFT_NUMBERS, TUFTS } from "../../../src/meadow/plants";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries, surfaceHeight } from "../../../src/roads/height";
import type { StreetLifeData } from "../../../src/street/furniture";
import { nearWalk, placeRamps, rampAt } from "../../../src/street/ramps";
import type { Manifest } from "../../../src/world";
import { greyPixels, loadRealWorld } from "../realWorld";
import { worldFile, worldJson, worldTerrain } from "../worldFile";

describe("REQ-079 the meadow on the shipped map", () => {
  const manifest = worldJson("manifest.json") as Manifest;
  const field = parseTerrain(manifest.terrain, worldTerrain(manifest.terrain));
  const roads = createRoadQueries(
    parseRoads(worldFile(manifest.files.roads as string)).meshes,
    field,
  );
  const houses = parseCollision(worldFile(manifest.files.collision));
  const { insideFootprint } = createCollider(houses, []);
  const { data } = greyPixels(manifest.files.landclass as string);
  // Without the photo every square metre without a class can be a lawn: more than in the game.
  const lawns = new Uint8Array(Math.ceil(data.length / 8));
  data.forEach((kind, cell) => {
    if (kind <= 1) lawns[cell >> 3] = (lawns[cell >> 3] as number) | (1 << (cell & 7));
  });
  const courts = COURT_FILES.map((name) => parseRoads(worldFile(manifest.files[name] as string)));
  const courtAt = courtsOf(courts.flatMap(({ meshes }) => meshes));
  const places: MeadowPlaces = {
    ...{ lawns, bounds: manifest.bounds as NonNullable<Manifest["bounds"]>, courtAt },
    coverAt: roads.coverAt,
    inHouse: insideFootprint,
    ramps: [],
    houses,
    goals: (worldJson(manifest.files.streetlife as string) as StreetLifeData).goals,
    heightAt: surfaceHeight(roads.heightAt, field),
  };
  const ground = meadowGround(places);

  /** The tufts within `reach` metres of a place. */
  function around(x: number, z: number, reach: number, on = ground) {
    const found: { x: number; y: number; z: number; height: number }[] = [];
    const row = new Float32Array(TUFTS * TUFT_NUMBERS);
    for (let cx = Math.floor((x - reach) / CELL); cx <= (x + reach) / CELL; cx++)
      for (let cz = Math.floor((z - reach) / CELL); cz <= (z + reach) / CELL; cz++) {
        const { count } = plantCell(on, cx, cz, 0, row);
        for (let at = 0; at < count * TUFT_NUMBERS; at += TUFT_NUMBERS) {
          const [tx, y, tz, height] = row.subarray(at) as unknown as [
            ...[number, number, number, number],
          ];
          found.push({ x: tx, y, z: tz, height });
        }
      }
    return found;
  }

  const [startX, , startZ] = manifest.spawn.player;
  const yard = manifest.yards?.yardTurner as { x: number; z: number };
  const sports = manifest.sports as { x: number; z: number };
  it.each([
    ["the start", startX, startZ],
    ["the yard of the school", yard.x, yard.z],
    ["the sports ground", sports.x, sports.z],
  ])("stands only on lawns and verges at %s", (_, x, z) => {
    const tufts = around(x, z, 45);
    expect(tufts.length).toBeGreaterThan(500);
    const wrong = tufts.filter((tuft) => {
      const cover = roads.coverAt(tuft.x, tuft.z);
      return (
        (cover !== undefined && cover !== "other") ||
        insideFootprint(tuft.x, tuft.z) ||
        courtAt(tuft.x, tuft.z) !== undefined
      );
    });
    expect(wrong).toEqual([]);
    // The foot is on the drawn ground.
    for (const tuft of tufts) expect(tuft.y).toBeCloseTo(ground.heightAt(tuft.x, tuft.z), 2);
  });

  it("leaves the ramps free", () => {
    const world = loadRealWorld();
    const { bounds, contains } = world.area;
    const ramps = placeRamps({ ...world, bounds, contains, nearPath: nearWalk(world.graph.walk) });
    const withRamps = meadowGround({ ...places, ramps });
    /** The number of tufts on each ramp, on a meadow with or without the ramps. */
    const under = (on: typeof ground) =>
      ramps.map(
        (ramp) =>
          around(ramp.x, ramp.z, 12, on).filter((tuft) => rampAt([ramp], tuft.x, tuft.z)).length,
      );
    // They stand on lawns: without them there is grass in the same places.
    expect(under(ground).filter((count) => count > 0).length).toBeGreaterThan(ramps.length / 2);
    expect(under(withRamps)).toEqual(ramps.map(() => 0));
  });

  it("is mown among the houses and long on the fields", () => {
    const long = (x: number, z: number) => {
      const tufts = around(x, z, 20);
      return tufts.filter(({ height }) => height > 0.12).length / tufts.length;
    };
    expect(long(startX, startZ)).toBeLessThan(0.01);
    expect(long(FIELD.x, FIELD.z)).toBeGreaterThan(0.2);
  });
});

/** The field in the east, far from all houses. */
const FIELD = { x: 276, z: -318 };
