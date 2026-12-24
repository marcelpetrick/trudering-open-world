// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  type Mesh,
  type Object3D,
  MeshStandardMaterial,
  RepeatWrapping,
  ShaderLib,
  Sphere,
  SRGBColorSpace,
  Texture,
} from "three";
import { describe, expect, it } from "vitest";
import { parseTerrain } from "../../../src/game/terrainHeight";
import { mountRoadBatches, type RoadBatch } from "../../../src/roads/batches";
import { parseRoads } from "../../../src/roads/format";
import {
  ROAD_MATERIALS,
  createRoadMaterials,
  patchShader,
  uploadRoadTextures,
} from "../../../src/roads/materials";
import { createRoads, createRoadView } from "../../../src/roads/mesh";
import { bumpyField, fixtureBuffer } from "./fixture";

describe("createRoadMaterials", () => {
  it("pulls every surface towards the camera, paint the most", () => {
    const materials = createRoadMaterials({});
    for (const name of ["asphalt", "paving", "concrete", "paint", "grass"] as const) {
      expect(materials[name]).toBeInstanceOf(MeshStandardMaterial);
      expect(materials[name].polygonOffset).toBe(true);
      expect(materials[name].polygonOffsetFactor).toBeLessThan(0);
      expect(materials[name].map).toBeNull();
    }
    expect(materials.paint.polygonOffsetUnits).toBeLessThan(materials.asphalt.polygonOffsetUnits);
  });

  it("repeats a texture and reads it as sRGB", () => {
    const texture = new Texture();
    const materials = createRoadMaterials({ asphalt: texture });
    expect(materials.asphalt.map).toBe(texture);
    expect(texture.wrapS).toBe(RepeatWrapping);
    expect(texture.wrapT).toBe(RepeatWrapping);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(materials.asphalt.color.getHex()).toBe(0x8c8c8c);
    expect(materials.asphalt.roughness).toBe(0.92);
    expect(texture.anisotropy).toBe(8);
  });

  it("uploads each road picture once, also of surfaces not in view yet (REQ-073)", () => {
    const [asphalt, paving] = [new Texture(), new Texture()];
    const uploads: Texture[] = [];
    const materials = createRoadMaterials({ asphalt, paving });
    uploadRoadTextures(materials, (texture) => uploads.push(texture));
    expect(uploads).toEqual([asphalt, paving]);
  });

  it("adds wear and resurfaced patches to vehicle asphalt and keeps the tyre tracks", () => {
    const asphalt = { ...ShaderLib.standard, uniforms: {} };
    patchShader(asphalt, ROAD_MATERIALS.asphalt, false);
    expect(asphalt.fragmentShader).toContain("if (halfWidth > 0.0) {");
    expect(asphalt.fragmentShader).toContain("float repair = roadRepair(vRoadWorld.xz);");
    expect(asphalt.fragmentShader).toContain(
      "diffuseColor.rgb *= 1.0 + 0.14 * wear - 0.24 * repair;",
    );
    expect(asphalt.fragmentShader).toContain("track *= 1.0 - 0.65 * repair;");
    expect(asphalt.fragmentShader).toContain("diffuseColor.rgb *= 1.0 - 0.19 * track;");
    expect(asphalt.fragmentShader).toContain("diffuseColor.rgb *= 1.1;");
    const paving = { ...ShaderLib.standard, uniforms: {} };
    patchShader(paving, ROAD_MATERIALS.paving, false);
    expect(paving.fragmentShader).not.toContain("roadRepair");
  });

  it("adds the paving and distance fade to the standard shader", () => {
    const material = createRoadMaterials({}, true).paving;
    const shader = { ...ShaderLib.standard, uniforms: {} };
    expect(material.alphaHash).toBe(true);
    expect(material.customProgramCacheKey()).toBe("roads-paving-true");
    // Three.js calls this hook with the program source before it compiles the material.
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.uniforms).toEqual({
      roadRepeat: { value: [1.5, 1.8] },
      roadDesaturate: { value: 0.75 },
    });
    expect(shader.vertexShader).toContain("vRoadWorld = (modelMatrix");
    expect(shader.fragmentShader).toContain("float slab = roadHash");
    expect(shader.fragmentShader).toContain("smoothstep(85.0, 115.0");

    const opaque = createRoadMaterials({}).concrete;
    expect(opaque.alphaHash).toBe(false);
    patchShader({ ...ShaderLib.standard, uniforms: {} }, ROAD_MATERIALS.concrete, false);
    const broken = { vertexShader: "", fragmentShader: "", uniforms: {} };
    expect(() => patchShader(broken, ROAD_MATERIALS.asphalt, false)).toThrow("Shader anchor");
  });
});

const names = (batches: readonly RoadBatch[] | null) => batches?.map(({ material }) => material);
const ALL = ["asphalt", "concrete", "paint", "paving"];

