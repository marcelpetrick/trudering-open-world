// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Far trees as impostors: one camera-facing quad per tree that shows a pre-rendered view.
 * The views are baked once, at the first frame that shows impostors, into one atlas: each
 * variant has a slot of 8 x 8 views over the upper half of the view sphere
 * (hemi-octahedral layout), so trees seen from the fly camera above still look round.
 *
 * The bake draws every variant once as 64 instances: each instance turns the tree so that
 * its view direction faces the orthographic camera, inside the atlas cell of that view.
 */
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  SRGBColorSpace,
  Scene,
  Sphere,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import type { BufferAttribute, Camera, DataTexture, Material, Texture } from "three";
import { plainBatching } from "../look/plainBatching";

/** Views per axis of a variant's slot. */
export const FRAMES = 8;
const SLOTS_X = 4;
const SLOTS_Y = 4;
/** Pixels per view: a median tree at 250 m is about 55 px tall at 1080p. */
const FRAME_PIXELS = 64;
/** Background colour of the atlas (transparent): a leaf green, so mipmaps do not darken edges. */
const BLEED = new Color(0x3d5a2a);

/** The view direction (unit, upper half) at the centre of frame (i, j). */
export function frameDirection(i: number, j: number): Vector3 {
  const u = ((i + 0.5) / FRAMES) * 2 - 1;
  const v = ((j + 0.5) / FRAMES) * 2 - 1;
  const x = (u + v) / 2;
  const z = (u - v) / 2;
  return new Vector3(x, 1 - Math.abs(x) - Math.abs(z), z).normalize();
}

/** The frame (i, j) that shows a view direction; views from below use the horizon. */
export function frameOf(direction: Vector3): [number, number] {
  const y = Math.max(direction.y, 0);
  const sum = Math.abs(direction.x) + y + Math.abs(direction.z);
  const x = direction.x / sum;
  const z = direction.z / sum;
  const cell = (value: number) =>
    Math.min(Math.max(Math.floor((value * 0.5 + 0.5) * FRAMES), 0), FRAMES - 1);
  return [cell(x + z), cell(x - z)];
}

/** The level right axis and the up axis of the picture seen along a view direction. */
export function frameBasis(direction: Vector3) {
  const right = new Vector3(direction.z, 0, 0 - direction.x).normalize();
  const up = new Vector3().crossVectors(direction, right);
  return { right, up };
}

export interface ImpostorBake {
  scene: Scene;
  camera: OrthographicCamera;
  target: WebGLRenderTarget;
  /** Per variant: the centre (xyz) and radius (w) of its bounding sphere, in tree units. */
  shapes: Vector4[];
}

/** The parts of the renderer the bake uses (WebGLRenderer). */
export interface BakeRenderer {
  info: { autoReset: boolean };
  getRenderTarget(): WebGLRenderTarget | null;
  setRenderTarget(target: WebGLRenderTarget | null): void;
  getClearColor(target: Color): Color;
  getClearAlpha(): number;
  setClearColor(colour: Color, alpha: number): void;
  clear(): void;
  render(scene: Scene, camera: Camera): void;
  initTexture(texture: Texture): void;
}

/** The bake scene: geometries[slot] drawn with materials[slot], 64 views each. */
export function createImpostorBake(
  geometries: readonly BufferGeometry[],
  materials: readonly Material[],
): ImpostorBake {
  const scene = new Scene();
  const shapes = geometries.map((geometry, slot) => {
    geometry.computeBoundingSphere();
    const { center, radius } = geometry.boundingSphere as Sphere;
    const mesh = new InstancedMesh(geometry, materials[slot], FRAMES * FRAMES);
    mesh.frustumCulled = false;
    const toOrigin = new Matrix4().makeTranslation(-center.x, -center.y, -center.z);
    const fit = new Matrix4().makeScale(0.5 / radius, 0.5 / radius, 0.5 / radius);
    for (let k = 0; k < FRAMES * FRAMES; k++) {
      const [i, j] = [k % FRAMES, Math.floor(k / FRAMES)];
      const direction = frameDirection(i, j);
      const { right, up } = frameBasis(direction);
      const turn = new Matrix4().makeBasis(right, up, direction).transpose();
      const cell = new Matrix4().makeTranslation(
        (slot % SLOTS_X) * FRAMES + i + 0.5,
        Math.floor(slot / SLOTS_X) * FRAMES + j + 0.5,
        0,
      );
      mesh.setMatrixAt(k, cell.multiply(fit).multiply(turn).multiply(toOrigin));
    }
    scene.add(mesh);
    return new Vector4(center.x, center.y, center.z, radius);
  });
  const camera = new OrthographicCamera(0, SLOTS_X * FRAMES, SLOTS_Y * FRAMES, 0, 0.5, 3.5);
  camera.position.z = 2;
  camera.updateMatrixWorld();
  const target = new WebGLRenderTarget(
    SLOTS_X * FRAMES * FRAME_PIXELS,
    SLOTS_Y * FRAMES * FRAME_PIXELS,
    {
      generateMipmaps: true,
      colorSpace: SRGBColorSpace,
    },
  );
  return { scene, camera, target, shapes };
}

