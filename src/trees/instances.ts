// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { fraction } from "./random";
import { BUSH_VARIANT, pickVariant } from "./variants";

export interface TreeRecord {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly kind: 0 | 1;
  /** Index into treeVariants when the species is known; otherwise height and seed decide. */
  readonly variant?: number;
}

type BushRecord = Omit<TreeRecord, "kind" | "variant"> & { readonly kind: "bush" };
export type PlantRecord = TreeRecord | BushRecord;

function positionSeed(x: number, z: number) {
  return Math.imul(Math.round(x * 100), 0x85ebca6b) ^ Math.round(z * 100);
}

/** Scatter undergrowth beside sampled trees where the canopy fits on clear ground. */
export function createBushRecords(
  trees: readonly TreeRecord[],
  hasRoom: (x: number, z: number, radius: number) => boolean,
): BushRecord[] {
  const bushes: BushRecord[] = [];
  for (const tree of trees) {
    const seed = positionSeed(tree.x, tree.z);
    if (fraction(seed, 7) >= (tree.kind === 0 ? 0.08 : 0.36)) continue;
    const angle = fraction(seed, 8) * Math.PI * 2;
    const offset = 2.8 + 3 * fraction(seed, 9);
    const x = tree.x + offset * Math.cos(angle);
    const z = tree.z + offset * Math.sin(angle);
    const height = 0.85 + 0.65 * fraction(seed, 10);
    if (hasRoom(x, z, height)) bushes.push({ kind: "bush", x, z, height });
  }
  return bushes;
}

export type HeightAt = (x: number, z: number) => number;

export interface TreeInstance {
  /** Index into treeVariants. */
  variant: number;
  matrix: Matrix4;
  colour: Color;
  /** Middle of the tree, for the level-of-detail distance. */
  centre: Vector3;
}

/** How a plant is drawn: its variant, its width in metres per unit of width, its turn and lean. */
export function plantShape(record: PlantRecord) {
  const { x, z, height } = record;
  const seed = positionSeed(x, z);
  return {
    seed,
    variant:
      record.kind === "bush"
        ? BUSH_VARIANT
        : (record.variant ?? pickVariant(record.kind, height, fraction(seed, 6))),
    yaw: fraction(seed, 1) * Math.PI * 2,
    width: height * (0.88 + 0.24 * fraction(seed, 2)),
    lean: ((0.4 + 2.2 * fraction(seed, 3)) * Math.PI) / 180,
  };
}

export function createTreeInstances(
  records: readonly PlantRecord[],
  heightAt: HeightAt,
): TreeInstance[] {
  const position = new Vector3();
  const orientation = new Quaternion();
  const scale = new Vector3();
  const angles = new Euler(0, 0, 0, "YXZ");

  return records.map((record) => {
    const { x, z, height } = record;
    const { seed, variant, yaw, width, lean } = plantShape(record);
    orientation.setFromEuler(angles.set(lean, yaw, 0));
    const ground = heightAt(x, z);
    position.set(x, ground, z);
    scale.set(width, height, width);

    return {
      variant,
      matrix: new Matrix4().compose(position, orientation, scale),
      // A pale tint shifts the atlas colours a little per tree.
      colour: new Color().setHSL(
        0.16 + 0.18 * fraction(seed, 4),
        0.25,
        0.82 + 0.16 * fraction(seed, 5),
      ),
      centre: new Vector3(x, ground + height / 2, z),
    };
  });
}
