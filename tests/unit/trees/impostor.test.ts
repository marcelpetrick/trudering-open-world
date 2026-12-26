// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferAttribute,
  Color,
  DataTexture,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  ShaderLib,
  Sphere,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import type { Object3D, OrthographicCamera, Scene } from "three";
import { describe, expect, it } from "vitest";
import {
  FRAMES,
  bakeImpostors,
  createImpostorBake,
  createImpostorMesh,
  frameBasis,
  frameDirection,
  frameOf,
} from "../../../src/trees/impostor";
import type { BakeRenderer } from "../../../src/trees/impostor";
import { createTreeGeometry } from "../../../src/trees/geometry";

const frames = Array.from(
  { length: FRAMES * FRAMES },
  (_, k) => [k % FRAMES, Math.floor(k / FRAMES)] as const,
);

describe("hemi-octahedral frames", () => {
  it("has 8 x 8 frames over the upper half of the view sphere", () => {
    expect(FRAMES).toBe(8);
    for (const [i, j] of frames) {
      const direction = frameDirection(i, j);
      expect(direction.length()).toBeCloseTo(1, 10);
      expect(direction.y).toBeGreaterThan(0);
      expect(frameOf(direction)).toEqual([i, j]);
    }
  });

  it("maps the four horizon directions to the corners and views from below to the horizon", () => {
    expect(frameOf(new Vector3(1, 0, 0))).toEqual([7, 7]);
    expect(frameOf(new Vector3(-1, 0, 0))).toEqual([0, 0]);
    expect(frameOf(new Vector3(0, 0, 1))).toEqual([7, 0]);
    expect(frameOf(new Vector3(0, 0, -1))).toEqual([0, 7]);
    expect(frameOf(new Vector3(0.3, -0.8, 0.5))).toEqual(frameOf(new Vector3(0.3, 0, 0.5)));
    expect(frameOf(new Vector3(0, 1, 0))).toEqual([4, 4]);
  });

  it("gives each frame a level right axis and an up axis, both across the view", () => {
    const front = frameBasis(new Vector3(0, 0, 1));
    expect(front.right.toArray()).toEqual([1, 0, 0]);
    expect(front.up.toArray()).toEqual([0, 1, 0]);
    for (const [i, j] of frames) {
      const direction = frameDirection(i, j);
      const { right, up } = frameBasis(direction);
      expect(right.y).toBe(0);
      expect(right.length()).toBeCloseTo(1, 10);
      expect(up.length()).toBeCloseTo(1, 10);
      expect(right.dot(direction)).toBeCloseTo(0, 10);
      expect(up.dot(direction)).toBeCloseTo(0, 10);
      expect(up.y).toBeGreaterThan(0);
    }
  });
});

