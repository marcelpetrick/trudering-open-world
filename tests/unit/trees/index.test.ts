// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-024: the drawn trees: detail levels, colours, wind and impostors.
import {
  Color,
  InstancedMesh,
  Layers,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  ShaderLib,
  Texture,
  Vector3,
} from "three";
import type { Material, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { STATIC_SHADOW_LAYER } from "../../../src/shadows";
import { createTreeMeshes, update } from "../../../src/trees";
import { treeDetail } from "../../../src/trees/detail";
import type { ShaderDetail } from "../../../src/trees/material";
import type { BakeRenderer } from "../../../src/trees/impostor";
import { createTreeInstances } from "../../../src/trees/instances";
import type { TreeRecord } from "../../../src/trees/instances";
import { treeVariants } from "../../../src/trees/variants";
import { farTrees, treeRows, uploadMarks } from "./farPicture";

const loaded = () => {
  const image = { width: 1024, height: 1024 };
  return { broadleaf: new Texture(image), conifer: new Texture(image) };
};

/** Trees 12 m tall on flat ground; the camera stands at (0, 6, 0), level with their middles. */
const records = [
  { x: 10, z: 0, height: 12, kind: 1 },
  { x: 0, z: 50, height: 12, kind: 1 },
  { x: -100, z: 0, height: 12, kind: 0 },
  { x: 0, z: -200, height: 12, kind: 0 },
  { x: 300, z: 0, height: 30, kind: 0 },
] as const satisfies readonly TreeRecord[];
const camera = new Vector3(0, 6, 0);

const byName = (meshes: Mesh[]) => new Map(meshes.map((mesh) => [mesh.name, mesh]));
/** The trees that a mesh draws, all around the camera. */
const countOf = (mesh: Mesh) =>
  mesh instanceof InstancedMesh ? mesh.count : farTrees(mesh).length;
/** The matrix and the tint of each of them. */
const treesOf = (mesh: Mesh) =>
  mesh instanceof InstancedMesh
    ? Array.from({ length: mesh.count }, (_, slot) => {
        const [matrix, tint] = [new Matrix4(), new Color()];
        mesh.getMatrixAt(slot, matrix);
        mesh.getColorAt(slot, tint);
        return { matrix: matrix.toArray(), tint: tint.toArray() };
      })
    : farTrees(mesh).map(({ matrix, tint }) => ({ matrix, tint }));

describe("tree meshes", () => {
  it("creates nothing for no trees", () => {
    const empty = createTreeMeshes([], () => 0, loaded());
    expect(empty.meshes).toEqual([]);
    expect(() => empty.updateLod(camera)).not.toThrow();
    expect(() => empty.bakeAtlas({} as BakeRenderer)).not.toThrow();
    expect(() => empty.setPose(0, new Matrix4())).not.toThrow();
  });

  describe("setPose lays a felled tree down (REQ-059)", () => {
    /** The matrices in the drawn slots of every mesh whose name passes. */
    const drawn = (meshes: Mesh[], part: string) =>
      meshes
        .filter(({ name }) => name.includes(part))
        .flatMap((mesh) => treesOf(mesh).map(({ matrix }) => matrix));
    const rounded = (matrix: Matrix4) => matrix.toArray().map(Math.fround);
    const pose = new Matrix4().makeRotationX(1.4).setPosition(3, 0.5, -2);

    it("moves the tree and its shadow at once, from where it stood, and no other tree", () => {
      const first = createTreeInstances(records, () => 0).map(({ matrix }) => matrix);
      const { meshes, updateLod, setPose } = createTreeMeshes(records, () => 0, loaded());
      updateLod(camera);
      setPose(0, new Matrix4().makeRotationX(0.3));
      setPose(0, pose);
      const lying = rounded(new Matrix4().multiplyMatrices(pose, first[0] as Matrix4));
      const standing = rounded(first[0] as Matrix4);
      for (const part of ["lod", "shadow"]) {
        expect(drawn(meshes, part)).toContainEqual(lying);
        expect(drawn(meshes, part)).not.toContainEqual(standing);
      }
      expect(drawn(meshes, "lod")).toContainEqual(rounded(first[1] as Matrix4));
      expect(drawn(meshes, "impostors")).toEqual([rounded(first[4] as Matrix4)]);
    });

    it("keeps the tree down when it changes its level, also through a slot not drawn", () => {
      const first = createTreeInstances(records, () => 0).map(({ matrix }) => matrix);
      const { meshes, updateLod, setPose } = createTreeMeshes(records, () => 0, loaded());
      const far = new Vector3(100, 6, -50);
      updateLod(camera);
      // Tree 4 leaves the impostors, but its old slot still holds its old matrix.
      updateLod(far);
      setPose(4, pose);
      const lying = rounded(new Matrix4().multiplyMatrices(pose, first[4] as Matrix4));
      expect(drawn(meshes, "lod")).toContainEqual(lying);
      updateLod(camera);
      expect(drawn(meshes, "impostors")).toEqual([lying]);
    });
  });

  it("creates three levels and a shadow stand-in per variant in use, and one impostor mesh", () => {
    const instances = createTreeInstances(records, () => 0);
    const used = [...new Set(instances.map(({ variant }) => variant))].sort();
    const { meshes } = createTreeMeshes(records, () => 0, loaded());
    expect(meshes.map(({ name }) => name)).toEqual([
      ...used.flatMap((variant) => {
        const { name } = treeVariants[variant] ?? { name: "?" };
        return [`${name} lod0`, `${name} lod1`, `${name} lod2`];
      }),
      "impostors",
      ...used.map((variant) => `${treeVariants[variant]?.name} shadow`),
    ]);
    for (const mesh of meshes) {
      expect(countOf(mesh)).toBe(0);
      // The mesh of the far trees draws nothing while no square has a tree.
      expect(mesh.visible).toBe(mesh.name === "impostors");
      expect(mesh.frustumCulled).toBe(false);
      expect(mesh.castShadow).toBe(mesh.name.endsWith("shadow"));
      expect(mesh.receiveShadow).toBe(mesh.name.includes("lod"));
    }
  });

  it("sorts trees into levels by distance and copies their transform and tint", () => {
    const instances = createTreeInstances(records, () => 0);
    const { meshes, updateLod } = createTreeMeshes(records, () => 0, loaded());
    updateLod(camera);
    const meshesByName = byName(meshes);
    const expected = [0, 1, 2, 2, 3];
    instances.forEach((instance, index) => {
      const level = expected[index];
      const name = treeVariants[instance.variant]?.name;
      const mesh = meshesByName.get(level === 3 ? "impostors" : `${name} lod${level}`);
      if (!mesh) throw new Error("Missing mesh");
      expect(mesh.visible).toBe(true);
      expect(treesOf(mesh)).toContainEqual({
        matrix: instance.matrix.toArray().map(Math.fround),
        tint: instance.colour.toArray().map(Math.fround),
      });
    });
    const all = () => meshes.reduce((sum, mesh) => sum + countOf(mesh), 0);
    expect(all()).toBe(5 + 3);
    for (const mesh of meshes) {
      expect(mesh.visible).toBe(mesh.name === "impostors" || countOf(mesh) > 0);
    }
    const impostors = meshesByName.get("impostors") as Mesh;
    expect(farTrees(impostors).map(({ variant }) => variant)).toEqual([instances[4]?.variant]);
    // The quad of the fifth tree stands at the start of its square.
    expect(impostors.geometry.index?.updateRanges).toEqual([{ start: 24, count: 6 }]);
    // From (100, 6, -50) every tree is within 250 m: no impostors.
    updateLod(new Vector3(100, 6, -50));
    expect(countOf(impostors)).toBe(0);
    // Shadow stand-ins for the two trees within 160 m (103 m and 141 m).
    expect(all()).toBe(5 + 2);
  });

  describe("draws the near trees in view only (REQ-073)", () => {
    const seen = new PerspectiveCamera(60, 1, 0.1, 3000);
    // In squares of their own: 10 m east, 70 m south, 100 m west, 200 m north and 300 m east.
    const apart = records.map((record) => (record.z === 50 ? { ...record, z: 70 } : record));
    /** Trees drawn per level, impostors and shadows, looking from the camera place along an angle. */
    function setup() {
      const forest = createTreeMeshes(apart, () => 0, loaded());
      return (angle: number, place = camera) => {
        seen.position.copy(place);
        seen.lookAt(place.x + Math.cos(angle), place.y, place.z + Math.sin(angle));
        forest.updateLod(seen.position, seen);
        const count = (part: string) =>
          forest.meshes
            .filter(({ name }) => name.includes(part))
            .reduce((sum, mesh) => sum + countOf(mesh), 0);
        return ["lod0", "lod1", "lod2", "impostors", "shadow"].map(count);
      };
    }
    const [east, south, west, north] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

    it("leaves out the trees behind the camera, but not their shadows or the far ones", () => {
      const look = setup();
      expect(look(east)).toEqual([1, 0, 0, 1, 3]);
      // The crown of the tree 10 m away may still reach into the picture.
      expect(look(west)).toEqual([1, 0, 1, 1, 3]);
      expect(look(north)).toEqual([1, 0, 1, 1, 3]);
      expect(look(west, new Vector3(-10, 6, 0))).toEqual([0, 0, 1, 1, 3]);
    });

    it("follows a turn on the spot and back", () => {
      const look = setup();
      expect(look(east)).toEqual([1, 0, 0, 1, 3]);
      expect(look(south)[1]).toBe(1);
      expect(look(east)).toEqual([1, 0, 0, 1, 3]);
    });

    it("puts a tree into its new level while it is out of view", () => {
      const look = setup();
      look(east);
      // From 40 m the first tree is in level 1, and from 280 m it is an impostor.
      const back = new Vector3(-30, 6, 0);
      look(west, back);
      expect(look(east, back)).toEqual([0, 1, 0, 1, 3]);
      expect(look(west, new Vector3(-270, 6, 0))[3]).toBe(4);
    });

    describe("REQ-104 for two views", () => {
      const named = ["lod0", "lod1", "lod2", "impostors", "shadow"];
      const counts = (forest: ReturnType<typeof createTreeMeshes>) =>
        named.map((part) =>
          forest.meshes
            .filter(({ name }) => name.includes(part))
            .reduce((sum, mesh) => sum + countOf(mesh), 0),
        );
      const looking = (place: Vector3, angle: number) => {
        const view = new PerspectiveCamera(60, 1, 0.1, 3000);
        view.position.copy(place);
        view.lookAt(place.x + Math.cos(angle), place.y, place.z + Math.sin(angle));
        return view;
      };

      it("shows each tree in the level of the nearest eye, when one of them sees it", () => {
        const forest = createTreeMeshes(apart, () => 0, loaded());
        const first = looking(camera, east);
        forest.updateLod(first.position, first);
        expect(counts(forest)).toEqual([1, 0, 0, 1, 3]);
        // The other one sees the tree 200 m north from beside it, and its shadow.
        const other = looking(new Vector3(0, 6, -190), north);
        forest.updateLod(first.position, first, [other]);
        expect(counts(forest)).toEqual([2, 0, 0, 1, 4]);
        // It turns round on the spot; then it goes.
        other.lookAt(0, 6, 0);
        forest.updateLod(first.position, first, [other]);
        expect(counts(forest)[0]).toBeGreaterThanOrEqual(1);
        forest.updateLod(first.position, first);
        expect(counts(forest)).toEqual([1, 0, 0, 1, 3]);
      });

      it("is the same however the two have come there", () => {
        const [here, there] = [looking(camera, east), looking(new Vector3(280, 6, 10), east)];
        const state = (forest: ReturnType<typeof createTreeMeshes>) => counts(forest).join(" ");
        const forest = createTreeMeshes(apart, () => 0, loaded());
        for (let x = 0; x <= 280; x += 7)
          forest.updateLod(here.position, here, [looking(new Vector3(x, 6, 10), east)]);
        forest.updateLod(here.position, here, [there]);
        const fresh = createTreeMeshes(apart, () => 0, loaded());
        fresh.updateLod(here.position, here, [there]);
        expect(state(forest)).toBe(state(fresh));
        const swapped = createTreeMeshes(apart, () => 0, loaded());
        swapped.updateLod(there.position, there, [here]);
        expect(state(swapped)).toBe(state(fresh));
      });
    });

    it("uploads nothing while the camera stands and looks the same way", () => {
      const forest = createTreeMeshes(records, () => 0, loaded());
      seen.position.copy(camera);
      seen.lookAt(1, 6, 0);
      forest.updateLod(seen.position, seen);
      const versions = () => forest.meshes.map(uploadMarks);
      const before = versions();
      forest.updateLod(seen.position, seen);
      seen.lookAt(1, 6, 0.01);
      forest.updateLod(seen.position, seen);
      expect(versions()).toEqual(before);
    });
  });

  it("casts shadows from trees within 160 m through far-level stand-ins on the shadow layer", () => {
    const { meshes, updateLod } = createTreeMeshes(records, () => 0, loaded());
    updateLod(camera);
    const shadowLayer = new Layers();
    shadowLayer.set(STATIC_SHADOW_LAYER);
    const shadows = meshes.filter(({ name }) => name.endsWith("shadow"));
    expect(shadows.reduce((sum, mesh) => sum + countOf(mesh), 0)).toBe(3);
    for (const shadow of shadows) {
      expect(shadow.layers.mask).toBe(shadowLayer.mask);
      const depth = shadow.customDepthMaterial as MeshDepthMaterial;
      expect(depth).toBeInstanceOf(MeshDepthMaterial);
      expect(depth.alphaTest).toBe(0.5);
      expect(depth.map).toBe((shadow.material as MeshStandardMaterial).map);
      const far = byName(meshes).get(shadow.name.replace("shadow", "lod2"));
      expect(shadow.geometry).toBe(far?.geometry);
    }
  });

  it("uploads only the buckets whose trees change after the camera moves 2 m", () => {
    const { meshes, updateLod } = createTreeMeshes(records, () => 0, loaded());
    updateLod(camera);
    const versions = () => meshes.map(uploadMarks);
    const before = versions();
    updateLod(new Vector3(1.99, 6, 0));
    expect(versions()).toEqual(before);
    updateLod(new Vector3(2.01, 6, 0));
    expect(versions()).toEqual(before);
    expect(meshes.reduce((sum, mesh) => sum + countOf(mesh), 0)).toBe(5 + 3);
    updateLod(new Vector3(2.01, 6, 22));
    const changed = meshes.filter((mesh, index) => uploadMarks(mesh) !== before[index]);
    expect(changed.map(({ name }) => name)).toEqual(["beech lod0"]);
    const { instanceMatrix } = changed[0] as InstancedMesh;
    expect(instanceMatrix.updateRanges).toEqual([{ start: 0, count: 16 }]);
  });

  it("hides the trees and skips the bake if either atlas is missing", () => {
    const ready = loaded();
    const empty = { broadleaf: new Texture(), conifer: new Texture() };
    for (const [broadleaf, conifer] of [
      [ready.broadleaf, empty.conifer],
      [empty.broadleaf, ready.conifer],
    ] as const) {
      const { meshes, woundMeshes, updateLod, bakeAtlas } = createTreeMeshes(records, () => 0, {
        broadleaf,
        conifer,
      });
      updateLod(camera);
      // No torn bark hangs in the air without its tree (REQ-076).
      for (const { material } of [...meshes, ...woundMeshes])
        expect((material as Material).visible).toBe(false);
      expect(() => bakeAtlas({} as BakeRenderer)).not.toThrow();
    }
  });

  it("bakes the atlas used by the impostor mesh before drawing the world", () => {
    const textures = loaded();
    const { meshes, woundMeshes, bakeAtlas } = createTreeMeshes(records, () => 0, textures);
    const impostors = byName(meshes).get("impostors");
    if (!impostors) throw new Error("Missing impostors");
    const renders: unknown[] = [];
    const renderer: BakeRenderer = {
      info: { autoReset: true },
      getRenderTarget: () => null,
      setRenderTarget: (target) => {
        if (target) renders.push(target.texture);
      },
      getClearColor: (colour) => colour,
      getClearAlpha: () => 1,
      setClearColor: () => undefined,
      clear: () => undefined,
      render: (scene) => void renders.push(scene),
      initTexture: (texture) => void renders.push(texture),
    };
    bakeAtlas(renderer);
    const map = (impostors.material as MeshStandardMaterial).map;
    expect(renders).toEqual([map, expect.any(Scene), treeRows(impostors)]);
    for (const { material } of [...meshes, ...woundMeshes])
      expect((material as Material).visible).toBe(true);
    expect([textures.broadleaf.colorSpace, textures.conifer.colorSpace]).toEqual(["srgb", "srgb"]);
  });

  it("shares live wind time across the foliage and shadow shaders", () => {
    const { meshes } = createTreeMeshes(records.slice(0, 1), () => 0, loaded());
    const [mesh] = meshes;
    const shadow = meshes.find(({ name }) => name.endsWith("shadow"));
    if (!mesh || !shadow?.customDepthMaterial) throw new Error("Missing meshes");
    const surface = {
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
      uniforms: {},
    };
    const depth = { vertexShader: ShaderLib.depth.vertexShader, fragmentShader: "", uniforms: {} };
    const compile = (material: Material, shader: typeof surface) =>
      material.onBeforeCompile(shader as never, {} as never);
    update(3);
    compile(mesh.material as Material, surface);
    compile(shadow.customDepthMaterial, depth);
    for (const shader of [surface, depth]) {
      expect(shader.vertexShader).toContain("instanceMatrix[3].xz");
      expect(shader.vertexShader).toContain("attribute float treeLeaf;");
      expect(shader.uniforms).toEqual({ treeTime: { value: 3 } });
    }
    update(8.5);
    expect(surface.uniforms).toEqual({ treeTime: { value: 8.5 } });
    expect(depth.uniforms).toEqual(surface.uniforms);
    // Cards keep their normals on both sides; leaves with the sun behind them glow a little.
    expect(surface.fragmentShader).toContain("vec3 normal = normalize( vNormal );");
    expect(surface.fragmentShader).not.toContain("normal *= faceDirection;");
    expect(surface.fragmentShader).toContain("directionalLights[ 0 ].direction");
    expect(surface.vertexShader).toContain("vTreeLeaf = treeLeaf;");
  });

  it("REQ-079 gives the bark relief and the leaves a glow on high quality only", () => {
    const shaderOf = (detail?: ShaderDetail) => {
      const { meshes } = createTreeMeshes(records.slice(0, 1), () => 0, { ...loaded(), detail });
      const { vertexShader, fragmentShader } = ShaderLib.standard;
      const shader = { vertexShader, fragmentShader, uniforms: {} };
      ((meshes[0] as Mesh).material as Material).onBeforeCompile(shader as never, {} as never);
      return shader;
    };
    const [low, high] = [shaderOf(), shaderOf(treeDetail)];
    // Low quality keeps the shader it had.
    for (const source of [low.vertexShader, low.fragmentShader]) {
      expect(source).not.toContain("vTreeBark");
      expect(source).not.toContain("geometryViewDir, directionalLights");
    }
    expect(high.vertexShader).toContain("vTreeBark = vec3(");
    expect(high.fragmentShader).toContain("varying vec3 vTreeBark;");
    // Only bark runs the noise, and the light of three.js stays in place.
    expect(high.fragmentShader).toContain("if ( vTreeLeaf < 0.25 ) {");
    expect(high.fragmentShader).toContain("geometryViewDir, directionalLights[ 0 ].direction");
    for (const step of ["lights_fragment_begin", "lights_fragment_end", "normal_fragment_maps"])
      expect(high.fragmentShader).toContain(`#include <${step}>`);
  });
});
