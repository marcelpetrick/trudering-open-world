// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-076: draws the wounds of the trees, all of them in one mesh with one draw call. Every wound is
 * kept, and the MOST_WOUNDS nearest ones are drawn. Each lies on the trunk of the level of detail
 * that shows the tree, and moves with the tree when it leans, falls and is cleared away. This code
 * loads in idle time (index.ts); the empty mesh is there before (woundMesh.ts).
 */
import { Color, Vector3, type BufferAttribute, type Matrix4 } from "three";
import { nearest } from "../look/eyes";
import type { TrunkRings } from "./geometry";
import type { TreeInstance } from "./instances";
import { lodLevel } from "./lod";
import type { TreeVariant } from "./variants";
import { MOST_WOUNDS, SPLINTERS_FROM, type WoundMesh, type Wounds } from "./woundMesh";
import { woundShape, type WoundShape } from "./woundShape";
import { drawFibres } from "./woundTexture";

/** The mean of the bark in the leaf atlases (linear), so the torn bark has the tone of the trunk. */
const BARK_TONE = 0.55;

interface Drawn {
  readonly hurt: Wounds;
  readonly instance: TreeInstance;
  /** The matrix of the tree as it stood. */
  readonly stood: Matrix4;
  /** The shapes at the level of detail that is drawn; none while it is not drawn. */
  shapes: readonly WoundShape[];
  level: number | undefined;
  /** The first of its corners in the mesh. */
  corner: number;
}

export interface WoundTrees {
  /** The tree of a row and its matrix before it moved. */
  readonly tree: (index: number) => { readonly instance: TreeInstance; readonly stood: Matrix4 };
  readonly variants: readonly TreeVariant[];
  /** The drawn trunk of a variant at a level of detail (0 to 2). */
  readonly trunk: (variant: number, level: number) => TrunkRings;
}

