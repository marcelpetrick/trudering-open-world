// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-043 (owner 2026-12-20): the player's figure walks and runs like a real person. The limits
// come from published human gait data for adults at 1.4 m/s and 4 m/s (typical values; see
// docs/tech.md, "Player figure and gait"), not from what the code produces.
import { describe, expect, it } from "vitest";
import { STEP, type MoveInput, type WalkerWorld } from "../../../src/game/walker";
import { HEEL_BACK } from "../../../src/character/rig";
import type { Joints } from "./joints";
import { IDLE, RUN_KEYS, WALK_KEYS, simulate, type Leg, type Sample } from "./simulate";

const DEG = Math.PI / 180;
const walking = simulate([{ input: WALK_KEYS, seconds: 6 }]).samples;
const running = simulate([{ input: RUN_KEYS, seconds: 6 }]).samples;
const standing = simulate([{ input: IDLE, seconds: 12 }]).samples;
const steady = (samples: Sample[], from = 2) => samples.filter(({ time }) => time > from);
const range = (values: number[]) => Math.max(...values) - Math.min(...values);
const both = <T>(f: (i: 0 | 1) => T) => [f(0), f(1)];
/** A sole point counts as on the ground below this height (m). */
const GROUND = 0.002;
const down = (s: Sample, i: 0 | 1) => s.heel[i].y <= GROUND || s.ball[i].y <= GROUND;

/** Samples in the middle of each whole ground contact of foot i (mid-stance). */
function midStance(samples: Sample[], i: 0 | 1) {
  const found: Sample[] = [];
  let run: Sample[] = [];
  // A contact that is already going on at the first sample is cut off: it is skipped.
  let whole = !down(samples[0] as Sample, i);
  for (const s of samples) {
    if (down(s, i)) run.push(s);
    else if (run.length > 0) {
      if (whole) found.push(run[Math.floor(run.length / 2)] as Sample);
      run = [];
      whole = true;
    }
  }
  return found;
}

describe("REQ-043 contact pattern", () => {
  it("walks with both feet on the ground 16 to 28 % of the time (double support)", () => {
    const share =
      steady(walking).filter((s) => down(s, 0) && down(s, 1)).length / steady(walking).length;
    console.log(`walk double support ${(share * 100).toFixed(1)} %`);
    expect(share).toBeGreaterThanOrEqual(0.16);
    expect(share).toBeLessThanOrEqual(0.28);
  });
  it("runs with a flight phase and never with both feet down", () => {
    const flight = steady(running).filter((s) => !down(s, 0) && !down(s, 1)).length;
    const doubleDown = steady(running).filter((s) => down(s, 0) && down(s, 1)).length;
    console.log(`run flight ${((flight / steady(running).length) * 100).toFixed(1)} %`);
    expect(flight / steady(running).length).toBeGreaterThanOrEqual(0.2);
    expect(doubleDown).toBe(0);
  });
  it("never pushes a toe tip into the ground, walking, running or standing", () => {
    for (const samples of [walking, running, standing]) {
      const lowest = Math.min(...samples.flatMap((s) => [s.toe[0].y, s.toe[1].y]));
      console.log(`lowest toe tip ${(lowest * 1000).toFixed(1)} mm`);
      expect(lowest).toBeGreaterThanOrEqual(-0.002);
    }
  });
  it("keeps the toes flat on the ground while the heel lifts (toe bends at the ball)", () => {
    const lifted = steady(walking).filter((s) => s.heel[0].y > 0.03 && s.ball[0].y <= GROUND);
    expect(lifted.length).toBeGreaterThan(5);
    for (const s of lifted) expect(s.toe[0].y).toBeLessThan(0.006);
  });
});

