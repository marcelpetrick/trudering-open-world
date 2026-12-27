// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071, CR-15: the figure under the parachute, and the landing on both feet.
import { describe, expect, it } from "vitest";
import { createCharacter, poseCharacter } from "../../../src/character";
import { ANKLE_HEIGHT } from "../../../src/character/dimensions";
import { gaitPose, spawnGait } from "../../../src/character/gait";
import { createFigurePose, type FigurePose } from "../../../src/character/pose";
import { canopyAt, hangingBody, LANDING, RIM } from "../../../src/plane/canopy";
import { hangingPose, landingPose } from "../../../src/plane/landingPose";
import { measureJoints } from "../character/joints";

/** The walker at rest: the pose before and after the landing. */
const base = gaitPose(spawnGait(), 0);
const hanging = (lean: number, height: number) =>
  hangingPose(base, lean, height, createFigurePose());
const landing = (at: number) => landingPose(base, at, createFigurePose());
const character = createCharacter();
function joints(pose: FigurePose) {
  poseCharacter(character, pose);
  character.group.updateMatrixWorld(true);
  return measureJoints(character);
}
const degrees = (angle: number) => (angle * 180) / Math.PI;
/** Every number of a pose in one list. */
const numbers = (pose: FigurePose) =>
  [pose.pelvis, pose.spine, pose.chest, pose.head, ...pose.arms, ...pose.feet].flatMap((part) =>
    Object.values(part as unknown as Record<string, number>),
  );
const farthest = (a: FigurePose, b: FigurePose) => {
  const other = numbers(b);
  return Math.max(...numbers(a).map((value, i) => Math.abs(value - (other[i] as number))));
};

describe("REQ-071 CR-15 hanging under the parachute", () => {
  it("holds the lines over the shoulders, with the knees a little bent", () => {
    const { knee } = joints(hanging(0, 20));
    for (const angle of knee) {
      expect(degrees(angle)).toBeGreaterThan(20);
      expect(degrees(angle)).toBeLessThan(45);
    }
    for (const i of [0, 1] as const) {
      const hand = character.rig.arms[i].hand;
      const at = hand.getWorldPosition(character.group.position.clone());
      expect(at.y).toBeGreaterThan(1.55);
      expect(Math.sign(at.x)).toBe(i === 0 ? 1 : -1);
    }
  });

  it("leans to the right with a positive lean, to the left with a negative one", () => {
    const right = hanging(0.2, 20);
    const left = hanging(-0.2, 20);
    // The right side is -x. The body tips around the feet, as the canopy does.
    expect(right.pelvis.roll).toBeCloseTo(0.2, 9);
    expect(right.pelvis.x).toBeCloseTo(-Math.sin(0.2) * hanging(0, 20).pelvis.y, 9);
    expect(left.pelvis.x).toBeCloseTo(-right.pelvis.x, 9);
    expect(right.feet[0].y).toBeGreaterThan(right.feet[1].y);
    expect(hangingBody(0.2, 20)).toEqual({ lean: 0.2, back: 0 });
  });

  it("puts the feet 0.15 m ahead below 2 m, and is upright when they touch", () => {
    expect(hanging(0, 2)).toEqual(hanging(0, 60));
    expect(hanging(0, 1.9)).not.toEqual(hanging(0, 60));
    const touch = hanging(0.2, 0);
    expect(touch).toEqual(hanging(0, 0));
    expect(touch.feet).toEqual(base.feet);
    expect(touch.pelvis.z).toBeCloseTo(base.pelvis.z - 0.15, 9);
    const body = hangingBody(0.2, 0);
    expect([Math.abs(body.lean), body.back]).toEqual([0, 0.15]);
  });

  it("never puts a toe into the ground on the way down", () => {
    for (let height = 3; height >= 0; height -= 0.05) {
      for (const lean of [-0.2, 0, 0.2]) {
        const { toeTip } = joints(hanging(lean, height));
        expect(Math.min(...toeTip) + height, `${height}`).toBeGreaterThan(-0.005);
      }
    }
  });
});

