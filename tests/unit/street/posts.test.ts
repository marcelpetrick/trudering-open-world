// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { emptyStreetLife } from "../../../src/street/furniture";
import {
  BEND_KMH,
  BENT_TILT,
  BREAK_KMH,
  collectPosts,
  createPostField,
  hitPost,
  LYING,
  stepPost,
  UPRIGHT,
  type Post,
  type PostState,
} from "../../../src/street/posts";

const away = [0, 1] as const;
const travel = [1, 0] as const;
const lamp: Post = { kind: "lamp", ref: 0, x: 0, z: 0, radius: 0.07, height: 6.5, arm: 0 };

describe("REQ-041 post rules (A-38)", () => {
  it("bends from 15 km/h and breaks from 70 km/h on the first hit", () => {
    expect([BEND_KMH, BREAK_KMH, BENT_TILT]).toEqual([15, 70, (20 * Math.PI) / 180]);
    expect(hitPost(UPRIGHT, 14.99, away, travel)).toBe(UPRIGHT);
    expect(hitPost(UPRIGHT, 15, away, travel)).toMatchObject({ stage: "bent", toward: away });
    expect(hitPost(UPRIGHT, 69.99, away, travel)).toMatchObject({ stage: "bent" });
    expect(hitPost(UPRIGHT, 70, away, travel)).toMatchObject({ stage: "broken", toward: travel });
  });

  it("breaks a bent post on the second hit of 15 km/h or more", () => {
    const bent = { ...hitPost(UPRIGHT, 30, away, travel), tilt: BENT_TILT };
    expect(hitPost(bent, 14.99, away, away)).toBe(bent);
    const broken = hitPost(bent, 15, away, away);
    expect(broken).toMatchObject({ stage: "broken", toward: away, resting: false });
    // It falls from the lean it had, as far as that lean points along the hit.
    expect(broken.tilt).toBe(BENT_TILT);
    expect(hitPost(bent, 15, away, [Math.SQRT1_2, Math.SQRT1_2]).tilt).toBeCloseTo(
      BENT_TILT * Math.SQRT1_2,
      12,
    );
    expect(hitPost(bent, 15, away, [0, -1])).toMatchObject({ toward: [0, -1], tilt: 0 });
    expect(hitPost(broken, 120, away, travel)).toBe(broken);
  });

  it("throws a broken post harder and farther at a faster hit", () => {
    const slow = hitPost(hitPost(UPRIGHT, 30, away, travel), 20, away, travel);
    const fast = hitPost(UPRIGHT, 100, away, travel);
    expect(fast.rate).toBeGreaterThan(slow.rate);
    expect(fast.slideSpeed).toBeGreaterThan(slow.slideSpeed);
    expect(slow.slideSpeed).toBeCloseTo((20 / 3.6) * 0.3, 12);
  });
});

describe("REQ-041 bending and falling", () => {
  const run = (state: PostState, height: number, seconds: number) => {
    const bounces: number[] = [];
    let peak = 0;
    for (let t = 0; t < seconds * 60 && !state.resting; t++) {
      const next = stepPost(state, height, 1 / 60);
      state = next.state;
      peak = Math.max(peak, state.tilt);
      if (next.bounce !== undefined) bounces.push(next.bounce);
    }
    return { state, bounces, peak };
  };

  it("swings a bent post past 20 degrees and settles it there", () => {
    const { state, peak, bounces } = run(hitPost(UPRIGHT, 30, away, travel), 2.83, 3);
    expect(state).toMatchObject({ stage: "bent", tilt: BENT_TILT, rate: 0, resting: true });
    expect(peak).toBeGreaterThan(BENT_TILT);
    expect(bounces).toEqual([]);
    expect(stepPost(state, 2.83, 1 / 60).state).toBe(state);
  });

  it("drops a broken post to the ground, bounces it and lets it lie", () => {
    const { state, bounces } = run(hitPost(UPRIGHT, 70, away, travel), 2.83, 5);
    expect(state).toMatchObject({
      tilt: LYING,
      rate: 0,
      slideSpeed: 0,
      landed: true,
      resting: true,
    });
    expect(bounces.length).toBeGreaterThanOrEqual(2);
    expect(bounces[0]).toBeGreaterThan(bounces[1] ?? Infinity);
    // The foot slides v²/(2 × 5 m/s²) with v = 0.3 × 70 km/h, give or take one step.
    expect(state.slide).toBeCloseTo((0.3 * (70 / 3.6)) ** 2 / 10, 1);
  });

  it("lets a taller post fall more slowly", () => {
    const time = (height: number) => {
      let state = hitPost(UPRIGHT, 30, away, travel);
      state = hitPost({ ...state, tilt: BENT_TILT }, 30, away, away);
      let ticks = 0;
      while (!state.landed) {
        state = stepPost(state, height, 1 / 60).state;
        ticks++;
      }
      return ticks;
    };
    expect(time(6.5)).toBeGreaterThan(time(2.83));
  });
});