describe("REQ-043 joint angles on every phase", () => {
  it("bends the knee 50 to 75° in the walking swing and keeps it at most 20° at mid-stance", () => {
    const swing = Math.max(...steady(walking).flatMap((s) => s.joints.knee));
    const stance = both((i) => midStance(steady(walking), i).map((s) => s.joints.knee[i])).flat();
    console.log(
      `walk knee: swing max ${(swing / DEG).toFixed(0)}°, mid-stance max ${(Math.max(...stance) / DEG).toFixed(0)}°`,
    );
    expect(swing).toBeGreaterThanOrEqual(50 * DEG);
    expect(swing).toBeLessThanOrEqual(75 * DEG);
    expect(Math.max(...stance)).toBeLessThanOrEqual(20 * DEG);
  });
  it("kicks the heel up in the run: knee at least 100° in the swing, 30 to 55° at mid-stance", () => {
    const swing = Math.max(...steady(running).flatMap((s) => s.joints.knee));
    const stance = both((i) => midStance(steady(running), i).map((s) => s.joints.knee[i])).flat();
    console.log(
      `run knee: swing max ${(swing / DEG).toFixed(0)}°, mid-stance ${(Math.min(...stance) / DEG).toFixed(0)}° to ${(Math.max(...stance) / DEG).toFixed(0)}°`,
    );
    expect(swing).toBeGreaterThanOrEqual(100 * DEG);
    expect(swing).toBeLessThanOrEqual(140 * DEG);
    expect(Math.min(...stance)).toBeGreaterThanOrEqual(30 * DEG);
    expect(Math.max(...stance)).toBeLessThanOrEqual(55 * DEG);
  });
  it("swings the thigh from 10 to 25° behind to 20 to 35° ahead when walking", () => {
    const hips = steady(walking).flatMap((s) => s.joints.hip);
    console.log(
      `walk thigh ${(Math.min(...hips) / DEG).toFixed(0)}° to ${(Math.max(...hips) / DEG).toFixed(0)}°`,
    );
    expect(Math.min(...hips)).toBeLessThanOrEqual(-10 * DEG);
    expect(Math.min(...hips)).toBeGreaterThanOrEqual(-25 * DEG);
    expect(Math.max(...hips)).toBeGreaterThanOrEqual(20 * DEG);
    expect(Math.max(...hips)).toBeLessThanOrEqual(35 * DEG);
  });
  it("never over-straightens or over-bends a knee or an elbow, in any gait or change of gait", () => {
    const changes = simulate([
      { input: IDLE, seconds: 0.5 },
      { input: WALK_KEYS, seconds: 1.5 },
      { input: RUN_KEYS, seconds: 1.5 },
      { input: RUN_KEYS, seconds: 1, yaw: Math.PI / 2 },
      { input: WALK_KEYS, seconds: 1 },
      { input: IDLE, seconds: 1.5 },
    ]).samples;
    for (const s of [...walking, ...running, ...standing, ...changes]) {
      for (const i of [0, 1] as const) {
        expect(s.joints.knee[i]).toBeGreaterThanOrEqual(0);
        expect(s.joints.knee[i]).toBeLessThanOrEqual(140 * DEG);
        expect(s.joints.elbow[i]).toBeGreaterThanOrEqual(5 * DEG);
        expect(s.joints.elbow[i]).toBeLessThanOrEqual(130 * DEG);
      }
    }
  });
  it("keeps the walking elbows loose (10 to 50°) and bends the running elbows 70 to 110°", () => {
    const walk = steady(walking).flatMap((s) => s.joints.elbow);
    const run = steady(running).flatMap((s) => s.joints.elbow);
    console.log(
      `elbows: walk ${(Math.min(...walk) / DEG).toFixed(0)}° to ${(Math.max(...walk) / DEG).toFixed(0)}°, run ${(Math.min(...run) / DEG).toFixed(0)}° to ${(Math.max(...run) / DEG).toFixed(0)}°`,
    );
    expect(Math.min(...walk)).toBeGreaterThanOrEqual(10 * DEG);
    expect(Math.max(...walk)).toBeLessThanOrEqual(50 * DEG);
    expect(Math.min(...run)).toBeGreaterThanOrEqual(70 * DEG);
    expect(Math.max(...run)).toBeLessThanOrEqual(110 * DEG);
  });
  it("swings the running hands from in front of the body to behind the hips", () => {
    const hands = steady(running).flatMap((s) => s.joints.handAhead);
    console.log(
      `run hands ${Math.min(...hands).toFixed(2)} m to ${Math.max(...hands).toFixed(2)} m`,
    );
    expect(Math.min(...hands)).toBeLessThanOrEqual(-0.08);
    expect(Math.max(...hands)).toBeGreaterThanOrEqual(0.2);
  });
});