describe("createRoads", () => {
  it("merges each material across tiles and joins kerb faces into the concrete", () => {
    const batches = createRoads(parseRoads(fixtureBuffer()), bumpyField());
    expect(names(batches)).toEqual(ALL);
    for (const { positions, normals, uv, index } of batches) {
      expect(positions.length).toBeGreaterThan(0);
      expect(normals).toHaveLength(positions.length);
      expect(uv).toHaveLength((2 * positions.length) / 3);
      expect(index).toBeInstanceOf(Uint16Array);
    }
    const [asphalt, concrete] = batches as [RoadBatch, RoadBatch];
    expect(concrete.normals.some((y, i) => i % 3 === 1 && y === 0)).toBe(true);
    // World-space UVs: u = x / repeat for the surfaces.
    const [x = 0, , z = 0] = asphalt.positions;
    expect(asphalt.uv[0]).toBeCloseTo(x / ROAD_MATERIALS.asphalt.repeat, 5);
    expect(asphalt.uv[1]).toBeCloseTo(-z / ROAD_MATERIALS.asphalt.repeat, 5);
  });

  it("has the normals and the bounding sphere that Three.js computes", () => {
    for (const batch of createRoads(parseRoads(fixtureBuffer()), bumpyField())) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(batch.positions, 3));
      geometry.setIndex(new BufferAttribute(batch.index, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const expected = geometry.getAttribute("normal").array;
      expect(Math.max(...batch.normals.map((n, i) => Math.abs(n - (expected[i] ?? 9))))).toBe(0);
      const { center, radius } = geometry.boundingSphere ?? new Sphere();
      expect(batch.sphere).toEqual([...center.toArray(), radius]);
    }
  });

  it("numbers the corners with 32 bits when 16 are too few", () => {
    const flat = parseTerrain(
      { width: 2, height: 2, xMin: 0, zMin: 0, step: 400, heightUnit: 1 },
      new ArrayBuffer(8),
    );
    const triangles = (count: number) => {
      const corner = (i: number) => {
        const t = Math.floor(i / 6);
        const [x, z] = [1 + (t % 150) * 2, 1 + Math.floor(t / 150) * 2];
        return [x, z, x, z + 1, x + 1, z][i % 6] as number;
      };
      return {
        material: "grass",
        x: 0,
        z: 0,
        positions: Float32Array.from({ length: 6 * count }, (_, i) => corner(i)),
        lifts: new Float32Array(3 * count),
        indices: Uint32Array.from({ length: 3 * count }, (_, i) => i),
      } as const;
    };
    const indexOf = (count: number) =>
      createRoads({ meshes: [triangles(count)], edges: [] }, flat)[0]?.index;
    expect(indexOf(21_845)).toBeInstanceOf(Uint16Array);
    expect(indexOf(21_846)).toBeInstanceOf(Uint32Array);
  });

  it("skips a tile with no triangles and leaves out the kerb faces without kerbs", () => {
    const roads = parseRoads(fixtureBuffer());
    const first = roads.meshes[0];
    if (!first) throw new Error("The fixture has no meshes.");
    // The empty tile has a material of its own, so a batch for it would show up.
    const other = first.material === "grass" ? "paving" : "grass";
    const empty = { ...first, material: other, indices: new Uint32Array() } as const;
    expect(names(createRoads({ meshes: [empty, first], edges: [] }, bumpyField()))).toEqual([
      first.material,
    ]);
  });

  it("builds nothing for an empty file", () => {
    expect(createRoads({ meshes: [], edges: [] }, bumpyField())).toEqual([]);
  });

  it("still builds a kerb when its last point has no z coordinate", () => {
    const edge = {
      points: new Float32Array([0, 0, 1]),
      tops: new Float32Array([0.25, 0.25]),
      bottom: 0,
    };
    const flat = parseTerrain(
      { width: 2, height: 2, xMin: 0, zMin: 0, step: 2, heightUnit: 1 },
      new ArrayBuffer(8),
    );
    const view = createRoadView({ tileSize: 2, meshes: [], edges: [edge], stats: {} }, flat);
    const kerb = view.update(0, 0)?.[0];
    expect(kerb?.material).toBe("concrete");
    expect(kerb?.positions).toEqual(new Float32Array([0, 0.25, 0, 0, 0, 0, 1, 0.25, 0, 1, 0, 0]));
    expect(kerb?.index).toEqual(new Uint16Array([1, 3, 2, 1, 2, 0]));
  });

  it("answers null inside its selection and with no batches away from the roads", () => {
    const view = createRoadView(parseRoads(fixtureBuffer()), bumpyField());
    expect(names(view.update(0, 0))).toEqual(ALL);
    expect(view.update(1, 0)).toBeNull();
    expect(view.update(10, 0)).toBeNull();
    expect(view.update(1000, 1000)).toEqual([]);
    expect(names(view.update(0, 0))).toEqual(ALL);
  });
});

it("mounts worker batches without copying arrays and disposes the previous meshes", () => {
  const materials = createRoadMaterials({});
  const batches = createRoads(parseRoads(fixtureBuffer()), bumpyField());
  const target = new Group();
  mountRoadBatches(target, batches, materials);
  const all = ALL.map((material) => `roads ${material}`);
  expect(target.children.map((mesh) => mesh.name)).toEqual(all);
  for (const [i, batch] of batches.entries()) {
    const mesh = target.children[i] as Mesh;
    expect(mesh.material).toBe(materials[batch.material]);
    expect(mesh.receiveShadow).toBe(true);
    expect(mesh.frustumCulled).toBe(true);
    expect(mesh.geometry.index?.array).toBe(batch.index);
    expect(mesh.geometry.getAttribute("position").array).toBe(batch.positions);
    expect(mesh.geometry.getAttribute("normal").array).toBe(batch.normals);
    expect(mesh.geometry.getAttribute("uv").array).toBe(batch.uv);
    expect((mesh.geometry.getAttribute("across") as BufferAttribute | undefined)?.array).toBe(
      batch.across,
    );
    const sphere = mesh.geometry.boundingSphere;
    expect([...(sphere?.center.toArray() ?? []), sphere?.radius]).toEqual(batch.sphere);
  }
  const disposed = new Set<string>();
  for (const child of target.children) {
    (child as Object3D & Pick<Mesh, "geometry">).geometry.addEventListener("dispose", () =>
      disposed.add(child.name),
    );
  }
  mountRoadBatches(target, [], materials);
  expect(disposed).toEqual(new Set(all));
  expect(target.children).toEqual([]);
});
