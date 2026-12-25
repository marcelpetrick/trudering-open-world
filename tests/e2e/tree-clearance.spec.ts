// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-037: no tree stands in the road. The served world is checked at five streets where the
// survey put trees at the kerb or on the asphalt.
import { gunzipSync } from "node:zlib";
import { expect, test } from "./helpers/test";
import { parseTerrain, unpackTerrain, type TerrainGrid } from "../../src/game/terrainHeight";
import { parseRoads } from "../../src/roads/format";
import { createRoadQueries } from "../../src/roads/height";

const CLEARANCE = 0.5;
const SAMPLES = 16;
const RADIUS = 25;
const STREETS = [
  { name: "Turnerstraße", x: -645, z: 508 },
  { name: "Wasserburger Landstraße", x: 186, z: -273 },
  { name: "Am Eulenhorst", x: -365, z: 423 },
  { name: "Zeisigweg", x: -112, z: 786 },
  { name: "Graf-Spee-Platz", x: 330, z: 290 },
];

test("REQ-037 no tree stands within 0.5 m of the carriageway at five sample streets", async ({
  request,
}) => {
  const read = async (name: string) => {
    const response = await request.get(`world/turnerschule/${name}`);
    expect(response.ok(), name).toBe(true);
    const body = await response.body();
    // The server may send a packed file as it is or with Content-Encoding.
    const packed = body[0] === 0x1f && body[1] === 0x8b;
    return Uint8Array.from(packed ? gunzipSync(body) : body).buffer;
  };
  const manifest = JSON.parse(new TextDecoder().decode(await read("manifest.json"))) as {
    terrain: TerrainGrid;
  };
  const heights = unpackTerrain(manifest.terrain, await read("terrain.bin.gz"));
  const terrain = parseTerrain(manifest.terrain, heights);
  const roads = createRoadQueries(parseRoads(await read("roads.bin.gz")).meshes, terrain);
  // trees.bin: per tree int16 x and z in decimetres and uint16 height in centimetres.
  const data = new DataView(await read("trees.bin"));
  const trees = Array.from({ length: data.byteLength / 6 }, (_, i) => ({
    x: data.getInt16(6 * i, true) / 10,
    z: data.getInt16(6 * i + 2, true) / 10,
  }));
  for (const street of STREETS) {
    const nearby = trees.filter(({ x, z }) => Math.hypot(x - street.x, z - street.z) <= RADIUS);
    const onRoad = nearby.filter(({ x, z }) =>
      [0, ...Array.from({ length: SAMPLES }, (_, k) => (2 * Math.PI * k) / SAMPLES)].some(
        (angle, k) =>
          roads.surfaceAt(
            x + (k && CLEARANCE * Math.cos(angle)),
            z + (k && CLEARANCE * Math.sin(angle)),
          ) === "carriageway",
      ),
    );
    console.log(`${street.name}: ${nearby.length} trees, ${onRoad.length} within ${CLEARANCE} m`);
    expect(nearby.length, `trees near ${street.name}`).toBeGreaterThan(0);
    expect(onRoad, `trees within ${CLEARANCE} m of the carriageway on ${street.name}`).toEqual([]);
  }
});