describe("REQ-071 CR-15 the landing", () => {
  it("begins as the figure hangs and ends as the walker stands", () => {
    expect(landing(0)).toEqual(hanging(0, 0));
    expect(farthest(landing(LANDING.walks), base)).toBe(0);
    expect(farthest(landing(5), base)).toBe(0);
    expect(farthest(landing(LANDING.rises + 0.1), base)).toBeGreaterThan(0.1);
  });

  it("bends the knees to about 100° in 0.16 s, holds, and straightens up", () => {
    expect(landing(LANDING.bent).pelvis.y).toBeCloseTo(0.62, 1);
    expect(base.pelvis.y - landing(LANDING.bent).pelvis.y).toBeCloseTo(0.32, 9);
    expect(landing(LANDING.bent).chest.pitch).toBeCloseTo(0.25, 9);
    for (const angle of joints(landing(LANDING.bent)).knee) {
      expect(degrees(angle)).toBeGreaterThan(94);
      expect(degrees(angle)).toBeLessThan(108);
    }
    expect(landing(LANDING.rises).pelvis).toEqual(landing(LANDING.bent).pelvis);
    const heights = Array.from({ length: 55 }, (_, i) => landing(i / 60).pelvis.y);
    const lowest = heights.indexOf(Math.min(...heights));
    // Down once and up once.
    heights.slice(1).forEach((y, i) => {
      if (i < lowest) expect(y).toBeLessThanOrEqual(heights[i] as number);
      if (i >= 16) expect(y).toBeGreaterThanOrEqual(heights[i] as number);
    });
  });

  it("keeps both feet flat on their places", () => {
    for (let at = 0; at <= 1; at += 1 / 60) {
      const pose = landing(at);
      pose.feet.forEach((foot, i) => {
        const own = base.feet[i] as (typeof base.feet)[0];
        expect(foot.x).toBeCloseTo(own.x, 12);
        expect(foot.y).toBeCloseTo(own.y, 12);
        expect(foot.z).toBeCloseTo(own.z, 12);
        expect(foot.pitch).toBeCloseTo(own.pitch, 12);
      });
      // The legs reach them: the ankles of the skeleton are there, and no toe is in the ground.
      expect(Math.min(...joints(pose).toeTip), `${at}`).toBeGreaterThan(-0.005);
      for (const i of [0, 1] as const) {
        const ankle = character.rig.legs[i].foot;
        const { y } = ankle.getWorldPosition(character.group.position.clone());
        expect(y, `${at}`).toBeCloseTo(ANKLE_HEIGHT, 2);
      }
    }
  });

  it("takes the arms down without a jump in any part of the body", () => {
    expect(landing(LANDING.rises).arms[0].pitch).toBeLessThan(1.2);
    for (let at = 0; at < 1; at += 1 / 60) {
      expect(farthest(landing(at), landing(at + 1 / 60)), `${at}`).toBeLessThan(0.35);
    }
  });
});

describe("REQ-071 CR-15 the canopy after the landing", () => {
  it("goes down beside the figure and lies flat after 0.9 s", () => {
    expect(canopyAt(0)).toEqual({ aside: 0, back: 0.15, drop: 0, tall: 1, wide: 1 });
    const down = canopyAt(LANDING.walks);
    expect(down.aside).toBeCloseTo(2.1, 9);
    expect(down.back).toBeCloseTo(0, 9);
    expect(down.drop).toBeCloseTo(2.48, 9);
    expect(down.tall).toBeCloseTo(0.08, 9);
    expect(down.wide).toBeCloseTo(1.25, 9);
    expect(canopyAt(LANDING.folds)).toEqual(down);
  });

  it("is off the figure before its rim is as low as the head", () => {
    let lowest = Infinity;
    for (let at = 0; at <= 1; at += 1 / 60) {
      joints(landing(at));
      const { y } = character.rig.head.getWorldPosition(character.group.position.clone());
      const { aside, drop, wide } = canopyAt(at);
      // The top of the head is 0.2 m above its joint; the open canopy has a radius of 1.3 m.
      if (RIM - drop > y + 0.2) continue;
      expect(aside - 1.3 * wide, `${at}`).toBeGreaterThan(0.25);
      lowest = Math.min(lowest, at);
    }
    expect(lowest).toBeLessThan(0.5);
  });

  it("shrinks to nothing from 2.5 to 2.9 s", () => {
    const half = canopyAt((LANDING.folds + LANDING.gone) / 2);
    expect(half.wide).toBeCloseTo(0.625, 9);
    expect(half.tall).toBeCloseTo(0.04, 9);
    expect(canopyAt(LANDING.gone).wide).toBe(0);
    expect(canopyAt(9).tall).toBe(0);
  });
});
