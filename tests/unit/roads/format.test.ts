// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { parseRoads } from "../../../src/roads/format";
import { packDeltas } from "../packDeltas";
import { fixtureBuffer } from "./fixture";

function roadsFile(header: object, body = new Uint8Array(0)) {
  const text = new TextEncoder().encode(JSON.stringify(header));
  const length = Math.ceil(text.length / 4) * 4;
  const bytes = new Uint8Array(8 + length + body.length).fill(32);
  bytes.set(new TextEncoder().encode("RDS1"), 0);
  new DataView(bytes.buffer).setUint32(4, length, true);
  bytes.set(text, 8);
  bytes.set(body, 8 + length);
  return bytes.buffer;
}

const empty = {
  format: 3,
  tileSize: 200,
  positionUnit: 0.01,
  liftUnit: 0.001,
  edgeBottoms: [0.03, -0.2],
  edgeMaterial: "concrete",
  materials: ["asphalt", "paving", "concrete", "paint", "grass"],
  meshes: [],
  edges: [],
  stats: { note: "Straße ü" },
};

describe("parseRoads", () => {
  it("reads the meshes and edges written by the pipeline", () => {
    const roads = parseRoads(fixtureBuffer());
    expect(roads.tileSize).toBe(200);
    expect(roads.stats).toEqual({ fixture: "t-junction" });
    expect(new Set(roads.meshes.map((mesh) => mesh.material))).toEqual(
      new Set(["asphalt", "paving", "concrete", "paint"]),
    );
    const asphalt = roads.meshes.find((mesh) => mesh.material === "asphalt");
    expect(asphalt?.indices.length).toBeGreaterThan(0);
    // Every vertex lies inside its tile and has a lift of 3 cm or 15 cm (lowered: 6 cm).
    for (const mesh of roads.meshes) {
      for (let i = 0; i < mesh.lifts.length; i++) {
        expect([0.03, 0.055, 0.06, 0.15]).toContain(Number(mesh.lifts[i]?.toFixed(3)));
        const x = mesh.positions[i * 2] ?? Number.NaN;
        const z = mesh.positions[i * 2 + 1] ?? Number.NaN;
        expect(x >= mesh.x && x <= mesh.x + roads.tileSize).toBe(true);
        expect(z >= mesh.z && z <= mesh.z + roads.tileSize).toBe(true);
      }
      expect(Math.max(...mesh.indices)).toBeLessThan(mesh.lifts.length);
    }
    expect(roads.edges.length).toBeGreaterThan(0);
    expect(new Set(roads.edges.map((run) => run.bottom))).toEqual(new Set([0.03, -0.2]));
    const run = roads.edges[0];
    expect(run?.points.length).toBe(2 * (run?.tops.length ?? 0));
    // Asphalt carries the offset across the road and the half width; the others do not.
    for (const mesh of roads.meshes) {
      if (mesh.material === "asphalt") expect(mesh.across?.length).toBe(mesh.lifts.length * 2);
      else expect(mesh.across).toBeUndefined();
    }
    // The 6 m main road runs east along z = 0: offset = z (positive on its right, +z).
    const main = roads.meshes.find((mesh) => mesh.material === "asphalt" && mesh.across?.[1] === 3);
    const across = main?.across ?? new Float32Array();
    const positions = main?.positions ?? new Float32Array();
    expect(across[0]).toBeCloseTo(positions[1] ?? Number.NaN, 2);
  });

  it("reads 32-bit indices and UTF-8 text in the header", () => {
    // Heights and offsets have a sign; an index of 32 bits is stored as its low and its high half.
    const body = Uint8Array.of(
      ...packDeltas([100, 200, 30, 300, 200, 30, 100, 400, -200], 3),
      ...[0, 0],
      ...packDeltas([0, 0, 2, 0, 1, 0], 2),
      ...packDeltas([-270, 270, 0, 270, 135, 270], 2),
    );
    const header = {
      ...empty,
      meshes: [
        {
          x: -100,
          z: 100,
          material: "paving",
          vertices: 3,
          triangles: 1,
          indexBytes: 4,
          across: true,
          offset: 0,
        },
      ],
    };
    const roads = parseRoads(roadsFile(header, body));
    expect(roads.stats).toEqual({ note: "Straße ü" });
    const [mesh] = roads.meshes;
    expect(Array.from(mesh?.positions ?? [])).toEqual([-99, 102, -97, 102, -99, 104]);
    expect(Array.from(mesh?.lifts ?? []).map((v) => Number(v.toFixed(3)))).toEqual([
      0.03, 0.03, -0.2,
    ]);
    expect(Array.from(mesh?.indices ?? [])).toEqual([0, 2, 1]);
    expect(Array.from(mesh?.across ?? [])).toEqual([-2.7, 2.7, 0, 2.7, 1.35, 2.7].map(Math.fround));
  });

  it("rejects other files and other format versions", () => {
    expect(() => parseRoads(new TextEncoder().encode("glTF0000").buffer)).toThrow(
      "Not a roads file (RDS1).",
    );
    expect(() => parseRoads(roadsFile({ ...empty, format: 2 }))).toThrow(
      "The roads file has format 2, but this game reads format 3.",
    );
  });

  it("reads the high half of a 32-bit index", () => {
    const mesh = { x: 0, z: 0, material: "asphalt", vertices: 0, triangles: 1, indexBytes: 4 };
    const header = { ...empty, meshes: [{ ...mesh, across: false, offset: 0 }] };
    const body = Uint8Array.from(packDeltas([1, 0, 2, 1, 65535, 2], 2));
    const [read] = parseRoads(roadsFile(header, body)).meshes;
    expect(Array.from(read?.indices ?? [])).toEqual([1, 65538, 196607]);
  });

  it("leaves the file as it is, because the page and the worker both read it", () => {
    const file = fixtureBuffer();
    const first = parseRoads(file);
    expect(parseRoads(file)).toEqual(first);
    expect(new Uint8Array(file)).toEqual(new Uint8Array(fixtureBuffer()));
  });
});
