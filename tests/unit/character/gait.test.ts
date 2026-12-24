// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-025, REQ-043, owner 2026-12-15: "the walking animation is ugly". Planted feet, cadence, blends and breathing.
import { describe, expect, it } from "vitest";
import {
  RUN,
  WALK,
  cycleLength,
  gaitStyle,
  runTarget,
  standingSpot,
  stanceFoot,
} from "../../../src/character/gait";
import { Vector3 } from "three";
import { createCharacter, poseCharacter } from "../../../src/character";
import { BALL_AHEAD, HEEL_BACK } from "../../../src/character/rig";
import {
  RUN_SPEED,
  STEP,
  WALK_SPEED,
  blendWalker,
  type WalkerState,
} from "../../../src/game/walker";
import {
  GROUND,
  IDLE,
  RUN_KEYS,
  WALK_KEYS,
  ankle,
  cadence,
  contacts,
  placeFigure,
  simulate,
  sole,
  worstSlide,
  type Sample,
} from "./simulate";
import { measureJoints, toeTip } from "./joints";

const walking = simulate([{ input: WALK_KEYS, seconds: 6 }]);
const running = simulate([{ input: RUN_KEYS, seconds: 6 }]);

describe("planted feet (target: under 3 cm of slide per step)", () => {
  it("keeps every heel and ball contact within 3 cm while walking straight", () => {
    const slide = worstSlide(walking.samples, 1);
    console.log(`walk 1.4 m/s: worst slide ${(slide * 1000).toFixed(2)} mm`);
    expect(slide).toBeLessThan(0.03);
  });
  it("keeps every contact within 3 cm while running straight", () => {
    const slide = worstSlide(running.samples, 1);
    console.log(`run 4 m/s: worst slide ${(slide * 1000).toFixed(2)} mm`);
    expect(slide).toBeLessThan(0.03);
  });
  it("plants the feet while walking in a circle (camera turning at 1 rad/s)", () => {
    const { samples } = simulate([{ input: WALK_KEYS, seconds: 8, yaw: (t) => t }]);
    const slide = worstSlide(samples, 1);
    console.log(`walk in a circle: worst slide ${(slide * 1000).toFixed(2)} mm`);
    expect(slide).toBeLessThan(0.03);
  });
  it("plants the feet through a 90° turn while running", () => {
    const { samples } = simulate([
      { input: RUN_KEYS, seconds: 3 },
      { input: RUN_KEYS, seconds: 3, yaw: Math.PI / 2 },
    ]);
    const slide = worstSlide(samples, 1);
    console.log(`run with a 90° turn: worst slide ${(slide * 1000).toFixed(2)} mm`);
    expect(slide).toBeLessThan(0.03);
  });
  it("keeps contacts within 3 cm through start, walk to run, run to walk and stop", () => {
    const { samples } = simulate([
      { input: IDLE, seconds: 0.5 },
      { input: WALK_KEYS, seconds: 2 },
      { input: RUN_KEYS, seconds: 2 },
      { input: WALK_KEYS, seconds: 2 },
      { input: IDLE, seconds: 1.5 },
    ]);
    const slide = worstSlide(samples, 0);
    console.log(`transitions: worst slide ${(slide * 1000).toFixed(2)} mm`);
    expect(slide).toBeLessThan(0.03);
  });
  it("lands each foot where its swing ends: the ankle moves under 1 cm along the ground in the touchdown step", () => {
    const figure = createCharacter();
    const ankle = (state: WalkerState, i: 0 | 1) => {
      placeFigure(figure, state);
      return figure.rig.legs[i].foot.getWorldPosition(new Vector3());
    };
    for (const { samples } of [walking, running]) {
      let landings = 0;
      for (let k = 1; k < samples.length; k++) {
        const before = samples[k - 1]?.state as WalkerState;
        const after = samples[k]?.state as WalkerState;
        for (const i of [0, 1] as const) {
          if (Math.floor(after.stride.phase + i / 2) === Math.floor(before.stride.phase + i / 2)) {
            continue;
          }
          landings += 1;
          // A jump would be one step of travel: 2.3 cm walking, 6.7 cm running. The drop onto
          // the ground is the foot strike itself and is not counted.
          const from = ankle(before, i);
          const to = ankle(after, i);
          expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeLessThan(0.01);
        }
      }
      expect(landings).toBeGreaterThan(8);
    }
  });
  it("keeps the feet planted when drawn halfway between two 60 Hz steps", () => {
    const figure = createCharacter();
    const drawn: Sample[] = [];
    walking.samples.slice(1).forEach((sample, k) => {
      const previous = walking.samples[k]?.state as WalkerState;
      const between = blendWalker(previous, sample.state, 0.5);
      figure.group.position.set(between.x, between.y, between.z);
      figure.group.rotation.y = between.heading;
      poseCharacter(figure, between.pose);
      figure.group.updateMatrixWorld(true);
      drawn.push({
        time: sample.time,
        state: sample.state,
        ankle: [ankle(figure, 0), ankle(figure, 1)],
        heel: [sole(figure, 0, -HEEL_BACK), sole(figure, 1, -HEEL_BACK)],
        ball: [sole(figure, 0, BALL_AHEAD), sole(figure, 1, BALL_AHEAD)],
        toe: [toeTip(figure, 0), toeTip(figure, 1)],
        joints: measureJoints(figure),
      });
    });
    const slide = worstSlide(drawn, 1);
    console.log(`walk drawn between steps: worst slide ${(slide * 1000).toFixed(2)} mm`);
    expect(slide).toBeLessThan(0.03);
  });
  it("really stands on the ground: one foot down at all times while walking", () => {
    for (const sample of walking.samples.filter(({ time }) => time > 1)) {
      const down = [0, 1].some((i) => {
        const side = i as 0 | 1;
        return sample.heel[side].y <= GROUND || sample.ball[side].y <= GROUND;
      });
      expect(down).toBe(true);
    }
  });
  it("has flight phases while running, with both feet in the air", () => {
    const flying = running.samples.filter(
      ({ time, heel, ball }) =>
        time > 1 && [heel[0], heel[1], ball[0], ball[1]].every((point) => point.y > GROUND),
    );
    expect(flying.length / running.samples.filter(({ time }) => time > 1).length).toBeGreaterThan(
      0.2,
    );
  });
  it("never sinks a sole point into the ground, also while fading from standing to running", () => {
    for (const sample of [...walking.samples, ...running.samples]) {
      for (const point of [...sample.heel, ...sample.ball]) expect(point.y).toBeGreaterThan(-1e-9);
    }
  });
});