describe("REQ-041 posts of the street", () => {
  it("lists every breakable post with its kind, radius and height", () => {
    const street = emptyStreetLife();
    street.lamps.push([1, 2, 0.5]);
    street.signs.push([3, 4, 1, "205"]);
    street.bollards.push([5, 6]);
    street.signals.push(
      { x: 7, z: 8, heading: 2, kind: "car", group: 0 },
      { x: 9, z: 10, heading: 3, kind: "ped", group: 1 },
      { x: 9, z: 12, heading: 1, kind: "car", group: 1, arm: 4 },
    );
    const posts = collectPosts(street, [{ x: 11, z: 12, plates: [{ name: "A", heading: 0 }] }]);
    expect(posts).toEqual([
      { kind: "lamp", ref: 0, x: 1, z: 2, radius: 0.07, height: 6.5, arm: 0.5 },
      { kind: "sign", ref: 0, x: 3, z: 4, radius: 0.04, height: 3.1, face: 1 },
      { kind: "bollard", ref: 0, x: 5, z: 6, radius: 0.08, height: 0.9 },
      { kind: "signal", ref: 0, x: 7, z: 8, radius: 0.075, height: 3.9, arm: 2 },
      { kind: "signal", ref: 1, x: 9, z: 10, radius: 0.075, height: 2.9, arm: 3 },
      // A mast with a second head over the road.
      { kind: "signal", ref: 2, x: 9, z: 12, radius: 0.075, height: 6.1, arm: 1 },
      { kind: "streetName", ref: 0, x: 11, z: 12, radius: 0.03, height: 2.83 },
    ]);
  });
});

describe("REQ-041 post field", () => {
  const posts: Post[] = [
    lamp,
    { kind: "streetName", ref: 0, x: 10, z: 0, radius: 0.03, height: 2.83 },
    { kind: "signal", ref: 4, x: 20, z: 0, radius: 0.075, height: 3.9, arm: 0 },
  ];

  it("finds the post a crash touched from its contact point", () => {
    const field = createPostField(posts);
    expect(field.find([10, 0.03])).toBe(1);
    expect(field.find([0.07, 0])).toBe(0);
    expect(field.find([10, 0.2])).toBeUndefined();
    expect(field.find([50, 50])).toBeUndefined();
  });

  it("counts bent and broken posts and reports each change once", () => {
    const field = createPostField(posts);
    expect(field.counts()).toEqual({ total: 3, bent: 0, broken: 0 });
    expect(field.hit(1, 10, away, travel)).toBe("none");
    expect(field.hit(1, 30, away, travel)).toBe("bent");
    expect(field.counts()).toEqual({ total: 3, bent: 1, broken: 0 });
    expect(field.hit(1, 30, away, travel)).toBe("broken");
    expect(field.hit(1, 30, away, travel)).toBe("none");
    expect(field.hit(2, 80, away, travel)).toBe("broken");
    expect(field.counts()).toEqual({ total: 3, bent: 0, broken: 2 });
    expect(field.knocked()).toEqual([1, 2]);
    expect(field.stage(0)).toBe("upright");
    expect(field.stage(1)).toBe("broken");
    expect(field.state(0)).toBe(UPRIGHT);
  });

  it("moves posts that share one pole together, like a sign on a name post", () => {
    const shared: Post[] = [
      ...posts,
      { kind: "sign", ref: 2, x: 30, z: 0, radius: 0.04, height: 3.1, face: 0 },
      { kind: "streetName", ref: 5, x: 30.044, z: 0, radius: 0.03, height: 2.83 },
      { kind: "lamp", ref: 9, x: 30.3, z: 0, radius: 0.07, height: 6.5, arm: 0 },
    ];
    const field = createPostField(shared);
    expect([0, 3, 4, 5].map((index) => field.pole(index))).toEqual([[0], [3, 4], [3, 4], [5]]);
    expect(field.hit(4, 30, away, travel)).toBe("bent");
    expect(field.counts()).toMatchObject({ bent: 2, broken: 0 });
    expect(field.hit(3, 30, away, travel)).toBe("broken");
    expect(field.counts()).toMatchObject({ bent: 0, broken: 2 });
    expect(field.knocked()).toEqual([3, 4]);
    expect(field.step(1 / 60).moved).toEqual([3, 4]);
  });

  it("strikes the post at a contact point by the A-38 limits in m/s, for any hitter", () => {
    const field = createPostField(posts);
    // Normal from the post towards the hitter: the post leans away from it, along -normal.
    const normal = [0, -1] as const;
    expect(field.strike([50, 50], normal, 30, travel)).toBeUndefined();
    expect(field.strike([10, -0.03], normal, 14.99 / 3.6, travel)).toEqual({
      index: 1,
      outcome: "none",
    });
    expect(field.strike([10, -0.03], normal, 15 / 3.6, travel)).toEqual({
      index: 1,
      outcome: "bent",
    });
    expect(field.state(1)).toMatchObject({ stage: "bent", toward: [0, 1] });
    expect(field.strike([10, -0.03], normal, 15 / 3.6, [0, 1])).toEqual({
      index: 1,
      outcome: "broken",
    });
    expect(field.state(1)).toMatchObject({ stage: "broken", toward: [0, 1] });
    expect(field.strike([20, -0.075], normal, 69.99 / 3.6, travel)?.outcome).toBe("bent");
    expect(field.strike([0, -0.07], normal, 70 / 3.6, travel)).toEqual({
      index: 0,
      outcome: "broken",
    });
    expect(field.state(0)).toMatchObject({ stage: "broken", toward: travel });
  });

  it("steps only the moving posts and reports their ground contacts", () => {
    const field = createPostField(posts);
    expect(field.step(1 / 60)).toEqual({ moved: [], bounces: [] });
    field.hit(0, 30, away, travel);
    field.hit(1, 100, away, travel);
    const first = field.step(1 / 60);
    expect(first.moved).toEqual([0, 1]);
    let bounces = first.bounces;
    for (let t = 0; t < 300 && bounces.length === 0; t++) bounces = field.step(1 / 60).bounces;
    expect(bounces.map(({ index }) => index)).toEqual([1]);
    expect(bounces[0]?.rate).toBeGreaterThan(0.5);
    for (let t = 0; t < 600; t++) field.step(1 / 60);
    expect(field.step(1 / 60)).toEqual({ moved: [], bounces: [] });
    expect(field.state(1)).toMatchObject({ tilt: LYING, resting: true });
  });
});
