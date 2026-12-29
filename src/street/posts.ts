// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-041: street-name posts, traffic signals, street lamps, traffic signs and bollards can be
 * knocked over (A-38). Pure state: the first hit of 15 km/h or more bends a post away from the
 * car, the second one or a single hit of 70 km/h or more breaks it. A broken post falls in the
 * direction of the hit, bounces on the ground and lies there until the world is loaded again.
 */
import type { StreetSignRecord } from "../signs/instances";
import type { StreetLifeData } from "./furniture";
import { signalHeight } from "./furniture";
import { signSize } from "./signFaces";

export type PointXZ = readonly [x: number, z: number];
export type PostKind = "streetName" | "signal" | "lamp" | "sign" | "bollard";
export type PostStage = "upright" | "bent" | "broken";

export interface Post {
  readonly kind: PostKind;
  /** Index of the post in its own list (lamps, signs, bollards, signals or name posts). */
  readonly ref: number;
  readonly x: number;
  readonly z: number;
  /** Radius of the collision circle at the foot, in m. */
  readonly radius: number;
  /** Height of the top above the ground, in m. */
  readonly height: number;
  /** Heading of the lamp arm or the signal head (radians from +x toward +z). */
  readonly arm?: number;
  /** Heading the face of a traffic sign points to. */
  readonly face?: number;
}

export interface PostState {
  readonly stage: PostStage;
  /** Unit [x, z] the post leans or falls toward. */
  readonly toward: PointXZ;
  /** Angle from the vertical (rad) and its rate (rad/s). */
  readonly tilt: number;
  readonly rate: number;
  /** How far the foot of a broken post has slid along `toward` (m), and its speed (m/s). */
  readonly slide: number;
  readonly slideSpeed: number;
  /** True once a falling post has touched the ground. */
  readonly landed: boolean;
  /** True while nothing moves. */
  readonly resting: boolean;
}

/** A-38: the limits are a first guess for the owner to judge on Pages. */
export const BEND_KMH = 15;
export const BREAK_KMH = 70;
/** A bent post leans this far from the vertical. */
export const BENT_TILT = (20 * Math.PI) / 180;
export const LYING = Math.PI / 2;
const TOLERANCE = 1e-9;
const GRAVITY = 9.81;
/** Tilt rate (rad/s) of a post that starts to bend, and its spring back to the bent angle. */
const BEND_KICK = 3;
const BEND_STIFFNESS = 160;
const BEND_DAMPING = 9;
/** A broken post starts to turn with this share of the hit speed (rad/s per m/s). */
const FALL_KICK = 0.25;
const MAX_FALL_RATE = 8;
/** Its foot slides with this share of the hit speed and slows by friction (m/s²). */
const SLIDE_SHARE = 0.3;
const SLIDE_FRICTION = 5;
/** Share of the turn rate kept by a bounce on the ground, and the rate below which it rests. */
const BOUNCE = 0.3;
const REST_RATE = 0.5;
const SETTLED = 1e-3;
/** A crash point this close (m) to the rim of a post's circle belongs to that post. */
const FIND_SLACK = 0.02;
/**
 * Posts whose centres are closer than this (m) stand on one pole, as a traffic sign mapped on
 * a name post (4 cm apart on the slice) or a lamp on a signal mast: a hit moves all of them.
 */
const SAME_POLE = 0.25;
const CELL = 4;

export const UPRIGHT: PostState = {
  stage: "upright",
  toward: [0, 1],
  tilt: 0,
  rate: 0,
  slide: 0,
  slideSpeed: 0,
  landed: false,
  resting: true,
};

const LAMP_HEIGHT = 6.5;
const NAME_POST_HEIGHT = 2.83;
const SIGN_BOTTOM = 2.2;

/** Every breakable post of the street life and the street-name posts, in a fixed order. */
export function collectPosts(street: StreetLifeData, names: readonly StreetSignRecord[]): Post[] {
  return [
    ...street.lamps.map(([x, z, arm], ref): Post => ({
      kind: "lamp",
      ref,
      x,
      z,
      radius: 0.07,
      height: LAMP_HEIGHT,
      arm,
    })),
    ...street.signs.map(([x, z, face, code], ref): Post => ({
      kind: "sign",
      ref,
      x,
      z,
      radius: 0.04,
      height: +(SIGN_BOTTOM + signSize(code)).toFixed(6),
      face,
    })),
    ...street.bollards.map(([x, z], ref): Post => ({
      kind: "bollard",
      ref,
      x,
      z,
      radius: 0.08,
      height: 0.9,
    })),
    ...street.signals.map((signal, ref): Post => ({
      kind: "signal",
      ref,
      x: signal.x,
      z: signal.z,
      radius: 0.075,
      height: signalHeight(signal),
      arm: signal.heading,
    })),
    ...names.map(({ x, z }, ref): Post => ({
      kind: "streetName",
      ref,
      x,
      z,
      radius: 0.03,
      height: NAME_POST_HEIGHT,
    })),
  ];
}

/**
 * The state after a hit of `speedKmh`. `away` points from the car to the post (a bent post
 * leans that way); `travel` is the direction the car drives (a broken post falls that way).
 */
export function hitPost(
  state: PostState,
  speedKmh: number,
  away: PointXZ,
  travel: PointXZ,
): PostState {
  if (state.stage === "broken" || speedKmh < BEND_KMH - TOLERANCE) return state;
  const speed = speedKmh / 3.6;
  if (state.stage === "upright" && speedKmh < BREAK_KMH - TOLERANCE) {
    return { ...UPRIGHT, stage: "bent", toward: away, rate: BEND_KICK, resting: false };
  }
  const along = state.toward[0] * travel[0] + state.toward[1] * travel[1];
  return {
    ...UPRIGHT,
    stage: "broken",
    toward: travel,
    tilt: Math.max(0, state.tilt * along),
    rate: Math.min(MAX_FALL_RATE, speed * FALL_KICK),
    slideSpeed: speed * SLIDE_SHARE,
    resting: false,
  };
}

