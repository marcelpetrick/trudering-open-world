// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Group,
  Mesh,
  type BufferAttribute,
  type Object3D,
  MeshStandardMaterial,
  RepeatWrapping,
  ShaderLib,
  SRGBColorSpace,
  Texture,
} from "three";
import { describe, expect, it } from "vitest";
import { parseTerrain } from "../../../src/game/terrainHeight";
import { mountRoadBatches, packRoadBatches } from "../../../src/roads/batches";
import { parseRoads } from "../../../src/roads/format";
import { ROAD_MATERIALS, createRoadMaterials, patchShader } from "../../../src/roads/materials";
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

describe("createRoads", () => {
  it("merges each material across tiles and joins kerb faces into the concrete", () => {
    const roads = parseRoads(fixtureBuffer());
    const group = createRoads(roads, bumpyField(), createRoadMaterials({}));
    const meshes = group.children.filter((child): child is Mesh => child instanceof Mesh);
    expect(meshes.map((mesh) => mesh.name)).toEqual([
      "roads asphalt",
      "roads concrete",
      "roads paint",
      "roads paving",
    ]);
    for (const mesh of meshes) {
      const geometry = mesh.geometry;
      expect(geometry.getAttribute("position").count).toBeGreaterThan(0);
      expect(geometry.getAttribute("normal").count).toBe(geometry.getAttribute("position").count);
      expect(geometry.getAttribute("uv").count).toBe(geometry.getAttribute("position").count);
      expect(mesh.receiveShadow).toBe(true);
      expect(mesh.frustumCulled).toBe(true);
      expect(geometry.boundingSphere).not.toBeNull();
    }
    const concrete = meshes[1]?.geometry.getAttribute("normal");
    expect(
      concrete &&
        Array.from({ length: concrete.count }, (_, i) => concrete.getY(i)).some((y) => y === 0),
    ).toBe(true);
    // World-space UVs: u = x / repeat for the surfaces.
    const asphalt = meshes[0];
    const position = asphalt?.geometry.getAttribute("position");
    const uv = asphalt?.geometry.getAttribute("uv");
    expect(uv?.getX(0)).toBeCloseTo((position?.getX(0) ?? 0) / ROAD_MATERIALS.asphalt.repeat, 5);
    expect(uv?.getY(0)).toBeCloseTo(-(position?.getZ(0) ?? 0) / ROAD_MATERIALS.asphalt.repeat, 5);
  });

  it("skips a tile with no triangles and leaves out the kerb faces without kerbs", () => {
    const roads = parseRoads(fixtureBuffer());
    const first = roads.meshes[0];
    if (!first) throw new Error("The fixture has no meshes.");
    // The empty tile has a material of its own, so a batch for it would show up.
    const other = first.material === "grass" ? "paving" : "grass";
    const empty = { ...first, material: other, indices: new Uint32Array() } as const;
    const data = { meshes: [empty, first], edges: [], stats: {} };
    const group = createRoads(data, bumpyField(), createRoadMaterials({}));
    expect(group.children.map((child) => child.name)).toEqual([`roads ${first.material}`]);
  });

  it("builds nothing for an empty file", () => {
    const empty = { meshes: [], edges: [], stats: {} };
    expect(createRoads(empty, bumpyField(), createRoadMaterials({})).children).toEqual([]);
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
    const view = createRoadView(
      { tileSize: 2, meshes: [], edges: [edge], stats: {} },
      flat,
      createRoadMaterials({}),
    );
    expect(view.update(0, 0)).toBe(true);
    const kerb = view.group.getObjectByName("roads concrete") as Mesh;
    expect([...kerb.geometry.getAttribute("position").array]).toEqual([
      0, 0.25, 0, 0, 0, 0, 1, 0.25, 0, 1, 0, 0,
    ]);
    expect(kerb.geometry.index?.array).toEqual(new Uint16Array([1, 3, 2, 1, 2, 0]));
  });

  it("reuses the current batch inside its selection and clears it away from the roads", () => {
    const roads = parseRoads(fixtureBuffer());
    const view = createRoadView(roads, bumpyField(), createRoadMaterials({}));
    view.update(0, 0);
    const first = view.group.children[0] as Mesh;
    let disposed = 0;
    first.geometry.addEventListener("dispose", () => disposed++);
    view.update(1, 0);
    view.update(10, 0);
    expect(view.group.children[0]).toBe(first);
    view.update(1000, 1000);
    expect(view.group.children).toEqual([]);
    expect(disposed).toBe(1);
    view.update(0, 0);
    expect(view.group.children.map((mesh) => mesh.name)).toEqual([
      "roads asphalt",
      "roads concrete",
      "roads paint",
      "roads paving",
    ]);
  });
});

it("mounts worker batches without copying arrays and disposes the previous meshes", () => {
  const materials = createRoadMaterials({});
  const original = createRoads(parseRoads(fixtureBuffer()), bumpyField(), materials);
  const batches = packRoadBatches(original);
  const target = new Group();
  mountRoadBatches(target, batches, materials);
  expect(target.children.map((mesh) => mesh.name)).toEqual(
    original.children.map((mesh) => mesh.name),
  );
  for (const [i, batch] of batches.entries()) {
    const mesh = target.children[i] as Mesh;
    expect(mesh.material).toBe(materials[batch.material]);
    expect(mesh.receiveShadow).toBe(true);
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
  expect(disposed).toEqual(new Set(original.children.map((mesh) => mesh.name)));
  expect(target.children).toEqual([]);
});