describe("cadence and stride length by speed", () => {
  it("walks at 1.7 to 2.1 steps per second at 1.4 m/s", () => {
    const steps = cadence(walking.samples, 1, 6);
    console.log(`walk cadence ${steps.toFixed(2)} steps/s`);
    expect(steps).toBeGreaterThanOrEqual(1.7);
    expect(steps).toBeLessThanOrEqual(2.1);
  });
  it("runs at 2.5 to 3.2 steps per second at 4 m/s", () => {
    const steps = cadence(running.samples, 1, 6);
    console.log(`run cadence ${steps.toFixed(2)} steps/s`);
    expect(steps).toBeGreaterThanOrEqual(2.5);
    expect(steps).toBeLessThanOrEqual(3.2);
  });
  it("tunes the walk and the run for the walker's speeds", () => {
    expect([WALK.speed, RUN.speed]).toEqual([WALK_SPEED, RUN_SPEED]);
    expect(cycleLength(WALK_SPEED, 0)).toBe(1.5);
    expect(cycleLength(RUN_SPEED, 1)).toBe(2.86);
    expect(cycleLength(0, 0)).toBeCloseTo(0.825, 10);
    expect(cycleLength(0.7, 0)).toBeCloseTo(1.5 * 0.775, 10);
    expect(cycleLength(10, 0)).toBe(1.5);
  });
  it("weights running by speed with a smooth step", () => {
    expect(runTarget(0)).toBe(0);
    expect(runTarget(WALK_SPEED)).toBe(0);
    expect(runTarget((WALK_SPEED + RUN_SPEED) / 2)).toBeCloseTo(0.5, 10);
    expect(runTarget(RUN_SPEED)).toBe(1);
    expect(runTarget(9)).toBe(1);
  });
  it("blends every style number between walk and run", () => {
    expect(gaitStyle(0)).toEqual(WALK);
    expect(gaitStyle(1)).toEqual(RUN);
    expect(gaitStyle(0.5).duty).toBeCloseTo((WALK.duty + RUN.duty) / 2, 10);
  });
});