/** Renders the atlas once. The bake's draw calls count towards the current frame. */
export function bakeImpostors(renderer: BakeRenderer, bake: ImpostorBake): void {
  const previous = renderer.getRenderTarget();
  const colour = renderer.getClearColor(new Color());
  const alpha = renderer.getClearAlpha();
  const autoReset = renderer.info.autoReset;
  renderer.info.autoReset = false;
  renderer.setRenderTarget(bake.target);
  renderer.setClearColor(BLEED, 0);
  renderer.clear();
  renderer.render(bake.scene, bake.camera);
  renderer.setRenderTarget(previous);
  renderer.setClearColor(colour, alpha);
  renderer.info.autoReset = autoReset;
}

/** Texels of a tree in the texture of the far trees: four for its matrix, one for tint and variant. */
export const TREE_TEXELS = 5;
/** Trees in one row of that texture. Every graphics card takes a texture of this width. */
export const TREES_PER_ROW = 256;

/** A number as a GLSL float literal. */
const glsl = (value: number) => value.toFixed(1);

/** Reads the tree of a vertex. No buffer holds the four corners of a tree: they are its numbers. */
const TREE_READER = `
uniform highp sampler2D treeRows;
vec4 treeAt( int texel ) {
  return texelFetch( treeRows, ivec2( gl_VertexID / 4 % ${TREES_PER_ROW} * ${TREE_TEXELS} + texel, gl_VertexID / ${4 * TREES_PER_ROW} ), 0 );
}
`;
/** Each tree has its own matrix in place of the one that plainBatching gives to all parts of a mesh. */
const TREE_PLACE = `
  mat4 batchingMatrix = mat4( treeAt( 0 ), treeAt( 1 ), treeAt( 2 ), treeAt( 3 ) );
  vec4 treeLook = treeAt( 4 );
  vColor = vec4( treeLook.rgb, 1.0 );
  vec2 treeCorner = vec2( gl_VertexID & 1, gl_VertexID >> 1 & 1 ) - 0.5;
`;

/**
 * Turns the quad towards the camera and picks the nearest baked view. The lookup repeats
 * frameOf, frameDirection and frameBasis; the sizes come from the same constants.
 */
const IMPOSTOR_NORMAL = `
  vec4 impostor = impostorShape[ int( treeLook.a ) ];
  vec3 impostorEye = ( inverse( modelMatrix * batchingMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz - impostor.xyz;
  impostorEye.y = max( impostorEye.y, 0.0 );
  vec3 impostorView = impostorEye / ( abs( impostorEye.x ) + impostorEye.y + abs( impostorEye.z ) + 1e-6 );
  vec2 impostorCell = clamp( floor( ( vec2( impostorView.x + impostorView.z, impostorView.x - impostorView.z ) * 0.5 + 0.5 ) * ${glsl(FRAMES)} ), 0.0, ${glsl(FRAMES - 1)} );
  vec2 impostorOct = ( impostorCell + 0.5 ) / ${glsl(FRAMES / 2)} - 1.0;
  vec2 impostorFlat = vec2( impostorOct.x + impostorOct.y, impostorOct.x - impostorOct.y ) * 0.5;
  vec3 impostorDirection = normalize( vec3( impostorFlat.x, 1.0 - abs( impostorFlat.x ) - abs( impostorFlat.y ), impostorFlat.y ) );
  vec3 impostorRight = normalize( vec3( impostorDirection.z, 0.0, - impostorDirection.x ) );
  vec3 impostorUp = cross( impostorDirection, impostorRight );
  vec2 impostorSlot = vec2( mod( treeLook.a, ${glsl(SLOTS_X)} ), floor( treeLook.a / ${glsl(SLOTS_X)} ) ) * ${glsl(FRAMES)};
  vMapUv = ( impostorSlot + impostorCell + treeCorner + 0.5 ) / vec2( ${glsl(SLOTS_X * FRAMES)}, ${glsl(SLOTS_Y * FRAMES)} );
  vec3 treePlace = impostorRight * treeCorner.x + impostorUp * treeCorner.y;
  // A rounded normal over the quad, so the far crown is lit like the near ones.
  vec3 objectNormal = normalize( impostorDirection + 1.6 * treePlace );
`;
const IMPOSTOR_POSITION = `
  vec3 transformed = impostor.xyz + treePlace * 2.0 * impostor.w;
`;

/**
 * One quad per tree. `index` holds four times the number of a tree plus the corner, and `trees` a
 * row per number (farTrees.ts). The variant of a tree is its slot in the atlas.
 */
export function createImpostorMesh(index: BufferAttribute, trees: DataTexture, bake: ImpostorBake) {
  const geometry = new BufferGeometry().setIndex(index);
  // The shader makes its own normals and never reads this one; without it three.js shades flat.
  geometry.setAttribute("normal", new Float32BufferAttribute([0, 1, 0], 3));
  const material = new MeshStandardMaterial({
    map: bake.target.texture,
    alphaTest: 0.5,
    alphaToCoverage: true,
    roughness: 0.9,
    // The tint of each tree.
    vertexColors: true,
  });
  material.onBeforeCompile = (shader) => {
    plainBatching(shader);
    shader.uniforms.impostorShape = { value: bake.shapes };
    shader.uniforms.treeRows = { value: trees };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform vec4 impostorShape[ ${bake.shapes.length} ];${TREE_READER}`,
      )
      .replace("mat4 batchingMatrix = mat4( 1.0 );", TREE_PLACE)
      .replace("#include <beginnormal_vertex>", IMPOSTOR_NORMAL)
      .replace("#include <begin_vertex>", IMPOSTOR_POSITION);
  };
  const mesh = new Mesh(geometry, material);
  mesh.name = "impostors";
  mesh.frustumCulled = false;
  return mesh;
}