export function createWounds(mesh: WoundMesh, { tree, variants, trunk }: WoundTrees) {
  const { geometry, material } = mesh;
  drawFibres(material.map);
  const [position, normal, colour, uv] = ["position", "normal", "color", "uv"].map(
    (name) => geometry.getAttribute(name) as BufferAttribute,
  ) as [BufferAttribute, BufferAttribute, BufferAttribute, BufferAttribute];
  const index = geometry.index as BufferAttribute;

  const hurt = new Map<number, Drawn>();
  let drawn: readonly Drawn[] = [];
  /** True when the choice of the trees is old. */
  let unsorted = false;
  /** The drawn trees that have moved since the last picture. */
  const movers = new Set<Drawn>();

  /** The colour of the bark of a tree, as its trunk shows it. */
  const barkOf = ({ variant, colour: tint }: TreeInstance) =>
    new Color(...(variants[variant] as TreeVariant).bark).multiply(tint).multiplyScalar(BARK_TONE);

  function shape(one: Drawn, level: number) {
    const { instance, stood, hurt: record } = one;
    const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
    stood.extractBasis(x, y, z);
    const [width, height] = [x.length(), y.length()];
    const rings = trunk(instance.variant, level);
    const bark = barkOf(instance);
    one.level = level;
    one.shapes = record.wounds.map((wound, i) => {
      const [sx, sz] = wound.side;
      // From the world into the frame of the tree, which has a turn and a small lean of its own.
      const [a, b] = [(sx * x.x + sz * x.z) / width, (sx * z.x + sz * z.z) / width];
      const side = [a / Math.hypot(a, b), b / Math.hypot(a, b)] as const;
      const seed = record.tree * 31 + i;
      const splintered = record.damage >= SPLINTERS_FROM;
      return woundShape({
        rings,
        width,
        height,
        wound: { ...wound, side },
        splintered,
        bark,
        seed,
      });
    });
  }

  /** Chooses the trees with the nearest wounds, and shapes those that are new or changed level. */
  function sort(eyes: readonly Vector3[]) {
    let room = MOST_WOUNDS;
    const near = [...hurt.values()]
      .map((one) => ({
        one,
        distance: nearest(eyes, (eye) => eye.distanceTo(one.instance.centre)),
      }))
      .filter(({ distance }) => lodLevel(distance) < 3)
      .sort((a, b) => a.distance - b.distance);
    const next: Drawn[] = [];
    let changed = false;
    for (const { one, distance } of near) {
      if (one.hurt.wounds.length > room) continue;
      room -= one.hurt.wounds.length;
      const level = lodLevel(distance);
      if (one.level !== level) {
        shape(one, level);
        changed = true;
      }
      next.push(one);
    }
    for (const one of drawn) {
      if (next.includes(one)) continue;
      one.shapes = [];
      one.level = undefined;
      changed = true;
    }
    drawn = next;
    return changed;
  }

  const place = new Vector3();
  const axes = [new Vector3(), new Vector3(), new Vector3()] as const;
  /** Writes the wounds of one tree where the tree is now. Returns how many corners they have. */
  function stand({ instance: { matrix }, stood, shapes, corner: first }: Drawn): number {
    stood.extractBasis(...axes);
    const [width, height] = [axes[0].length(), axes[1].length()];
    matrix.extractBasis(...axes);
    for (const axis of axes) axis.normalize();
    const [ax, ay, az] = axes;
    let corner = first;
    for (const { positions, normals } of shapes) {
      for (let i = 0; i < positions.length; i += 3, corner++) {
        const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]] as Triple;
        place.set(x / width, y / height, z / width).applyMatrix4(matrix);
        position.setXYZ(corner, place.x, place.y, place.z);
        const [nx, ny, nz] = [normals[i], normals[i + 1], normals[i + 2]] as Triple;
        place.set(0, 0, 0).addScaledVector(ax, nx).addScaledVector(ay, ny).addScaledVector(az, nz);
        normal.setXYZ(corner, place.x, place.y, place.z);
      }
    }
    return corner - first;
  }

  /** Writes all the chosen wounds into the mesh. */
  function fill() {
    let [corners, indices] = [0, 0];
    for (const one of drawn) {
      one.corner = corners;
      stand(one);
      for (const { positions, colours, uvs, indices: faces } of one.shapes) {
        colour.array.set(colours, 3 * corners);
        uv.array.set(uvs, 2 * corners);
        faces.forEach((face, i) => index.setX(indices + i, corners + face));
        corners += positions.length / 3;
        indices += faces.length;
      }
    }
    for (const changed of [position, normal, colour, uv, index]) changed.clearUpdateRanges();
    for (const changed of [position, normal, colour, uv]) upload(changed, 0, corners);
    upload(index, 0, indices);
    geometry.setDrawRange(0, indices);
    mesh.visible = indices > 0;
  }

  return {
    /** A tree got a wound or a larger one. One that is cleared away already needs no place. */
    set(record: Wounds) {
      const now = tree(record.tree);
      if (now.instance.matrix.determinant() === 0) return;
      hurt.set(record.tree, {
        ...{ hurt: record, ...now },
        ...{ shapes: [], level: undefined, corner: 0 },
      });
      unsorted = true;
    },
    /** A tree has moved. */
    moved(row: number) {
      const one = hurt.get(row);
      if (!one) return;
      if (one.instance.matrix.determinant() === 0) {
        // The trunk was cleared away and never comes back: its place is free for another wound.
        hurt.delete(row);
        unsorted = true;
      } else if (drawn.includes(one)) movers.add(one);
    },
    /** Before each picture; `travelled` is true when a camera has moved to a new place in `eyes`. */
    update(eyes: readonly Vector3[], travelled: boolean) {
      if ((unsorted || (travelled && hurt.size > 0)) && sort(eyes)) fill();
      else {
        for (const one of movers) {
          const corners = stand(one);
          upload(position, one.corner, corners);
          upload(normal, one.corner, corners);
        }
      }
      unsorted = false;
      movers.clear();
    },
  };
}

type Triple = [number, number, number];

/** Only what was written goes to the graphics card. */
function upload(attribute: BufferAttribute, first: number, count: number) {
  attribute.addUpdateRange(first * attribute.itemSize, count * attribute.itemSize);
  attribute.needsUpdate = count > 0;
}
