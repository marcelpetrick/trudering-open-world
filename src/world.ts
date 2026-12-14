// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createTerrain, type TerrainGrid } from "./terrain";

interface Manifest {
  extent: number;
  terrain: TerrainGrid;
  spawn: { player: [number, number, number, number] };
  files: Record<"terrain" | "ground" | "buildings" | "trees" | "collision", string>;
}

async function fetchFile(url: URL) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status}).`);
  return response;
}

function prepareBuildings(scene: Group) {
  const plaster = new MeshStandardMaterial({ color: 0xe9e3d6, roughness: 1 });
  const roof = new MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  scene.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    if (part.geometry.index) {
      const indexed = part.geometry;
      part.geometry = indexed.toNonIndexed();
      indexed.dispose();
    }
    part.geometry.computeVertexNormals();
    part.material = part.geometry.hasAttribute("color") ? roof : plaster;
    part.castShadow = true;
    part.receiveShadow = true;
  });
}

function paintGeometry(geometry: BufferGeometry, color: Color) {
  const count = geometry.getAttribute("position").count;
  const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let vertex = 0; vertex < count; vertex++) {
    colors.setXYZ(vertex, color.r, color.g, color.b);
  }
  geometry.setAttribute("color", colors);
  return geometry;
}

function createTrees(bytes: ArrayBuffer, heightAt: (x: number, z: number) => number) {
  const stride = 8;
  if (bytes.byteLength % stride !== 0) throw new Error("Tree data has a partial record.");
  const data = new DataView(bytes);
  const counts: [number, number] = [0, 0];
  for (let offset = 0; offset < data.byteLength; offset += stride) {
    const kind = data.getUint8(offset + 6);
    if (kind !== 0 && kind !== 1) throw new Error(`Unknown tree kind ${kind}.`);
    counts[kind]++;
  }

  const cone = new ConeGeometry(0.23, 1, 7).translate(0, 0.5, 0);
  const crown = new SphereGeometry(1, 7, 5).scale(0.33, 0.36, 0.33).translate(0, 0.64, 0);
  const trunk = new CylinderGeometry(0.025, 0.045, 0.55, 5).translate(0, 0.275, 0);
  const broadleaf = mergeGeometries([
    paintGeometry(crown, new Color(0x577848)),
    paintGeometry(trunk, new Color(0x6a5240)),
  ]);
  const trees: [InstancedMesh, InstancedMesh] = [
    new InstancedMesh(
      cone,
      new MeshStandardMaterial({ color: 0x34563d, flatShading: true }),
      counts[0],
    ),
    new InstancedMesh(
      broadleaf,
      new MeshStandardMaterial({ vertexColors: true, flatShading: true }),
      counts[1],
    ),
  ];
  const next: [number, number] = [0, 0];
  const pose = new Object3D();
  for (let offset = 0; offset < data.byteLength; offset += stride) {
    const x = data.getInt16(offset, true) / 10;
    const z = data.getInt16(offset + 2, true) / 10;
    const height = data.getUint16(offset + 4, true) / 100;
    const kind = data.getUint8(offset + 6) === 0 ? 0 : 1;
    pose.position.set(x, heightAt(x, z), z);
    pose.scale.setScalar(height);
    pose.rotation.y = offset * 0.3;
    pose.updateMatrix();
    trees[kind].setMatrixAt(next[kind]++, pose.matrix);
  }
  for (const mesh of trees) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  return trees;
}

export async function loadWorld() {
  const manifestUrl = new URL(
    `${import.meta.env.BASE_URL}world/turnerschule/manifest.json`,
    document.baseURI,
  );
  const manifest: Manifest = await (await fetchFile(manifestUrl)).json();
  const url = (file: keyof Manifest["files"]) => new URL(manifest.files[file], manifestUrl);
  const buffer = async (file: keyof Manifest["files"]) =>
    (await fetchFile(url(file))).arrayBuffer();
  const [heightBytes, ground, buildings, treeBytes] = await Promise.all([
    buffer("terrain"),
    new TextureLoader().loadAsync(url("ground").href),
    new GLTFLoader().loadAsync(url("buildings").href),
    buffer("trees"),
    // The fly camera has no collision response; load the asset with the rest of the slice.
    buffer("collision"),
  ]);

  ground.colorSpace = SRGBColorSpace;
  ground.anisotropy = 4;
  const terrain = createTerrain(manifest.terrain, heightBytes, ground, manifest.extent);
  prepareBuildings(buildings.scene);
  const group = new Group();
  group.add(terrain.mesh, buildings.scene, ...createTrees(treeBytes, terrain.heightAt));
  return { group, spawn: manifest.spawn.player, schoolY: terrain.heightAt(0, 0) };
}