describe("REQ-043 pelvis, shoulders and head", () => {
  it("turns the shoulders against the pelvis by at least 3° each way while walking", () => {
    const samples = steady(walking);
    const chest = samples.map((s) => s.joints.chestYaw);
    const pelvis = samples.map((s) => s.joints.pelvisYaw);
    const product = samples.reduce((sum, s) => sum + s.joints.chestYaw * s.joints.pelvisYaw, 0);
    console.log(
      `walk yaw: pelvis ±${(range(pelvis) / 2 / DEG).toFixed(1)}°, chest ±${(range(chest) / 2 / DEG).toFixed(1)}°`,
    );
    expect(range(chest) / 2).toBeGreaterThanOrEqual(3 * DEG);
    expect(range(pelvis) / 2).toBeGreaterThanOrEqual(3 * DEG);
    expect(product).toBeLessThan(0);
  });
  it("shifts the pelvis over the stance foot and drops the hip of the swinging leg", () => {
    for (const i of [0, 1] as const) {
      const side = i === 0 ? 1 : -1;
      const stance = midStance(steady(walking), i);
      expect(stance.length).toBeGreaterThan(2);
      for (const s of stance) {
        expect(s.joints.pelvisSide * side).toBeGreaterThan(0.005);
        expect(s.joints.hipHeight[i]).toBeGreaterThan(s.joints.hipHeight[1 - i] as number);
      }
    }
  });
  it("keeps the head steady: world pitch and roll within ±3° walking and ±4° running", () => {
    for (const [samples, limit] of [
      [walking, 3],
      [running, 4],
    ] as const) {
      const pitch = steady(samples).map((s) => s.joints.headPitch);
      const roll = steady(samples).map((s) => s.joints.headRoll);
      console.log(
        `head: pitch ${(range(pitch) / DEG).toFixed(1)}°, roll ${(range(roll) / DEG).toFixed(1)}°`,
      );
      expect(range(pitch)).toBeLessThanOrEqual(2 * limit * DEG);
      expect(range(roll)).toBeLessThanOrEqual(2 * limit * DEG);
    }
  });
});

/** The joints at a gait phase, linearly between the two samples around it. */
function atPhase(samples: Sample[], phase: number): Joints | undefined {
  const k = samples.findIndex((s) => s.state.stride.phase >= phase);
  if (k < 1) return undefined;
  const a = samples[k - 1] as Sample;
  const b = samples[k] as Sample;
  const t = (phase - a.state.stride.phase) / (b.state.stride.phase - a.state.stride.phase);
  const mix = (x: number, y: number) => x + (y - x) * t;
  const pair = (x: [number, number], y: [number, number]): [number, number] => [
    mix(x[0], y[0]),
    mix(x[1], y[1]),
  ];
  const j = a.joints;
  const n = b.joints;
  return {
    ...j,
    knee: pair(j.knee, n.knee),
    elbow: pair(j.elbow, n.elbow),
    hip: pair(j.hip, n.hip),
    shoulder: pair(j.shoulder, n.shoulder),
    pelvisSide: mix(j.pelvisSide, n.pelvisSide),
  };
}

describe("REQ-043 left and right are mirrored", () => {
  // Steady walking and running: left at phase p matches right at phase p + 1/2.
  // Tolerance: 2° walking; 5° running, where one 60 Hz step turns a knee up to 0.3 rad and the
  // other side is read between two steps.
  for (const [name, samples, tolerance] of [
    ["walk", walking, 2 * DEG],
    ["run", running, 5 * DEG],
  ] as const) {
    it(`mirrors the ${name}`, () => {
      const list = steady(samples, 2.5);
      let compared = 0;
      for (const a of list) {
        const b = atPhase(list, a.state.stride.phase + 0.5);
        if (!b) continue;
        compared += 1;
        expect(Math.abs(a.joints.knee[0] - b.knee[1])).toBeLessThan(tolerance);
        expect(Math.abs(a.joints.hip[0] - b.hip[1])).toBeLessThan(tolerance);
        expect(Math.abs(a.joints.elbow[0] - b.elbow[1])).toBeLessThan(tolerance);
        expect(Math.abs(a.joints.shoulder[0] - b.shoulder[1])).toBeLessThan(tolerance);
        expect(Math.abs(a.joints.pelvisSide + b.pelvisSide)).toBeLessThan(0.004);
      }
      expect(compared).toBeGreaterThan(20);
    });
  }
});

describe("REQ-043 blends without pops", () => {
  // Human knees reach about 15 rad/s in a run; one 60 Hz step then turns a joint 0.25 rad.
  const LIMIT = 0.3;
  const legs: Record<string, Leg[]> = {
    "start, walk to run, run to walk, stop": [
      { input: IDLE, seconds: 0.5 },
      { input: WALK_KEYS, seconds: 1.5 },
      { input: RUN_KEYS, seconds: 1.5 },
      { input: WALK_KEYS, seconds: 1.5 },
      { input: IDLE, seconds: 1.5 },
    ],
    "run with a 90° turn and a stop": [
      { input: RUN_KEYS, seconds: 2 },
      { input: RUN_KEYS, seconds: 1, yaw: Math.PI / 2 },
      { input: IDLE, seconds: 1.5 },
    ],
  };
  for (const [name, list] of Object.entries(legs)) {
    it(`turns no joint more than ${LIMIT} rad in one step: ${name}`, () => {
      const samples = simulate(list).samples;
      let worst = 0;
      for (let k = 1; k < samples.length; k++) {
        const a = (samples[k - 1] as Sample).joints;
        const b = (samples[k] as Sample).joints;
        for (const key of ["knee", "elbow", "hip", "shoulder"] as const) {
          for (const i of [0, 1] as const) worst = Math.max(worst, Math.abs(a[key][i] - b[key][i]));
        }
      }
      console.log(`${name}: largest joint step ${worst.toFixed(3)} rad`);
      expect(worst).toBeLessThanOrEqual(LIMIT);
    });
  }
});

