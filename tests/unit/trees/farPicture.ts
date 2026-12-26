// SPDX-License-Identifier: GPL-3.0-or-later
/** What a picture shows of the far trees (REQ-073): reads the squares and the data as the card does. */
import { InstancedMesh, OrthographicCamera, ShaderLib } from "three";
import type { BatchedMesh, BufferAttribute, Camera, DataTexture, Material, Mesh } from "three";

/** Sees the whole map from above. */
const overview = new OrthographicCamera(-5000, 5000, 5000, -5000, 0, 10_000);
overview.position.set(0, 5000, 0);
overview.lookAt(0, 0, 0);

interface Batch {
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _multiDrawCount: number;
}

/** The texture with the rows of the trees, as the shader gets it. */
export function treeRows(mesh: Mesh): DataTexture {
  const shader = {
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: "",
    uniforms: {} as Record<string, unknown>,
  };
  (mesh.material as Material).onBeforeCompile(shader as never, {} as never);
  return (shader.uniforms.treeRows as { value: DataTexture }).value;
}

/** Changes whenever something of the mesh has to go to the graphics card. */
export const uploadMarks = (mesh: Mesh) =>
  mesh instanceof InstancedMesh
    ? mesh.instanceMatrix.version
    : (mesh.geometry.index as BufferAttribute).version + treeRows(mesh).version;

/** Each far tree that `camera` draws: its number, its matrix, its tint and its variant. */
export function farTrees(mesh: Mesh, camera: Camera = overview) {
  camera.updateMatrixWorld();
  mesh.onBeforeRender(
    ...([undefined, undefined, camera] as unknown as Parameters<BatchedMesh["onBeforeRender"]>),
  );
  const { _multiDrawStarts, _multiDrawCounts, _multiDrawCount } = mesh as unknown as Batch;
  const index = mesh.geometry.index?.array as Uint32Array;
  const rows = treeRows(mesh).image.data as Float32Array;
  const trees = [];
  for (let range = 0; range < _multiDrawCount; range++) {
    const start = (_multiDrawStarts[range] as number) / index.BYTES_PER_ELEMENT;
    for (let at = start; at < start + (_multiDrawCounts[range] as number); at += 6) {
      const number = Math.floor((index[at] as number) / 4);
      const corners = [...index.subarray(at, at + 6)].map((vertex) => vertex - 4 * number);
      if (corners.join() !== "2,0,3,0,1,3") throw new Error(`No quad at ${at}: ${corners.join()}`);
      const row = [...rows.subarray(20 * number, 20 * number + 20)];
      trees.push({ number, matrix: row.slice(0, 16), tint: row.slice(16, 19), variant: row[19] });
    }
  }
  return trees;
}
