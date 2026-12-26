// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The far trees in squares of the map (REQ-073). They are one mesh with one quad per tree. A picture
 * draws only the squares in view (src/look/ranges.ts), so a turn of the camera uploads nothing.
 *
 * Each square has a part of the index with room for all of its trees, and the quads of those that are
 * far now stand at its start. A tree that comes or goes writes its own quad and at most the last one
 * of its square. Where a tree stands is a row of a texture that is written only when a vehicle has
 * moved the tree.
 */
import { Box3, DataTexture, FloatType, Uint32BufferAttribute } from "three";
import { bySquare, cellBox, EVERYWHERE } from "../cullSquares";
import { cullRanges, type DrawRange } from "../look/ranges";
import { uploadSlots } from "../uploadSlots";
import { CROWN } from "./cells";
import { createImpostorMesh, TREE_TEXELS, TREES_PER_ROW } from "./impostor";
import type { ImpostorBake } from "./impostor";
import type { TreeInstance } from "./instances";
import type { Slots } from "./slots";

/** The two triangles of a quad: corner 0 is at the lower left, 1 at the right of it, 2 above it. */
const QUAD = [2, 0, 3, 0, 1, 3] as const;
/**
 * A trunk can be pushed out of its square. So many of them have a part of their own that is always
 * drawn; any more stay in their squares.
 */
export const MOST_MOVED = 1000;
/** So far (m) a trunk may slide and still lie in the box of its square, whose margin is larger. */
const SLIDE = 0.5;
/** A part of the index. */
type Part = DrawRange & { count: number };
/** Numbers in the row of a tree. */
const ROW = 4 * TREE_TEXELS;

/** The texture of the trees: the matrix, the tint and the variant of each. */
export function treeTexture(plants: readonly TreeInstance[]): DataTexture {
  const height = Math.ceil(plants.length / TREES_PER_ROW);
  const data = new Float32Array(TREES_PER_ROW * height * ROW);
  plants.forEach(({ matrix, colour, variant }, number) =>
    data.set([...matrix.elements, ...colour, variant], number * ROW),
  );
  const texture = new DataTexture(data, TREES_PER_ROW * TREE_TEXELS, height);
  texture.type = FloatType;
  texture.needsUpdate = true;
  return texture;
}

export function createFarTrees(plants: readonly TreeInstance[], bake: ImpostorBake) {
  const numbers = new Map(plants.map((plant, number) => [plant, number]));
  const numberOf = (plant: TreeInstance) => numbers.get(plant) as number;
  const texture = treeTexture(plants);
  const index = new Uint32BufferAttribute(new Uint32Array(6 * (plants.length + MOST_MOVED)), 1);
  const mesh = createImpostorMesh(index, texture, bake);

  let start = 0;
  /** The part of the index that shows each tree while it is far. */
  const home: Part[] = [];
  const placeOf = (number: number) => {
    const { x, z } = (plants[number] as TreeInstance).centre;
    return [x, z];
  };
  const parts = bySquare(plants.keys(), placeOf).map((square) => {
    const box = new Box3();
    let height = 0;
    for (const number of square) {
      const { centre, matrix } = plants[number] as TreeInstance;
      box.expandByPoint(centre);
      height = Math.max(height, matrix.getMaxScaleOnAxis());
    }
    // With the crowns, also of trees that lean.
    const part: Part = { start, count: 0, box: cellBox(box.expandByScalar(CROWN * height)) };
    for (const number of square) home[number] = part;
    start += 6 * square.length;
    return part;
  });
  const moved: Part = { start, count: 0, box: EVERYWHERE };
  let room = MOST_MOVED;
  cullRanges(mesh, [...parts, moved]);

  /** The place of each tree in the index, in quads; -1 while it is not far. */
  const places = new Int32Array(plants.length).fill(-1);

  function put(number: number, place: number) {
    index.set(
      QUAD.map((corner) => 4 * number + corner),
      6 * place,
    );
    places[number] = place;
    uploadSlots(index, 6 * place, 6);
  }
  function enter(number: number) {
    const to = home[number] as Part;
    put(number, (to.start + to.count) / 6);
    to.count += 6;
  }
  /** The last tree of the square fills the gap. */
  function leave(number: number) {
    const from = home[number] as Part;
    from.count -= 6;
    const last = index.getX(from.start + from.count) >> 2;
    if (last !== number) put(last, places[number] as number);
    places[number] = -1;
  }

  /** Whether a vehicle has pushed the foot of the tree away. A tree that only leans stays in its box. */
  function slid({ centre, matrix }: TreeInstance) {
    const [x, z] = [matrix.elements[12], matrix.elements[14]];
    return matrix.determinant() !== 0 && Math.hypot(x - centre.x, z - centre.z) > SLIDE;
  }

  const slots: Slots = {
    add: (plant) => enter(numberOf(plant)),
    remove: (plant) => leave(numberOf(plant)),
    move(plant) {
      const number = numberOf(plant);
      const far = places[number] !== -1;
      if (home[number] !== moved && slid(plant) && room-- > 0) {
        if (far) leave(number);
        home[number] = moved;
        if (far) enter(number);
      }
      plant.matrix.toArray(texture.image.data as Float32Array, number * ROW);
      texture.addUpdateRange(number * ROW, 16);
      texture.needsUpdate = true;
    },
  };
  return { mesh, slots, texture };
}