describe("REQ-043 standing", () => {
  it("stands on one nearly straight leg and shifts its weight now and then", () => {
    const samples = steady(standing, 1);
    const straight = samples.map((s) => Math.min(...s.joints.knee));
    const shift = samples.map((s) => s.joints.knee[0] - s.joints.knee[1]);
    console.log(
      `idle: straightest knee up to ${(Math.max(...straight) / DEG).toFixed(0)}°, knee difference ${(Math.min(...shift) / DEG).toFixed(0)}° to ${(Math.max(...shift) / DEG).toFixed(0)}°`,
    );
    expect(Math.max(...straight)).toBeLessThanOrEqual(10 * DEG);
    expect(Math.max(...shift)).toBeGreaterThanOrEqual(4 * DEG);
    expect(Math.min(...shift)).toBeLessThanOrEqual(-4 * DEG);
    expect(range(samples.map((s) => s.joints.pelvisSide))).toBeGreaterThanOrEqual(0.02);
  });
});

/** Ground of a slope (rising 8 % along +z) and of a 12 cm kerb at z = 3 m. */
const slope: WalkerWorld = {
  resolve: (_px, _pz, x, z) => ({ x, z }),
  heightAt: (_x, z) => 0.08 * z,
};
const kerb: WalkerWorld = {
  resolve: (_px, _pz, x, z) => ({ x, z }),
  heightAt: (_x, z) => (z >= 3 ? 0.12 : 0),
};

describe("REQ-043 feet follow slopes and kerbs", () => {
  const cases: [string, WalkerWorld, MoveInput, number][] = [
    ["walking up an 8 % slope", slope, WALK_KEYS, 0],
    ["walking down an 8 % slope", slope, WALK_KEYS, Math.PI],
    ["running up an 8 % slope", slope, RUN_KEYS, 0],
    ["walking up a 12 cm kerb", kerb, WALK_KEYS, 0],
    ["walking down a 12 cm kerb", kerb, WALK_KEYS, Math.PI],
  ];
  for (const [name, world, input, yaw] of cases) {
    it(`keeps every sole point out of the ground and plants the feet on it: ${name}`, () => {
      const start = yaw === 0 ? 0 : 6;
      const samples = simulate([{ input, seconds: 4, yaw }], world, start).samples.filter(
        ({ time }) => time > 0.5,
      );
      let deepest = 0;
      let floating = 0;
      for (const s of samples) {
        for (const i of [0, 1] as const) {
          for (const p of [s.heel[i], s.ball[i], s.toe[i]]) {
            deepest = Math.min(deepest, p.y - world.heightAt(p.x, p.z));
          }
          const foot = s.state.stride.feet[i];
          if (foot.planted) {
            const heel = s.heel[i].y - world.heightAt(s.heel[i].x, s.heel[i].z);
            const ball = s.ball[i].y - world.heightAt(s.ball[i].x, s.ball[i].z);
            floating = Math.max(floating, Math.min(heel, ball));
          }
        }
      }
      console.log(
        `${name}: deepest ${(deepest * 1000).toFixed(1)} mm, planted foot above ground up to ${(floating * 1000).toFixed(1)} mm`,
      );
      expect(deepest).toBeGreaterThanOrEqual(-0.01);
      expect(floating).toBeLessThanOrEqual(0.01);
    });
  }
  it("tilts a planted foot with the slope", () => {
    const samples = simulate([{ input: WALK_KEYS, seconds: 3 }], slope).samples;
    const flat = samples.filter(
      (s) =>
        s.time > 1 && s.state.stride.feet[0].planted && Math.abs(s.heel[0].y - s.ball[0].y) < 0.1,
    );
    const tilt = flat.map((s) => (s.ball[0].y - s.heel[0].y) / (s.ball[0].z - s.heel[0].z));
    expect(tilt.some((t) => Math.abs(t - 0.08) < 0.01)).toBe(true);
    expect(HEEL_BACK).toBeGreaterThan(0);
    expect(STEP).toBeCloseTo(1 / 60, 12);
  });
});
