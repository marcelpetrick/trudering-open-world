// SPDX-License-Identifier: GPL-3.0-or-later
// Procedural gait: the step phase follows the distance walked, the feet stay planted on the
// ground where they touched down, and idle, walk and run blend by weights.
// All positions are in the figure frame (feet on y = 0, facing +z), so the pose needs no
// world position. Each fixed step moves the planted feet against the body's own motion.
import { Euler, Vector3 } from "three";
import { createFigurePose, type FigurePose, type FootPose } from "./pose";
import { ANKLE_HEIGHT, BALL_AHEAD, HEEL_BACK, HIP_HALF_WIDTH, SHIN, SIDES, THIGH } from "./rig";

/** Shape of one gait; WALK and RUN are blended by the run weight. */
export interface GaitStyle {
  /** Ground speed in m/s the gait is tuned for. */
  speed: number;
  /** Metres per full cycle (two steps) at that speed. */
  cycle: number;
  /** Share of the cycle a foot is on the ground. */
  duty: number;
  /** Extra ankle lift in the middle of the swing (m). */
  lift: number;
  /** Toe-up angle at touchdown, and heel lift at toe-off (rad). */
  heelStrike: number;
  toeOff: number;
  /** Hip joint height and its bob (m); a negative bob is highest at mid-stance. */
  hip: number;
  bob: number;
  /** Side sway of the pelvis (m), its yaw and roll per step (rad). */
  sway: number;
  pelvisYaw: number;
  pelvisRoll: number;
  /** Forward tilt of the pelvis and of the upper body (rad). */
  pelvisTilt: number;
  lean: number;
  /** Arm swing: mean and amplitude of the forward swing, elbow bend and its swing (rad). */
  armForward: number;
  armSwing: number;
  elbow: number;
  elbowSwing: number;
  armRoll: number;
  /** Half the track width of the feet (m). */
  track: number;
  /** The stance is centred this far behind the hip (m). */
  stanceShift: number;
}

export const WALK: GaitStyle = {
  speed: 1.4,
  cycle: 1.5,
  duty: 0.56,
  lift: 0.07,
  heelStrike: 0.25,
  toeOff: 0.5,
  hip: 0.885,
  bob: -0.025,
  sway: 0.022,
  pelvisYaw: 0.08,
  pelvisRoll: 0.05,
  pelvisTilt: 0.03,
  lean: 0.04,
  armForward: 0,
  armSwing: 0.3,
  elbow: 0.25,
  elbowSwing: 0.3,
  armRoll: 0.1,
  track: 0.09,
  stanceShift: 0.02,
};

export const RUN: GaitStyle = {
  speed: 4,
  cycle: 2.86,
  duty: 0.27,
  lift: 0.2,
  heelStrike: 0.08,
  toeOff: 0.75,
  hip: 0.87,
  bob: 0.03,
  sway: 0.01,
  pelvisYaw: 0.12,
  pelvisRoll: 0.04,
  pelvisTilt: 0.08,
  lean: 0.14,
  armForward: 0.15,
  armSwing: 0.55,
  elbow: 1.35,
  elbowSwing: 0.25,
  armRoll: 0.15,
  track: 0.06,
  stanceShift: 0.06,
};

/** A foot's ground spot: the ankle's footprint when the foot is flat, and its yaw. */
export interface FootAnchor {
  x: number;
  z: number;
  yaw: number;
}

/** A foot's ground spot, and whether it stands there or swings away from it. */
export interface FootState extends FootAnchor {
  /** True while the foot stands on its spot; false during a swing. */
  planted: boolean;
  /**
   * Where a swinging foot will land. It stays on the ground like the spot, and each step it
   * moves towards the landing target by at most AIM_SPEED, so the foot never jumps in the air.
   */
  aim: FootAnchor;
  /**
   * Ankle of a swinging foot over the ground. It follows the planned swing at most FOOT_SPEED,
   * so a lifted foot never jumps, and the foot lands where this point is.
   */
  at: { x: number; z: number };
  /** Phase of this foot (gait phase + i / 2) at lift-off; the swing ends at the next whole number. */
  lift: number;
  /** How far the stance had rolled at lift-off (0 at touchdown, 1 at a full toe-off). */
  roll: number;
}