describe("stanceFoot", () => {
  const anchor = { x: 0.1, z: 0.2, yaw: 0 };
  it("rolls onto the heel, stands flat, then lifts the heel over the ball", () => {
    const touch = stanceFoot(anchor, 0, WALK);
    expect(touch.pitch).toBeCloseTo(WALK.heelStrike, 10);
    const flat = stanceFoot(anchor, 0.4, WALK);
    expect(flat).toEqual({ x: 0.1, y: 0.08, z: 0.2, pitch: 0, yaw: 0, toe: 0 });
    const off = stanceFoot(anchor, 1, WALK);
    expect(off.pitch).toBeCloseTo(-WALK.toeOff, 10);
    // The toes bend up at the ball as far as the heel lifts, so they stay flat on the ground.
    expect(off.toe).toBeCloseTo(WALK.toeOff, 10);
    expect(off.y).toBeGreaterThan(0.12);
    expect(off.z).toBeGreaterThan(0.2);
  });
});

describe("blending idle, walk and run", () => {
  const start = simulate([
    { input: IDLE, seconds: 1 },
    { input: WALK_KEYS, seconds: 1 },
    { input: RUN_KEYS, seconds: 2 },
    { input: IDLE, seconds: 2 },
  ]);
  const at = (time: number) => {
    const sample = start.samples.find((s) => s.time >= time - 1e-9);
    if (!sample) throw new Error(`no sample at ${time}`);
    return sample.state.stride;
  };
  it("stands still at first, with no walk weight", () => {
    expect(at(0.5).move).toBe(0);
    expect(at(0.5).run).toBe(0);
  });
  it("fades into walking within 0.25 s plus the start-up of the walker", () => {
    const moving = start.samples.find((s) => s.time > 1 && s.state.stride.moving);
    if (!moving) throw new Error("never moving");
    const full = start.samples.find((s) => s.time > moving.time && s.state.stride.move === 1);
    if (!full) throw new Error("never fully moving");
    expect(full.time - moving.time).toBeLessThanOrEqual(0.25 + 2 * STEP);
    expect(at(1.9).run).toBe(0);
  });
  it("fades into running and back to idle", () => {
    expect(at(3.9).run).toBe(1);
    expect(at(3.9).move).toBe(1);
    expect(at(6).move).toBe(0);
    expect(at(6).moving).toBe(false);
  });
  it("ends a stop with both feet on their standing spots, then stops stepping", () => {
    const last = start.samples.at(-1)?.state.stride;
    const earlier = start.samples.at(-31)?.state.stride;
    if (!last || !earlier) throw new Error("too few samples");
    expect(last.phase).toBe(earlier.phase);
    for (const i of [0, 1] as const) {
      const spot = standingSpot(i);
      expect(Math.hypot(last.feet[i].x - spot.x, last.feet[i].z - spot.z)).toBeLessThan(0.03);
    }
  });
  it("stands the left foot a little ahead, both turned out", () => {
    expect(standingSpot(0)).toEqual({ x: 0.11, z: 0.03, yaw: 0.12 });
    expect(standingSpot(1)).toEqual({ x: -0.11, z: -0.03, yaw: -0.12 });
  });
  it("lets the feet settle on the ground when standing", () => {
    const resting = contacts(start.samples, "heel", 0, 5.5);
    expect(resting).toHaveLength(1);
    expect(resting[0]?.slide).toBeCloseTo(0, 9);
  });
});