/** One step of a bending or falling post; `bounce` is the turn rate of a ground contact. */
export function stepPost(
  state: PostState,
  height: number,
  dt: number,
): { state: PostState; bounce?: number } {
  if (state.resting) return { state };
  if (state.stage === "bent") {
    const rate =
      state.rate + (-BEND_STIFFNESS * (state.tilt - BENT_TILT) - BEND_DAMPING * state.rate) * dt;
    const tilt = state.tilt + rate * dt;
    const settled = Math.abs(tilt - BENT_TILT) < SETTLED && Math.abs(rate) < SETTLED;
    return {
      state: settled
        ? { ...state, tilt: BENT_TILT, rate: 0, resting: true }
        : { ...state, tilt, rate },
    };
  }
  const slideSpeed = Math.max(0, state.slideSpeed - SLIDE_FRICTION * dt);
  const slide = state.slide + slideSpeed * dt;
  let rate = state.rate + ((3 * GRAVITY) / (2 * height)) * Math.sin(state.tilt) * dt;
  let tilt = state.tilt + rate * dt;
  let bounce: number | undefined;
  let landed = state.landed;
  if (tilt >= LYING) {
    bounce = rate;
    tilt = LYING;
    rate = rate < REST_RATE ? 0 : -rate * BOUNCE;
    landed = true;
  }
  const resting = tilt === LYING && rate === 0 && slideSpeed === 0;
  const next = { ...state, tilt, rate, slide, slideSpeed, landed, resting };
  return bounce === undefined ? { state: next } : { state: next, bounce };
}

export type HitOutcome = "none" | "bent" | "broken";

/** Ground contacts of falling posts in one step: the post and its turn rate there (rad/s). */
export interface PostBounce {
  readonly index: number;
  readonly rate: number;
}

function cellKey(x: number, z: number): string {
  return `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
}

/** The posts of the world and their states; a fresh field stands every post upright. */
export function createPostField(posts: readonly Post[]) {
  const states = new Map<number, PostState>();
  const cells = new Map<string, number[]>();
  posts.forEach(({ x, z }, index) => {
    const key = cellKey(x, z);
    cells.set(key, [...(cells.get(key) ?? []), index]);
  });
  const near = (x: number, z: number) =>
    [-1, 0, 1].flatMap((dx) =>
      [-1, 0, 1].flatMap((dz) => cells.get(cellKey(x + dx * CELL, z + dz * CELL)) ?? []),
    );
  const poles = posts.map(({ x, z }) =>
    near(x, z)
      .filter((other) => {
        const post = posts[other] as Post;
        return Math.hypot(post.x - x, post.z - z) < SAME_POLE;
      })
      .sort((a, b) => a - b),
  );
  const state = (index: number) => states.get(index) ?? UPRIGHT;
  const count = (stage: PostStage) =>
    [...states.values()].filter((value) => value.stage === stage).length;

  const field = {
    posts,
    state,
    stage: (index: number) => state(index).stage,
    /** The post whose rim a crash point touches, if any. */
    find([x, z]: PointXZ): number | undefined {
      let best: number | undefined;
      let distance = Infinity;
      for (const index of near(x, z)) {
        const post = posts[index] as Post;
        const centre = Math.hypot(x - post.x, z - post.z);
        if (Math.abs(centre - post.radius) <= FIND_SLACK && centre < distance) {
          best = index;
          distance = centre;
        }
      }
      return best;
    },
    /** The posts on the same pole as this one, itself included, in order. */
    pole: (index: number): readonly number[] => poles[index] as number[],
    /** Applies one crash to a post and the others on its pole; tells what became of it. */
    hit(index: number, speedKmh: number, away: PointXZ, travel: PointXZ): HitOutcome {
      const before = state(index);
      const after = hitPost(before, speedKmh, away, travel);
      if (after === before) return "none";
      for (const member of poles[index] as number[]) {
        states.set(member, hitPost(state(member), speedKmh, away, travel));
      }
      return after.stage === "bent" ? "bent" : "broken";
    },
    /** Moves the bending and falling posts; returns the moved posts and their ground contacts. */
    step(dt: number): { moved: number[]; bounces: PostBounce[] } {
      const moved: number[] = [];
      const bounces: PostBounce[] = [];
      for (const [index, current] of states) {
        if (current.resting) continue;
        const next = stepPost(current, (posts[index] as Post).height, dt);
        states.set(index, next.state);
        moved.push(index);
        if (next.bounce !== undefined) bounces.push({ index, rate: next.bounce });
      }
      return { moved, bounces };
    },
    /**
     * A-38 for any hitter, the player's car or a thrown traffic car: the post whose rim `point`
     * touches is hit at `speed` m/s into it. `normal` points from the post towards the hitter
     * (the post leans away from it) and `travel` is the hitter's direction (it falls that way).
     * Undefined when no post stands there.
     */
    strike(point: PointXZ, normal: PointXZ, speed: number, travel: PointXZ) {
      const index = field.find(point);
      if (index === undefined) return undefined;
      const away: PointXZ = [0 - normal[0], 0 - normal[1]];
      return { index, outcome: field.hit(index, speed * 3.6, away, travel) };
    },
    counts: () => ({ total: posts.length, bent: count("bent"), broken: count("broken") }),
    /** The posts that are bent or broken, in the order they were first hit. */
    knocked: () => [...states.keys()],
  };
  return field;
}

export type PostField = ReturnType<typeof createPostField>;