export interface GaitState {
  /** Seconds since spawn; drives the breathing. */
  clock: number;
  /** Gait phase in cycles, growing with the distance walked; the left foot lands at whole numbers. */
  phase: number;
  /** Current metres per cycle. */
  cycle: number;
  /** Ground speed of the last step (m/s). */
  speed: number;
  /** Weight of walking or running against standing (0 … 1), and of running against walking. */
  move: number;
  run: number;
  /** True while the figure counts as moving (with hysteresis). */
  moving: boolean;
  /** Extra forward lean from acceleration (rad). */
  lean: number;
  /** Turn rate of the body in rad/s, positive to the left. */
  turnRate: number;
  /** Direction of travel in the figure frame (unit vector), from the last step above STOP_SPEED. */
  dirX: number;
  dirZ: number;
  /** Ground spot of each foot: where it stands, or where it lifted off during a swing. */
  feet: [FootState, FootState];
  /** Height of the pelvis (m); it follows the gait and the feet at most HIP_RATE. */
  hip: number;
}

/** The body after a fixed step, in world space. */
export interface Body {
  x: number;
  z: number;
  heading: number;
  turnRate: number;
}

/** Moving starts above this speed and ends below the lower one (m/s). */
const START_SPEED = 0.15;
const STOP_SPEED = 0.08;
/** Time for a full fade between standing and moving, and between walking and running (s). */
const MOVE_FADE = 0.25;
const RUN_FADE = 0.3;
/** Shortest walking cycle, as a share of WALK.cycle, for slow steps. */
const SLOW_CYCLE = 0.55;
/** Lean per m/s² of acceleration, its limits, and how fast it follows (1/s). */
const LEAN_PER_ACCEL = 0.012;
const LEAN_LIMIT = 0.1;
const LEAN_RATE = 6;
/** Bank into turns per (rad/s × m/s), and its limit (8°). */
const BANK = 0.012;
const BANK_LIMIT = (8 * Math.PI) / 180;
/** Stance share with the heel pivot, and where the heel starts to lift. */
const HEEL_PIVOT_END = 0.15;
const HEEL_LIFT_START = 0.55;
/**
 * A swinging foot still caps the hips until this share of the swing, and caps them again from
 * the second share on, rising to full weight at touchdown.
 */
const LIFT_SUPPORT = 0.3;
const LAND_SUPPORT = 0.5;
/** A swinging foot without support may be this much farther than reach (m) before it caps the hips. */
const SWING_SLACK = 0.3;
/** The pelvis never stretches a planted leg beyond this length (m). */
const PLANTED_REACH = 0.995 * (THIGH + SHIN);
/** Standing pose. */
const IDLE_HIP = 0.915;
const IDLE_TRACK = 0.11;
const BREATH_PERIOD = 4;
/**
 * After a stop the feet step onto their standing spots: the phase runs at this rate (cycles/s)
 * until both feet stand within SETTLE_GAP of their spots. These steps lift the foot SETTLE_LIFT.
 */
const SETTLE_RATE = 1.5;
const SETTLE_GAP = 0.03;
const SETTLE_LIFT = 0.04;
/** Phase at spawn: the left foot has just landed and the right foot is about to lift. */
const SPAWN_PHASE = 0.02;
/** The hips never sink further than this below their gait height (m), whatever the feet do. */
const HIP_FLOOR = 0.12;
/** Fastest change of the pelvis height (m/s): 12.5 mm per 60 Hz step. */
const HIP_RATE = 0.75;
/** Fastest move of a swinging foot's landing spot over the ground (m/s), and its turn (rad/s). */
const AIM_SPEED = 5;
const AIM_TURN = 20;
/** The landing spot moves at full speed until this share of the swing is left, then slows to 0. */
const AIM_SETTLE = 0.3;
/** Fastest horizontal move of a swinging ankle (m/s) when walking and when running. */
const WALK_FOOT_SPEED = 5.4;
const RUN_FOOT_SPEED = 9;
/** A planted foot lifts when the leg from the pelvis falls this much short of it (m). */
const STRETCH_LIFT = 0.01;

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(Math.max(t, 0), 1);
const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t;
const fract = (t: number) => t - Math.floor(t);

/** Moves value towards target by at most step. */
function approach(value: number, target: number, step: number) {
  return value + Math.max(-step, Math.min(step, target - value));
}

const STYLE_KEYS = Object.keys(WALK) as (keyof GaitStyle)[];
const FOOT_INDICES = [0, 1] as const;
const currentStyle = { ...WALK };
let currentRun = 0;

