// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: reads the file with the houses: a binary glTF file with one mesh, as the pipeline writes
 * it, whose lists are all packed with meshoptimizer. The loader of three.js reads every kind of glTF
 * file, but takes 56 kB of the start code, and the game has no other glTF file.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { inTurns } from "../guard/steps";

/** What the game needs of the list at the start of the file; the numbers are places in its lists. */
interface HouseList {
  readonly meshes: readonly [
    {
      readonly primitives: readonly {
        readonly attributes: Readonly<Record<string, number>>;
        readonly indices: number;
        readonly material: number;
      }[];
    },
  ];
  readonly materials: readonly { readonly name: string }[];
  readonly accessors: readonly {
    readonly bufferView: number;
    readonly componentType: keyof typeof ARRAYS;
    readonly type: keyof typeof SIZES;
    readonly normalized?: boolean;
  }[];
  readonly bufferViews: readonly {
    readonly extensions: { readonly EXT_meshopt_compression: Packed };
  }[];
}

interface Packed {
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly byteStride: number;
  readonly count: number;
  readonly mode: string;
  readonly filter?: string;
}

/** The kinds of numbers and the values per vertex, by their names in glTF. */
const ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** The names of three.js; every other attribute keeps its own in small letters. */
const NAMES: Readonly<Record<string, string>> = { TEXCOORD_0: "uv", COLOR_0: "color" };

/** "glTF" as a number, and the bytes of the two headers before the list. */
const MAGIC = 0x46546c67;
const HEADERS = 20;
/** The header of the packed data behind the list. */
const HEADER = 8;

/** The parts of the houses as meshes at the origin, each with the name of its material. */
export async function readHouses(file: ArrayBuffer): Promise<Group> {
  const head = new DataView(file);
  if (file.byteLength < HEADERS || head.getUint32(0, true) !== MAGIC)
    throw new Error("This is no file with houses.");
  const start = HEADERS + head.getUint32(12, true);
  const { meshes, materials, accessors, bufferViews } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(file, HEADERS, start - HEADERS)),
  ) as HouseList;
  await MeshoptDecoder.ready;

  function read(place: number): BufferAttribute {
    const { bufferView, componentType, type, normalized } = accessors[
      place
    ] as HouseList["accessors"][number];
    const { byteOffset, byteLength, byteStride, count, mode, filter } = (
      bufferViews[bufferView] as HouseList["bufferViews"][number]
    ).extensions.EXT_meshopt_compression;
    const values = new Uint8Array(count * byteStride);
    const packed = new Uint8Array(file, start + HEADER + byteOffset, byteLength);
    MeshoptDecoder.decodeGltfBuffer(values, count, byteStride, packed, mode, filter);
    return new BufferAttribute(new ARRAYS[componentType](values.buffer), SIZES[type], normalized);
  }

  const looks = materials.map(({ name }) => new MeshStandardMaterial({ name }));
  function* parts() {
    const houses = new Group();
    for (const { attributes, indices, material } of meshes[0].primitives) {
      const geometry = new BufferGeometry();
      for (const [name, place] of Object.entries(attributes))
        geometry.setAttribute(NAMES[name] ?? name.toLowerCase(), read(place));
      geometry.setIndex(read(indices));
      houses.add(new Mesh(geometry, looks[material]));
      yield;
    }
    return houses;
  }
  return inTurns(parts());
}
