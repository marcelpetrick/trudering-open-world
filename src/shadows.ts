// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Sun shadows in two maps (tech.md B18 item 5):
 * - the sun's own map holds the static casters (buildings, low-detail tree stand-ins). It is
 *   cached and redrawn only when the focus has moved more than 12 m;
 * - a second light without brightness holds the car and the walker. Its small pass is redrawn
 *   every frame. A shader patch darkens the sun's light by both maps.
 */
import {
  BufferGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  ShaderChunk,
  Vector3,
  type Object3D,
} from "three";

/** Layer of the car and the walker: seen by the camera, drawn only into the mover map. */
export const MOVER_LAYER = 1;
/** Layer of shadow-only stand-ins (low-detail trees): drawn only into the static map. */
export const STATIC_SHADOW_LAYER = 2;
/** The maps are re-centred when the focus has moved more than this, in metres. */
const REFRESH_DISTANCE = 12;
/** Half the edge of the square that both maps cover, in metres. */
const HALF_SIZE = 100;
/** Direction to the sun: the light sits this far from the centre of the maps. */
const SUN_OFFSET = new Vector3(-85, 145, -55);

/** The sun's shadow lookup in three.js' light loop; the patch goes after its #endif. */
const SUN_SHADOW =
  "directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif\n";
const MOVER_SHADOW = `\t\t#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX == 0 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
\t\tdirectLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;
\t\t#endif
`;

/** Adds the mover map's shadow to the first directional light (the sun) of the light loop. */
export function patchShadowChunk(chunk: string): string {
  if (chunk.split(SUN_SHADOW).length !== 2) {
    throw new Error("lights_fragment_begin has changed: update the mover shadow patch");
  }
  return chunk.replace(SUN_SHADOW, () => SUN_SHADOW + MOVER_SHADOW);
}

/** Patches three.js' shader source once; call it before the first material compiles. */
export function installShadowPatch(): void {
  if (ShaderChunk.lights_fragment_begin.includes(MOVER_SHADOW)) return;
  ShaderChunk.lights_fragment_begin = patchShadowChunk(ShaderChunk.lights_fragment_begin);
}

function sunLight(intensity: number, layer: number) {
  const light = new DirectionalLight(0xffefd7, intensity);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  Object.assign(light.shadow.camera, {
    left: -HALF_SIZE,
    right: HALF_SIZE,
    top: HALF_SIZE,
    bottom: -HALF_SIZE,
    near: 1,
    far: 350,
  });
  light.shadow.camera.layers.set(layer);
  light.shadow.normalBias = 0.3;
  light.shadow.bias = -0.00015;
  return light;
}

/** The sun and the mover light; add `objects` to the scene in this order. */
export function createSun() {
  const sun = sunLight(2.1, 0);
  sun.shadow.camera.layers.enable(STATIC_SHADOW_LAYER);
  sun.shadow.autoUpdate = false;
  const movers = sunLight(0, MOVER_LAYER);
  const centre = new Vector3(Infinity, 0, Infinity);
  return {
    sun,
    movers,
    objects: [sun, sun.target, movers, movers.target],
    /** Re-centres both maps on the focus if it moved more than 12 m; true if it did. */
    follow: (x: number, y: number, z: number): boolean => {
      if (Math.hypot(x - centre.x, z - centre.z) <= REFRESH_DISTANCE) return false;
      centre.set(x, y, z);
      for (const light of [sun, movers]) {
        light.target.position.copy(centre);
        light.position.copy(centre).add(SUN_OFFSET);
      }
      sun.shadow.needsUpdate = true;
      return true;
    },
  };
}

/** Edge of a building shadow cell in metres, as the tree batches. */
const SHADOW_CELL = 200;

/**
 * Copies the triangles of static meshes (non-indexed) into one shadow-only mesh per 200 m
 * cell, in world space. A redraw of the static map then draws only the cells near the focus,
 * while the camera still draws each source mesh in one call.
 */
export function shadowCells(meshes: readonly Mesh[]): Mesh[] {
  const cells = new Map<string, number[]>();
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const position = mesh.geometry.getAttribute("position");
    for (let first = 0; first < position.count; first += 3) {
      corners.forEach((corner, index) =>
        corner.fromBufferAttribute(position, first + index).applyMatrix4(mesh.matrixWorld),
      );
      const [a, b, c] = corners;
      const key = `${Math.floor((a.x + b.x + c.x) / 3 / SHADOW_CELL)},${Math.floor((a.z + b.z + c.z) / 3 / SHADOW_CELL)}`;
      const cell = cells.get(key) ?? [];
      cell.push(...a.toArray(), ...b.toArray(), ...c.toArray());
      cells.set(key, cell);
    }
  }
  const material = new MeshBasicMaterial();
  return [...cells.values()].map((values) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(values, 3));
    geometry.computeBoundingSphere();
    const cell = new Mesh(geometry, material);
    cell.layers.set(STATIC_SHADOW_LAYER);
    cell.castShadow = true;
    return cell;
  });
}

/** Puts every part of a moving model on the mover layer. */
export function markMovers(root: Object3D): void {
  root.traverse((part) => part.layers.set(MOVER_LAYER));
}