/** Reuses the blended style while successive poses have the same run weight. */
function styleFor(run: number): GaitStyle {
  if (run !== currentRun) {
    gaitStyle(run, currentStyle);
    currentRun = run;
  }
  return currentStyle;
}

/** Blend of WALK and RUN by the run weight. */
export function gaitStyle(run: number, style = { ...WALK }): GaitStyle {
  for (const key of STYLE_KEYS) {
    style[key] = lerp(WALK[key], RUN[key], run);
  }
  return style;
}

/** Run weight for a ground speed: 0 up to walking speed, 1 from running speed. */
export function runTarget(speed: number): number {
  return smooth(clamp01((speed - WALK.speed) / (RUN.speed - WALK.speed)));
}

/** Metres per cycle: shorter steps when slow, longer when running. */
export function cycleLength(speed: number, run: number): number {
  const walk = WALK.cycle * lerp(SLOW_CYCLE, 1, clamp01(speed / WALK.speed));
  return lerp(walk, RUN.cycle, run);
}

/** Standing spot of each foot: slightly turned out, the left one a little ahead. */
export function standingSpot(i: 0 | 1): FootAnchor {
  const side = SIDES[i];
  return { x: side * IDLE_TRACK, z: side * 0.03, yaw: side * 0.12 };
}

/** True when both feet stand on their standing spots. */
function settled(feet: GaitState["feet"]) {
  return ([0, 1] as const).every((i) => {
    const spot = standingSpot(i);
    const foot = feet[i];
    return foot.planted && Math.hypot(foot.x - spot.x, foot.z - spot.z) < SETTLE_GAP;
  });
}

/** A foot planted on a spot. */
function plant(spot: FootAnchor): FootState {
  return {
    x: spot.x,
    z: spot.z,
    yaw: spot.yaw,
    planted: true,
    lift: 0,
    roll: 0,
    aim: { ...spot },
    at: { x: spot.x, z: spot.z },
  };
}

export function spawnGait(): GaitState {
  const gait: GaitState = {
    clock: 0,
    phase: SPAWN_PHASE,
    cycle: cycleLength(0, 0),
    speed: 0,
    move: 0,
    run: 0,
    moving: false,
    lean: 0,
    turnRate: 0,
    dirX: 0,
    dirZ: 1,
    feet: [plant(standingSpot(0)), plant(standingSpot(1))],
    hip: 0,
  };
  gait.hip = freeHip(gait, 0);
  return gait;
}

/** World offset (dx, dz) expressed in the frame of a body with this heading. */
function toFigure(dx: number, dz: number, heading: number) {
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
}

/** Moves a spot fixed on the ground from the old body frame into the new one. */
function carrySpot(anchor: FootAnchor, before: Body, after: Body): FootAnchor {
  const sin = Math.sin(before.heading);
  const cos = Math.cos(before.heading);
  const worldX = before.x + anchor.x * cos + anchor.z * sin;
  const worldZ = before.z - anchor.x * sin + anchor.z * cos;
  const local = toFigure(worldX - after.x, worldZ - after.z, after.heading);
  return { x: local.x, z: local.z, yaw: anchor.yaw + before.heading - after.heading };
}

/** Moves a foot, its spot, its landing spot and its ankle from the old body frame into the new one. */
function carry(foot: FootState, before: Body, after: Body): FootState {
  const at = carrySpot({ ...foot.at, yaw: 0 }, before, after);
  return {
    ...foot,
    ...carrySpot(foot, before, after),
    aim: carrySpot(foot.aim, before, after),
    at: { x: at.x, z: at.z },
  };
}

/** Moves a landing spot towards the wanted one by at most step metres and turn radians. */
function steer(aim: FootAnchor, wanted: FootAnchor, step: number, turn: number): FootAnchor {
  const dx = wanted.x - aim.x;
  const dz = wanted.z - aim.z;
  const k = Math.min(1, step / Math.max(Math.hypot(dx, dz), 1e-9));
  return { x: aim.x + dx * k, z: aim.z + dz * k, yaw: approach(aim.yaw, wanted.yaw, turn) };
}

/**
 * Where foot i lands after the body has travelled ahead metres more: ahead of the hip while
 * moving, on its standing spot while standing, and faded between the two by the move weight.
 */
