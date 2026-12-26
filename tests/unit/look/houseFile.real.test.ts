// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the small reader of the houses gives what the loader of three.js gives, bit for bit.
import { type BufferAttribute, type Material, type Mesh, type Object3D } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { readHouses } from "../../../src/look/houseFile";
import { worldFile } from "../worldFile";

const shipped = worldFile("buildings.glb.gz");

/** The meshes with their arrays as bytes, which compare fast. */
function meshesOf(scene: Object3D) {
  scene.updateMatrixWorld(true);
  const found: Mesh[] = [];
  scene.traverse((one) => {
    if ("isMesh" in one) found.push(one as Mesh);
  });
  return found.map(({ geometry, material, matrixWorld }) => {
    const bytes = ({ array, itemSize, normalized }: BufferAttribute) => ({
      ...{ kind: array.constructor.name, itemSize, normalized },
      data: Buffer.from(array.buffer, array.byteOffset, array.byteLength),
    });
    const { index } = geometry;
    return {
      name: (material as Material).name,
      place: matrixWorld.toArray(),
      index: index && bytes(index),
      attributes: Object.fromEntries(
        Object.entries(geometry.attributes)
          .map(([name, attribute]) => [name, bytes(attribute as BufferAttribute)] as const)
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    };
  });
}

describe("readHouses (REQ-073)", () => {
  it("reads the shipped houses exactly as the loader of three.js does", async () => {
    const { scene } = await new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(shipped, "");
    const [own, theirs] = [meshesOf(await readHouses(shipped)), meshesOf(scene)];
    expect(own.map(({ name }) => name)).toEqual(theirs.map(({ name }) => name));
    expect(new Set(own.map(({ name }) => name))).toEqual(new Set(["Walls", "Roofs", "Plinths"]));
    own.forEach((mesh, i) => {
      const other = theirs[i] as (typeof theirs)[number];
      expect(mesh.place).toEqual(other.place);
      expect(Object.keys(mesh.attributes)).toEqual(Object.keys(other.attributes));
      for (const [name, wanted] of Object.entries({ ...other.attributes, index: other.index })) {
        const got = name === "index" ? mesh.index : mesh.attributes[name];
        const { data, ...kind } = wanted as NonNullable<typeof wanted>;
        expect({ ...got, data: undefined }, name).toEqual({ ...kind, data: undefined });
        expect(got?.data.equals(data), `the values of ${name} in part ${i}`).toBe(true);
      }
    });
  }, 60_000);

  it("refuses a file that is not a binary glTF file, or whose houses are broken", async () => {
    await expect(
      readHouses(new TextEncoder().encode("<!doctype html> <p>").buffer),
    ).rejects.toThrow("This is no file with houses.");
    await expect(readHouses(new ArrayBuffer(4))).rejects.toThrow("This is no file with houses.");
    const broken = shipped.slice(0);
    const view = new DataView(broken);
    // The first packed part begins after the two headers and the list.
    new Uint8Array(broken).fill(0, 28 + view.getUint32(12, true), 128 + view.getUint32(12, true));
    await expect(readHouses(broken)).rejects.toThrow("Malformed buffer data");
  });
});
