// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-076: draws the wounds of the trees, all of them in one mesh with one draw call. Every wound is
 * kept, and the MOST_WOUNDS nearest ones are drawn. Each lies on the trunk of the level of detail
 * that shows the tree, and moves with the tree when it leans, falls and is cleared away. This code
 * loads with the first hit (index.ts); the empty mesh is there before (woundMesh.ts).
 */
import { Color, Vector3, type BufferAttribute, type Matrix4 } from "three";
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
  /** True when the choice of the trees, or only their places, are old. */
  let unsorted = false;
  let moved = false;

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
  function sort(eye: Vector3) {
    let room = MOST_WOUNDS;
    const near = [...hurt.values()]
      .map((one) => ({ one, distance: eye.distanceTo(one.instance.centre) }))
      .filter(({ distance }) => lodLevel(distance) < 3)
      .sort((a, b) => a.distance - b.distance);
    const next: Drawn[] = [];
    let changed = false;
    for (const { one, distance } of near) {
      room -= one.hurt.wounds.length;
      if (room < 0) break;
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
  /** Writes the chosen wounds into the mesh, at the places where their trees are now. */
  function fill() {
    let [corners, indices] = [0, 0];
    const axes = [new Vector3(), new Vector3(), new Vector3()] as const;
    for (const { instance, stood, shapes } of drawn) {
      const { matrix } = instance;
      // A tree that was cleared away has no size.
      if (matrix.determinant() === 0) continue;
      stood.extractBasis(...axes);
      const [width, height] = [axes[0].length(), axes[1].length()];
      matrix.extractBasis(...axes);
      for (const axis of axes) axis.normalize();
      const [ax, ay, az] = axes;
      for (const { positions, normals, colours, uvs, indices: faces } of shapes) {
        for (let i = 0; i < positions.length; i += 3) {
          const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]] as Triple;
          place.set(x / width, y / height, z / width).applyMatrix4(matrix);
          position.setXYZ(corners + i / 3, place.x, place.y, place.z);
          const [nx, ny, nz] = [normals[i], normals[i + 1], normals[i + 2]] as Triple;
          place
            .set(0, 0, 0)
            .addScaledVector(ax, nx)
            .addScaledVector(ay, ny)
            .addScaledVector(az, nz);
          normal.setXYZ(corners + i / 3, place.x, place.y, place.z);
        }
        colour.array.set(colours, 3 * corners);
        uv.array.set(uvs, 2 * corners);
        faces.forEach((face, i) => index.setX(indices + i, corners + face));
        corners += positions.length / 3;
        indices += faces.length;
      }
    }
    for (const changed of [position, normal, colour, uv]) upload(changed, corners);
    upload(index, indices);
    geometry.setDrawRange(0, indices);
    mesh.visible = indices > 0;
  }

  return {
    /** A tree got a wound or a larger one. */
    set(record: Wounds) {
      hurt.set(record.tree, { hurt: record, ...tree(record.tree), shapes: [], level: undefined });
      unsorted = true;
    },
    /** A tree has moved. */
    moved(row: number) {
      const one = hurt.get(row);
      if (one && drawn.includes(one)) moved = true;
    },
    /** Before each picture; `travelled` is true when the camera has moved to a new place `eye`. */
    update(eye: Vector3, travelled: boolean) {
      const changed = (unsorted || (travelled && hurt.size > 0)) && sort(eye);
      if (changed || moved) fill();
      unsorted = moved = false;
    },
  };
}

type Triple = [number, number, number];

/** Only what is drawn goes to the graphics card. */
function upload(attribute: BufferAttribute, count: number) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = count > 0;
}