function footTarget(gait: GaitState, style: GaitStyle, i: 0 | 1, ahead: number): FootAnchor {
  const reach = ahead + (style.duty * gait.cycle) / 2 - style.stanceShift;
  const spot = standingSpot(i);
  return {
    x: lerp(spot.x, SIDES[i] * style.track + gait.dirX * reach, gait.move),
    z: lerp(spot.z, gait.dirZ * reach, gait.move),
    yaw: lerp(spot.yaw, 0, gait.move),
  };
}

/** Height of the hips before the feet cap them: idle and gait height, by the move weight. */
function hipHeight(style: GaitStyle, move: number) {
  return lerp(IDLE_HIP, style.hip, move);
}

/** Advances the gait by one fixed step of dt seconds in which the body moved from before to after. */
export function stepGait(gait: GaitState, before: Body, after: Body, dt: number): GaitState {
  const dx = after.x - before.x;
  const dz = after.z - before.z;
  const moved = Math.hypot(dx, dz);
  const speed = moved / dt;
  const moving = speed > START_SPEED || (gait.moving && speed > STOP_SPEED);
  const move = approach(gait.move, moving ? 1 : 0, dt / MOVE_FADE);
  const run = approach(gait.run, runTarget(speed), dt / RUN_FADE);
  const cycle = cycleLength(speed, run);
  // The travel direction is only read from real movement, never from a step slower than a stop.
  const dir =
    speed > STOP_SPEED
      ? toFigure(dx / moved, dz / moved, after.heading)
      : { x: gait.dirX, z: gait.dirZ };
  const leanTarget = Math.max(
    -LEAN_LIMIT,
    Math.min(LEAN_LIMIT, ((speed - gait.speed) / dt) * LEAN_PER_ACCEL),
  );
  const feet: GaitState["feet"] = [
    carry(gait.feet[0], before, after),
    carry(gait.feet[1], before, after),
  ];
  const style = styleFor(run);
  const settling = !moving && !settled(feet);
  const next: GaitState = {
    clock: gait.clock + dt,
    phase: gait.phase + moved / cycle + (settling ? SETTLE_RATE * dt : 0),
    cycle,
    speed,
    move,
    run,
    moving,
    lean: gait.lean + (leanTarget - gait.lean) * Math.min(1, dt * LEAN_RATE),
    turnRate: after.turnRate,
    dirX: dir.x,
    dirZ: dir.z,
    feet,
    hip: gait.hip,
  };
  for (const i of FOOT_INDICES) {
    const now = next.phase + i / 2;
    const foot = feet[i];
    if (!foot.planted) {
      // A swinging foot lands on its landing spot when its own phase passes the next whole
      // number; until then the landing spot follows the target with limited speed.
      const land = Math.floor(foot.lift) + 1;
      if (now >= land) {
        // The foot lands where its ankle is: the spot is shifted by what the ankle lags behind.
        const end = writeStance(foot.aim, 0, style, move, swingEnd);
        feet[i] = plant({
          ...foot.aim,
          x: foot.aim.x + foot.at.x - end.x,
          z: foot.aim.z + foot.at.z - end.z,
        });
        continue;
      }
      // Late in the swing the landing spot settles, so the foot comes down without sliding.
      const settle = clamp01((land - now) / (land - foot.lift) / AIM_SETTLE);
      const aim = steer(
        foot.aim,
        footTarget(next, style, i, (land - now) * cycle),
        AIM_SPEED * settle * dt,
        AIM_TURN * dt,
      );
      writeSwing({ ...foot, aim }, swingProgress(now, foot.lift), style, move, plannedFoot);
      const limit = lerp(WALK_FOOT_SPEED, RUN_FOOT_SPEED, run) * dt;
      const at = steer({ ...foot.at, yaw: 0 }, plannedFoot, limit, 0);
      feet[i] = { ...foot, aim, at: { x: at.x, z: at.z } };
      continue;
    }
    // A planted foot lifts at the end of its stance.
    const s = Math.min(fract(now) / style.duty, 1);
    if (s === 1) feet[i] = lift(next, style, i, now, s);
  }
  // The pelvis follows its height with limited speed. A planted foot it cannot reach lifts
  // early: after a reversal, a stop, a start or a shove the body can move farther than one
  // stance allows.
  next.hip = approach(gait.hip, freeHip(next, speed), HIP_RATE * dt);
  for (const i of FOOT_INDICES) {
    const reach = reachLimit(hipPose.pelvis, hipPose.feet[i], SIDES[i], PLANTED_REACH);
    if (feet[i].planted && reach < next.hip - STRETCH_LIFT) {
      const now = next.phase + i / 2;
      feet[i] = lift(next, style, i, now, Math.min(fract(now) / style.duty, 1));
    }
  }
  return next;
}

