// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: one draw call for the parts of a model that have one material and do not move against each
 * other. The parts keep their meshes, and the corners of a part are a stretch of the arrays of the
 * joined mesh. So what changes a part, such as a dent, changes the joined mesh too, without a copy. A
 * part that moves on its own, such as a door that hangs loose, draws itself as long as it does.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DetachedBindMode,
  Matrix4,
  Mesh,
  SkinnedMesh,
  type Material,
  type Skeleton,
  type Sphere,
} from "three";

export interface JoinOptions {
  /** The attributes that the shader reads. Each part has them, as numbers of 32 bits. */
  readonly attributes: readonly string[];
  /** A sphere around all parts, however far a dent moves them. */
  readonly bounds: Sphere;
  /**
   * The parts by their numbers, in the order of the drawing. With more than one order the index holds
   * them one after the other, and the draw range chooses.
   */
  readonly orders?: readonly (readonly number[])[];
  /**
   * One bone for each part, if the parts do move against each other. The bones are in no scene: their
   * `matrixWorld` is the place of the part in the frame of the joined mesh.
   */
  readonly skeleton?: Skeleton;
}

/** An index of 16 bits reaches so many corners. */
const MOST_SHORT = 65_536;

/** Sends a stretch of an attribute to the graphics card, once however often it changes before. */
function send(attribute: BufferAttribute, start: number, count: number): void {
  if (!attribute.updateRanges.some((range) => range.start === start))
    attribute.addUpdateRange(start, count);
  attribute.needsUpdate = true;
}

/** Each corner hangs on one bone, that of its part. */
function onBones(
  geometry: BufferGeometry,
  material: Material | Material[],
  pieces: readonly { readonly first: number; readonly count: number }[],
  skeleton: Skeleton,
): Mesh {
  const size = 4 * geometry.getAttribute("position").count;
  const [index, weight] = [new Uint8Array(size), new Uint8Array(size)];
  pieces.forEach(({ first, count }, at) => {
    for (let corner = first; corner < first + count; corner++) {
      index[4 * corner] = at;
      weight[4 * corner] = 1;
    }
  });
  geometry.setAttribute("skinIndex", new BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(weight, 4));
  const mesh = new SkinnedMesh(geometry, material);
  mesh.bindMode = DetachedBindMode;
  mesh.bind(skeleton, new Matrix4());
  mesh.boundingSphere = geometry.boundingSphere;
  // Who frees a model frees its geometries; the texture with the places of the bones goes too.
  geometry.addEventListener("dispose", () => skeleton.dispose());
  return mesh;
}

/**
 * Joins the parts, which stand where the joined mesh stands. Until the first `show` they draw
 * themselves. The first one gives the material.
 */
export function joinParts(
  parts: readonly Mesh[],
  { attributes, bounds, orders = [parts.map((_, at) => at)], skeleton }: JoinOptions,
) {
  const geometry = new BufferGeometry();
  geometry.boundingSphere = bounds;
  let corners = 0;
  const pieces = parts.map((part) => {
    const first = corners;
    const { index } = part.geometry;
    const { count } = part.geometry.getAttribute("position");
    corners += count;
    /** Where the triangles of the part are in the index: once for each order. */
    const starts: number[] = [];
    return {
      part,
      first,
      count,
      own: index?.array,
      length: index?.count ?? count,
      starts,
      drawn: true,
    };
  });
  const shared = attributes.flatMap((name) => {
    const own = parts.map((part) => part.geometry.getAttribute(name) as BufferAttribute);
    const { itemSize } = own[0] as BufferAttribute;
    const all = new BufferAttribute(new Float32Array(corners * itemSize), itemSize);
    geometry.setAttribute(name, all);
    return own.map((attribute, at) => {
      const start = (pieces[at] as (typeof pieces)[number]).first * itemSize;
      const { length } = attribute.array;
      all.array.set(attribute.array, start);
      attribute.array = all.array.subarray(start, start + length);
      return { all, attribute, start, length, seen: attribute.version };
    });
  });
  let end = 0;
  for (const order of orders)
    for (const at of order) {
      const { starts, length } = pieces[at] as (typeof pieces)[number];
      starts.push(end);
      end += length;
    }
  const triangles = corners > MOST_SHORT ? new Uint32Array(end) : new Uint16Array(end);
  const index = new BufferAttribute(triangles, 1);
  geometry.setIndex(index);
  /** Writes the triangles of a part; not drawn, they have three times the same corner and cost nothing. */
  const list = ({ first, own, length, starts }: (typeof pieces)[number], drawn: boolean) => {
    for (const start of starts)
      for (let i = 0; i < length; i++)
        triangles[start + i] = first + (drawn ? (own ? (own[i] as number) : i) : 0);
  };
  for (const piece of pieces) list(piece, true);

  const { material } = parts[0] as Mesh;
  const mesh = skeleton
    ? onBones(geometry, material, pieces, skeleton)
    : new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.visible = false;

  /** Draws the visible parts in one call, but for those that stand apart: they draw themselves. */
  const show = (apart: ReadonlySet<Mesh>): void => {
    mesh.visible = true;
    for (const piece of pieces) {
      const { part, starts, length } = piece;
      const alone = apart.has(part);
      // Layers and not `visible`: that says whether the part is there, and holds for its children.
      part.layers.mask = alone ? mesh.layers.mask : 0;
      const drawn = !alone && part.visible;
      if (drawn === piece.drawn) continue;
      piece.drawn = drawn;
      list(piece, drawn);
      for (const start of starts) send(index, start, length);
    }
    for (const one of shared) {
      if (one.seen === one.attribute.version) continue;
      one.seen = one.attribute.version;
      send(one.all, one.start, one.length);
    }
  };
  return { mesh, show };
}
