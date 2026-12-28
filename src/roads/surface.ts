// SPDX-License-Identifier: GPL-3.0-or-later
// One road material as one mesh, so one draw call, however many tiles it has (REQ-073). The tiles
// share the buffers of the mesh. A new tile takes a free part and only that part is uploaded.
import { BufferAttribute, BufferGeometry, Mesh, type Material } from "three";
import { cullRanges } from "../look/ranges";
import { uploadSlots } from "../uploadSlots";
import type { RoadBatch } from "./batches";
import type { RoadMaterial } from "./format";
import { ROAD_MATERIALS, type RoadLook } from "./materials";

/** A part of a buffer. */
interface Part {
  start: number;
  count: number;
}

/** The parts of the vertices and of the index that a tile has. */
interface Place {
  batch: RoadBatch;
  vertices: Part;
  values: Part;
}

/**
 * A new buffer has room for this many times the tiles that are there. The first tiles come while the
 * game loads, so a drive never uploads a whole buffer again. The start has little grass and paint;
 * other places have much more (room.real.test.ts).
 */
export const streetRoom = (name: RoadMaterial) => (name === "grass" ? 4 : name === "paint" ? 5 : 3);

/** The start of the first gap with `count` places between the parts, or -1. */
export function findGap(parts: readonly Part[], count: number, room: number): number {
  let start = 0;
  for (const part of parts.toSorted((a, b) => a.start - b.start)) {
    if (part.start - start >= count) return start;
    start = part.start + part.count;
  }
  return room - start >= count ? start : -1;
}

/** The looks that read the offset across the road, or the metres along the pitch. */
const ACROSS: ReadonlySet<RoadLook> = new Set(["asphalt", "mown", "gutter"]);

const sum = (parts: readonly Part[]) => parts.reduce((total, { count }) => total + count, 0);

/** An attribute whose first upload takes all of it; after that only the marked places. */
function attribute(array: Float32Array | Uint32Array, itemSize: number): BufferAttribute {
  const made = new BufferAttribute(array, itemSize);
  made.onUpload(() => {
    made.clearUpdateRanges();
  });
  return made;
}

function buffers(vertices: number, values: number, across: boolean): BufferGeometry {
  const geometry = new BufferGeometry();
  const add = (name: string, size: number) =>
    geometry.setAttribute(name, attribute(new Float32Array(size * vertices), size));
  add("position", 3);
  add("normal", 3);
  add("uv", 2);
  if (across) add("across", 2);
  geometry.setIndex(attribute(new Uint32Array(values), 1));
  return geometry;
}

export interface SurfaceOptions {
  /** Squares beyond this distance in metres are left out. */
  readonly reach: number;
  /** A new buffer has room for this many times the tiles that are there. */
  readonly room: number;
}

export function createSurface(
  name: RoadMaterial,
  material: Material,
  { reach, room: spare }: SurfaceOptions,
) {
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.name = `roads ${name}`;
  mesh.receiveShadow = true;
  // The marks of the tyres and all other see-through things lie over the street (order -1 and up).
  if (material.transparent) mesh.renderOrder = -4 - ROAD_MATERIALS[name].offset;
  // Its squares are tested one by one instead.
  mesh.frustumCulled = false;
  const places = new Map<string, Place>();
  let full = false;

  function write({ batch, vertices, values }: Place): void {
    const { attributes } = mesh.geometry;
    const put = (target: BufferAttribute, source: ArrayLike<number>, { start, count }: Part) => {
      target.array.set(source, start * target.itemSize);
      uploadSlots(target, start, count);
    };
    put(attributes.position as BufferAttribute, batch.positions, vertices);
    put(attributes.normal as BufferAttribute, batch.normals, vertices);
    put(attributes.uv as BufferAttribute, batch.uv, vertices);
    // A tile with paths only has no offset across the road, which reads as 0.
    const across = batch.across ?? new Float32Array(2 * vertices.count);
    if (attributes.across) put(attributes.across as BufferAttribute, across, vertices);
    const index = Uint32Array.from(batch.index, (vertex) => vertex + vertices.start);
    put(mesh.geometry.index as BufferAttribute, index, values);
  }

  /** Makes larger buffers and puts all tiles in again. */
  function grow(): void {
    const all = [...places.values()];
    mesh.geometry.dispose();
    mesh.geometry = buffers(
      spare * sum(all.map(({ vertices }) => vertices)),
      spare * sum(all.map(({ values }) => values)),
      ACROSS.has(ROAD_MATERIALS[name].look),
    );
    const next = { vertices: 0, values: 0 };
    for (const place of all) {
      place.vertices.start = next.vertices;
      place.values.start = next.values;
      next.vertices += place.vertices.count;
      next.values += place.values.count;
      write(place);
    }
  }

  return {
    mesh,
    drop: (key: string) => places.delete(key),
    add(key: string, batch: RoadBatch): void {
      const { attributes, index } = mesh.geometry;
      const part = (list: "vertices" | "values", count: number, room = 0): Part => {
        const taken = [...places.values()].map((other) => other[list]);
        return { start: findGap(taken, count, room), count };
      };
      const place: Place = {
        batch,
        vertices: part("vertices", batch.positions.length / 3, attributes.position?.count),
        values: part("values", batch.index.length, index?.count),
      };
      places.set(key, place);
      full ||= place.vertices.start < 0 || place.values.start < 0;
      if (!full) write(place);
    },
    /** Draws the tiles that are there now; call it after the last change. */
    show(): void {
      if (full) grow();
      full = false;
      const ranges = [...places.values()].flatMap(({ batch, values }) =>
        batch.cells.map(({ start, count, box }) => ({ start: start + values.start, count, box })),
      );
      cullRanges(mesh, ranges, reach);
    },
  };
}