/** Foot i lifts off at phase now, rolled to s; its landing spot starts on the target. */
function lift(gait: GaitState, style: GaitStyle, i: 0 | 1, now: number, s: number): FootState {
  const foot = gait.feet[i];
  const aim = footTarget(gait, style, i, (Math.floor(now) + 1 - now) * gait.cycle);
  const ankle = writeStance(foot, s, style, gait.move, swingStart);
  return { ...foot, planted: false, lift: now, roll: s, aim, at: { x: ankle.x, z: ankle.z } };
}

/** Ankle and foot pitch of a foot on the ground, s = 0 at touchdown and 1 at toe-off. */
export function stanceFoot(anchor: FootAnchor, s: number, style: GaitStyle): FootPose {
  return writeStance(anchor, s, style, 1, blankFoot());
}

function blankFoot(): FootPose {
  return { x: 0, y: 0, z: 0, pitch: 0, yaw: 0 };
}

function writeStance(
  anchor: FootAnchor,
  s: number,
  style: GaitStyle,
  move: number,
  out: FootPose,
): FootPose {
  const fx = Math.sin(anchor.yaw);
  const fz = Math.cos(anchor.yaw);
  let pitch = 0;
  let along = 0;
  let up = ANKLE_HEIGHT;
  if (s < HEEL_PIVOT_END) {
    // Rolling down onto the heel: the heel stays where it touched.
    pitch = style.heelStrike * move * (1 - smooth(s / HEEL_PIVOT_END));
    along = -HEEL_BACK + HEEL_BACK * Math.cos(pitch) - ANKLE_HEIGHT * Math.sin(pitch);
    up = HEEL_BACK * Math.sin(pitch) + ANKLE_HEIGHT * Math.cos(pitch);
  } else if (s > HEEL_LIFT_START) {
    // Heel lift: the foot turns about the ball, which stays where it is.
    const lift = style.toeOff * move * smooth((s - HEEL_LIFT_START) / (1 - HEEL_LIFT_START));
    pitch = -lift;
    along = BALL_AHEAD - BALL_AHEAD * Math.cos(lift) + ANKLE_HEIGHT * Math.sin(lift);
    up = BALL_AHEAD * Math.sin(lift) + ANKLE_HEIGHT * Math.cos(lift);
  }
  out.x = anchor.x + fx * along;
  out.y = up;
  out.z = anchor.z + fz * along;
  out.pitch = pitch;
  out.yaw = anchor.yaw;
  return out;
}

const swingStart = blankFoot();
const swingEnd = blankFoot();
const plannedFoot = blankFoot();

/** The swing ends at the next whole phase, even when the duty changes. */
function swingProgress(now: number, lift: number) {
  return clamp01((now - lift) / (Math.floor(lift) + 1 - lift));
}

/** The planned swing from the lift-off spot to the landing spot. */
function writeSwing(anchor: FootState, u: number, style: GaitStyle, move: number, out: FootPose) {
  const start = writeStance(anchor, anchor.roll, style, move, swingStart);
  const end = writeStance(anchor.aim, 0, style, move, swingEnd);
  const k = smooth(u);
  const lift = lerp(SETTLE_LIFT, style.lift, move);
  out.x = lerp(start.x, end.x, k);
  out.y = lerp(start.y, end.y, u) + lift * Math.sin(Math.PI * u);
  out.z = lerp(start.z, end.z, k);
  out.pitch = lerp(start.pitch, end.pitch, k);
  out.yaw = lerp(start.yaw, end.yaw, k);
}

const hipJoint = new Vector3();
const pelvisTurn = new Euler(0, 0, 0, "YXZ");

/** Highest pelvis that keeps the foot within reach (m) of its hip joint. */
function reachLimit(pelvis: FigurePose["pelvis"], foot: FootPose, side: number, reach: number) {
  const hip = hipJoint
    .set(side * HIP_HALF_WIDTH, 0, 0)
    .applyEuler(pelvisTurn.set(pelvis.pitch, pelvis.yaw, pelvis.roll, "YXZ"));
  const flat = Math.hypot(pelvis.x + hip.x - foot.x, pelvis.z + hip.z - foot.z);
  return foot.y - hip.y + Math.sqrt(Math.max(0, reach ** 2 - flat ** 2));
}

