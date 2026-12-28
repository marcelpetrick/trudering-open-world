// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Original low-poly geometry for NPC people. Every model faces +z and stands on y = 0. The cars have
 * their own models (carForms.ts).
 */
import { BufferGeometry, Float32BufferAttribute } from "three";

type Vec3 = readonly [number, number, number];

/**
 * A ring of corners round a limb: its height, half its width and its depth, and its middle. Its front
 * is higher than its middle by the lift. A ring with no width is one point.
 */
type Ring = readonly [y: number, wide: number, deep: number, x?: number, z?: number, lift?: number];

class Builder {
  private readonly positions: number[] = [];
  private readonly limbs: number[] = [];
  private readonly parts: number[] = [];
  private readonly index: number[] = [];

  private corner(x: number, y: number, z: number, limb: number, part: number) {
    this.positions.push(x, y, z);
    this.limbs.push(limb);
    this.parts.push(part);
  }

  /** A flat plate that looks ahead, about its middle, with half its width and its height. */
  plate([x, y, z]: Vec3, [wide, tall]: readonly [number, number], limb: number, part: number) {
    const first = this.limbs.length;
    for (const [side, up] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const)
      this.corner(x + side * wide, y + up * tall, z, limb, part);
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  /** Joins rings from the bottom up. They share their corners, so the light makes the limb round. */
  tube(sides: number, rings: readonly Ring[], limb: number, part: number) {
    let below: number[] = [];
    for (const [y, wide, deep, x = 0, z = 0, lift = 0] of rings) {
      const first = this.limbs.length;
      const ring = Array.from({ length: sides }, (_, i) => first + (wide > 0 ? i : 0));
      for (const corner of new Set(ring)) {
        const turn = (2 * Math.PI * (corner - first + 0.5)) / sides;
        const [across, ahead] = [Math.sin(turn), Math.cos(turn)];
        this.corner(x + wide * across, y + lift * ahead, z + deep * ahead, limb, part);
      }
      below.forEach((a, i) => {
        const next = (i + 1) % sides;
        const [b, c, d] = [below[next], ring[next], ring[i]] as [number, number, number];
        if (a !== b) this.index.push(a, b, c);
        if (c !== d) this.index.push(a, c, d);
      });
      below = ring;
    }
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    // The shader sets the colour of each part.
    const white = this.positions.map(() => 1);
    geometry.setAttribute("color", new Float32BufferAttribute(white, 3));
    geometry.setAttribute("limb", new Float32BufferAttribute(this.limbs, 1));
    geometry.setAttribute("part", new Float32BufferAttribute(this.parts, 1));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/**
 * Which part of a figure swings: legs about the hips, arms about the shoulders. The right arm has an
 * elbow (REQ-088): its forearm swings with it and folds. The left one holds the leash of a dog.
 */
export const LIMB = {
  ...{ body: 0, leftLeg: 1, rightLeg: 2, leftArm: 3, rightArm: 4 },
  rightForearm: 5,
} as const;
/** Which colour a figure vertex takes. */
export const PART = { skin: 0, top: 1, legs: 2, shoes: 3, hair: 4 } as const;
export const HIP_HEIGHT = 0.9;
export const SHOULDER_HEIGHT = 1.4;
export const ELBOW_HEIGHT = 1.1;
/** A folded forearm turns inwards by so many metres for each rad and each metre of its length. */
export const FOLD_INWARDS = 0.215;
/** The arms are so far (m) from the middle, and their hands so high when they hang. */
const ARM_SIDE = 0.245;
const HAND_HEIGHT = 0.78;
/** The sleeves end here, and the hands begin. */
const CUFF_HEIGHT = 0.86;
/** The forearm goes on above the elbow, so that a folded arm has no gap there. */
const OVERLAP = 0.05;
/** The mouth of a figure. */
export const MOUTH: Vec3 = [0, 1.53, 0.08];

/**
 * REQ-088: the right hand in the frame of its person (x to their left, z ahead), for an arm that is
 * raised and an elbow that is folded by these angles (rad). The shader of the people calculates the
 * same (npc/index.ts).
 */
export function handAt(raise: number, fold: number): [number, number, number] {
  const [upper, fore] = [SHOULDER_HEIGHT - ELBOW_HEIGHT, ELBOW_HEIGHT - HAND_HEIGHT];
  return [
    FOLD_INWARDS * fold * fore - ARM_SIDE,
    SHOULDER_HEIGHT - upper * Math.cos(raise) - fore * Math.cos(raise + fold),
    upper * Math.sin(raise) + fore * Math.sin(raise + fold),
  ];
}

/** The sleeve of an arm that hangs: half its width and its depth at a height. */
const sleeve = (y: number, x: number): Ring => [y, 0.012 + 0.032 * y, 0.02 + 0.031 * y, x];

export function createFigureGeometry(): BufferGeometry {
  const builder = new Builder();
  const { body } = LIMB;
  for (const [side, leg, arm] of [
    [1, LIMB.leftLeg, LIMB.leftArm],
    [-1, LIMB.rightLeg, LIMB.rightArm],
  ] as const) {
    const [hip, x] = [side * 0.1, side * ARM_SIDE];
    const trousers: Ring[] = [
      [0.05, 0.052, 0.058, hip],
      [HIP_HEIGHT + 0.02, 0.084, 0.09, hip],
    ];
    builder.tube(6, trousers, leg, PART.legs);
    const shoe: Ring[] = [
      [0, 0.056, 0.115, hip, 0.025],
      [0.08, 0.05, 0.078, hip, 0.01],
    ];
    builder.tube(6, shoe, leg, PART.shoes);
    // The end at the elbow is closed: it shows when the forearm folds.
    const right = arm === LIMB.rightArm;
    const elbow: Ring[] = [[ELBOW_HEIGHT, 0, 0, x], sleeve(ELBOW_HEIGHT + 0.01, x)];
    const shoulder: Ring[] = [
      [1.405, 0.044, 0.053, side * 0.232],
      [1.42, 0, 0, side * 0.222],
    ];
    const upper = [...(right ? elbow : [sleeve(CUFF_HEIGHT, x)]), sleeve(1.36, x), ...shoulder];
    builder.tube(6, upper, arm, PART.top);
    const hand = right ? LIMB.rightForearm : arm;
    const palm: Ring[] = [
      [HAND_HEIGHT, 0, 0, x],
      [HAND_HEIGHT + 0.04, 0.03, 0.042, x],
      [CUFF_HEIGHT + 0.02, 0.024, 0.032, x],
    ];
    builder.tube(4, palm, hand, PART.skin);
    builder.plate([side * 0.032, 1.606, 0.106], [0.011, 0.014], body, PART.shoes);
  }
  const top = ELBOW_HEIGHT + OVERLAP;
  const forearm: Ring[] = [
    sleeve(CUFF_HEIGHT, -ARM_SIDE),
    sleeve(top - 0.01, -ARM_SIDE),
    [top, 0, 0, -ARM_SIDE],
  ];
  builder.tube(6, forearm, LIMB.rightForearm, PART.top);
  const jacket: Ring[] = [
    [0.86, 0.205, 0.142],
    [1.33, 0.222, 0.128],
    [1.425, 0.215, 0.098],
    [1.48, 0.07, 0.07, 0, -0.005],
  ];
  builder.tube(8, jacket, body, PART.top);
  const head: Ring[] = [
    [1.42, 0.056, 0.06, 0, -0.01],
    [1.51, 0.064, 0.075, 0, -0.004],
    [1.555, 0.092, 0.105],
    [1.675, 0.1, 0.104],
  ];
  builder.tube(8, head, body, PART.skin);
  const hair: Ring[] = [
    [1.62, 0.115, 0.124, 0, -0.005, 0.045],
    [1.712, 0.1, 0.107, 0, -0.008],
    [1.75, 0, 0, 0, -0.01],
  ];
  builder.tube(8, hair, body, PART.hair);
  return builder.geometry();
}
