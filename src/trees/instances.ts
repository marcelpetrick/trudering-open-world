// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { TreeArchetype } from "./geometry";

export interface TreeRecord {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly kind: 0 | 1;
}

export type HeightAt = (x: number, z: number) => number;

interface TreeInstance {
  archetype: TreeArchetype;
  matrix: Matrix4;
  colour: Color;
}

function fraction(seed: number, channel: number): number {
  let bits = seed ^ Math.imul(channel, 0x9e3779b9);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 0x100000000;
}

export function createTreeInstances(
  records: readonly TreeRecord[],
  heightAt: HeightAt,
): TreeInstance[] {
  const position = new Vector3();
  const orientation = new Quaternion();
  const scale = new Vector3();
  const angles = new Euler(0, 0, 0, "YXZ");

  return records.map(({ x, z, height, kind }) => {
    const seed = Math.imul(Math.round(x * 100), 0x85ebca6b) ^ Math.round(z * 100);
    const yaw = fraction(seed, 1) * Math.PI * 2;
    const width = height * (0.88 + 0.24 * fraction(seed, 2));
    const lean = ((0.4 + 2.2 * fraction(seed, 3)) * Math.PI) / 180;
    orientation.setFromEuler(angles.set(lean, yaw, 0));
    position.set(x, heightAt(x, z), z);
    scale.set(width, height, width);

    return {
      archetype: kind === 1 ? "broadleaf" : height > 25 ? "pine" : "spruce",
      matrix: new Matrix4().compose(position, orientation, scale),
      // A near-white tint shifts foliage hue and lightness around its baked palette.
      colour: new Color().setHSL(
        0.13 + 0.32 * fraction(seed, 4),
        0.34,
        0.85 + 0.14 * fraction(seed, 5),
      ),
    };
  });
}