/** The figure pose for a gait state; speed (m/s) scales the bank into turns. */
export function gaitPose(gait: GaitState, speed: number, out = createFigurePose()): FigurePose {
  writePose(gait, speed, styleFor(gait.run), out);
  out.pelvis.y = gait.hip;
  return out;
}

const hipPose = createFigurePose();

/** The pelvis height the gait and the feet ask for, before its rate limit. */
function freeHip(gait: GaitState, speed: number) {
  const style = styleFor(gait.run);
  writePose(gait, speed, style, hipPose);
  const { pelvis, feet } = hipPose;
  let height = pelvis.y;
  for (const i of FOOT_INDICES) {
    const foot = gait.feet[i];
    const u = foot.planted ? 0 : swingProgress(gait.phase + i / 2, foot.lift);
    // The leg supports the hips at lift-off and touchdown, with slack in the middle.
    const support = smooth(
      clamp01(Math.max(1 - u / LIFT_SUPPORT, (u - LAND_SUPPORT) / (1 - LAND_SUPPORT))),
    );
    const reach = PLANTED_REACH + (1 - support) * SWING_SLACK;
    height = Math.min(height, reachLimit(pelvis, feet[i], SIDES[i], reach));
  }
  return Math.max(height, hipHeight(style, gait.move) - HIP_FLOOR);
}

function writePose(gait: GaitState, speed: number, style: GaitStyle, out: FigurePose): void {
  const m = gait.move;
  const cycle = 2 * Math.PI * gait.phase;
  const midStance = 2 * Math.PI * (gait.phase - style.duty / 2);
  const breath = Math.sin((2 * Math.PI * gait.clock) / BREATH_PERIOD);
  const still = 1 - m;
  const bank = Math.max(-BANK_LIMIT, Math.min(BANK_LIMIT, -BANK * gait.turnRate * speed));

  const { pelvis, spine, chest, head } = out;
  const pelvisYaw = -m * style.pelvisYaw * Math.cos(cycle);
  pelvis.x =
    still * 0.012 * Math.sin((2 * Math.PI * gait.clock) / 7) + m * style.sway * Math.cos(midStance);
  pelvis.y = lerp(IDLE_HIP + 0.003 * breath, style.hip - style.bob * Math.cos(2 * midStance), m);
  pelvis.z = 0;
  pelvis.pitch = m * style.pelvisTilt + gait.lean / 2;
  pelvis.yaw = pelvisYaw;
  pelvis.roll = bank + m * style.pelvisRoll * Math.cos(midStance);

  const torso = (m * style.lean + gait.lean) / 2;
  spine.pitch = torso;
  spine.yaw = -pelvisYaw / 2;
  spine.roll = -m * style.pelvisRoll * Math.cos(midStance);
  chest.pitch = torso - 0.012 * breath;
  chest.yaw = -pelvisYaw;
  chest.roll = 0;
  head.pitch = -0.8 * (pelvis.pitch + spine.pitch + chest.pitch);
  head.yaw = 0.5 * pelvisYaw + still * 0.15 * Math.sin((2 * Math.PI * gait.clock) / 11);
  head.roll = -bank / 2;

  for (const i of FOOT_INDICES) {
    // Each arm swings with the opposite leg: the left arm is ahead when the right foot lands.
    const swing = Math.cos(cycle - Math.PI * (1 - i));
    const arm = out.arms[i];
    arm.pitch = m * (style.armForward + style.armSwing * swing) + still * 0.02;
    arm.roll = lerp(0.1 + 0.01 * breath, style.armRoll, m);
    arm.elbow = lerp(0.15, style.elbow + style.elbowSwing * Math.max(0, swing), m);

    const anchor = gait.feet[i];
    const foot = out.feet[i];
    const now = gait.phase + i / 2;
    if (anchor.planted) {
      writeStance(anchor, Math.min(fract(now) / style.duty, 1), style, m, foot);
    } else {
      writeSwing(anchor, swingProgress(now, anchor.lift), style, m, foot);
      foot.x = anchor.at.x;
      foot.z = anchor.at.z;
    }
  }
}