describe("impostor bake", () => {
  const geometries = [0, 4, 6].map((variant) => createTreeGeometry(variant, 2));
  const materials = geometries.map(() => new MeshBasicMaterial());
  const bake = createImpostorBake(geometries, materials);

  it("draws every variant once, 64 views each, into its slot of a 2048 x 2048 atlas", () => {
    expect(bake.target.width).toBe(2048);
    expect(bake.target.height).toBe(2048);
    expect(bake.target.texture.generateMipmaps).toBe(true);
    const camera = bake.camera;
    expect([camera.left, camera.right, camera.bottom, camera.top]).toEqual([0, 32, 0, 32]);
    const meshes = bake.scene.children as (Object3D &
      Pick<InstancedMesh, "count" | "material" | "geometry">)[];
    expect(meshes.map(({ count }) => count)).toEqual([64, 64, 64]);
    expect(meshes.map(({ material }) => material)).toEqual(materials);
    expect(meshes.map(({ geometry }) => geometry)).toEqual(geometries);
    expect(meshes.every(({ frustumCulled }) => !frustumCulled)).toBe(true);
  });

  it("records each variant's bounding sphere as its impostor shape", () => {
    expect(bake.shapes).toHaveLength(3);
    geometries.forEach((geometry, index) => {
      const sphere = new Sphere();
      geometry.computeBoundingSphere();
      sphere.copy(geometry.boundingSphere as Sphere);
      expect(bake.shapes[index]?.toArray()).toEqual([...sphere.center.toArray(), sphere.radius]);
    });
  });

  it("turns each view direction towards the camera and fits the crown into its frame", () => {
    const meshes = bake.scene.children as (Object3D & Pick<InstancedMesh, "getMatrixAt">)[];
    meshes.forEach((mesh, slot) => {
      const [x, y, z, radius] = (bake.shapes[slot] as Vector4).toArray();
      const centre = new Vector3(x, y, z);
      for (const [k, [i, j]] of frames.entries()) {
        const matrix = new Matrix4();
        mesh.getMatrixAt(k, matrix);
        const direction = frameDirection(i, j);
        const { up } = frameBasis(direction);
        const cellX = (slot % 4) * 8 + i + 0.5;
        const cellY = Math.floor(slot / 4) * 8 + j + 0.5;
        const middle = centre.clone().applyMatrix4(matrix);
        expect(middle.x).toBeCloseTo(cellX, 5);
        expect(middle.y).toBeCloseTo(cellY, 5);
        expect(middle.z).toBeCloseTo(0, 5);
        const front = centre.clone().addScaledVector(direction, radius).applyMatrix4(matrix);
        expect(front.toArray().map((value) => Number(value.toFixed(5)))).toEqual([
          cellX,
          cellY,
          0.5,
        ]);
        const top = centre.clone().addScaledVector(up, radius).applyMatrix4(matrix);
        expect(top.y).toBeCloseTo(cellY + 0.5, 5);
        expect(top.x).toBeCloseTo(cellX, 5);
      }
    });
  });

  it("renders the atlas once with a clear, transparent background and restores the renderer", () => {
    const calls: unknown[][] = [];
    const previous = new WebGLRenderTarget(4, 4);
    const renderer: BakeRenderer = {
      info: { autoReset: true },
      getRenderTarget: () => previous,
      setRenderTarget: (target) => void calls.push(["target", target]),
      getClearColor: (colour) => colour.set(0x123456),
      getClearAlpha: () => 0.75,
      setClearColor: (colour, alpha) =>
        void calls.push(["clearColour", new Color(colour).getHex(), alpha]),
      clear: () => void calls.push(["clear"]),
      render: (scene: Scene, camera: OrthographicCamera) =>
        void calls.push(["render", scene, camera, renderer.info.autoReset]),
      initTexture: () => undefined,
    };
    bakeImpostors(renderer, bake);
    expect(calls).toEqual([
      ["target", bake.target],
      ["clearColour", 0x3d5a2a, 0],
      ["clear"],
      ["render", bake.scene, bake.camera, false],
      ["target", previous],
      ["clearColour", 0x123456, 0.75],
    ]);
    expect(renderer.info.autoReset).toBe(true);
  });

  it("builds quads that read their tree from the texture, with a camera-facing shader", () => {
    const [index, trees] = [new BufferAttribute(new Uint32Array(30), 1), new DataTexture()];
    const mesh = createImpostorMesh(index, trees, bake);
    expect(mesh.geometry.index).toBe(index);
    // Without normals three.js would shade the quads flat.
    expect(Object.keys(mesh.geometry.attributes)).toEqual(["normal"]);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);
    const { material } = mesh;
    expect(material.map).toBe(bake.target.texture);
    expect(material.alphaTest).toBe(0.5);
    // The renderer makes the varying of the tint for it.
    expect(material.vertexColors).toBe(true);
    const shader = {
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
      uniforms: {} as Record<string, { value: unknown }>,
    };
    material.onBeforeCompile(shader as never, {} as never);
    expect(shader.uniforms.impostorShape?.value).toBe(bake.shapes);
    expect(shader.vertexShader).toContain("uniform vec4 impostorShape[ 3 ];");
    expect(shader.uniforms.treeRows?.value).toBe(trees);
    // 256 trees of five texels in a row, and four corners for each tree.
    expect(shader.vertexShader).toContain(
      "ivec2( gl_VertexID / 4 % 256 * 5 + texel, gl_VertexID / 1024 )",
    );
    expect(shader.vertexShader).toContain("inverse( modelMatrix * batchingMatrix )");
    expect(shader.vertexShader).toContain(
      "vMapUv = ( impostorSlot + impostorCell + treeCorner + 0.5 ) / vec2( 32.0, 32.0 );",
    );
    for (const step of [
      "begin_vertex",
      "beginnormal_vertex",
      "batching_pars_vertex",
      "batching_vertex",
    ])
      expect(shader.vertexShader).not.toContain(`#include <${step}>`);
  });
});
