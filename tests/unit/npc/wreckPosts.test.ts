// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039 and REQ-041: a thrown traffic car knocks posts over by the A-38 rules of the player's
// car. The pile-up, the car collision grid and the post field work together as in the game.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid, withPosts } from "../../../src/car/collision";
import { gridWall } from "../../../src/car/wreckWall";
import { createPileup } from "../../../src/npc/pileup";
import { FLIGHT_STEP } from "../../../src/npc/flight";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { createPostField, type Post } from "../../../src/street/posts";

/** A signal 2.5 m north of a traffic car that stands at the origin facing east. */
const SIGNAL: Post = { kind: "signal", ref: 0, x: 0, z: 2.5, radius: 0.075, height: 3.5, arm: 0 };

function scene() {
  const posts = createPostField([SIGNAL]);
  const solids = createBreakables({
    grid: withPosts(createCarCollisionGrid([]), [SIGNAL]),
    street: emptyStreetLife(),
    trees: [],
    groundAt: () => 0,
  });
  const pileup = createPileup({
    groundAt: () => 0,
    wall: gridWall(() => solids.grid),
    knock: ({ point, normal, speed, travel }) => {
      const struck = posts.strike(point, normal, speed, travel);
      if (struck?.outcome === "broken") solids.dropPost(SIGNAL.x, SIGNAL.z);
      return struck?.outcome ?? "none";
    },
  });
  /** The player's car hits the side of the traffic car from the south at `kmh`. */
  const ram = (kmh: number) =>
    pileup.throwCar(
      { id: 1, variant: 0, paint: 0, speed: 0 },
      { x: 0, z: 0, heading: Math.PI / 2 },
      { point: [0, -0.9], normal: [0, -1], closing: kmh / 3.6 },
    );
  const settle = () => {
    for (let t = 0; t < 15 / FLIGHT_STEP && !pileup.wrecks[0]?.body.resting; t++) pileup.step([]);
    return pileup.wrecks[0]?.body;
  };
  return { posts, pileup, ram, settle };
}

describe("REQ-039 a thrown car at a post (A-38)", () => {
  it("bends the post at a hit of 15 km/h or more and stops at it", () => {
    const { posts, ram, settle } = scene();
    // A 45 km/h shove reaches the post at about 22 km/h.
    ram(45);
    const body = settle();
    expect(posts.counts()).toEqual({ total: 1, bent: 1, broken: 0 });
    // Bent away from the car, that is north; the car rests south of the post.
    const [tx, tz] = posts.state(0).toward;
    expect(tx).toBeCloseTo(0, 3);
    expect(tz).toBeCloseTo(1, 6);
    expect(body?.z).toBeLessThan(2.5 - 0.9);
  });

  it("leaves the post upright below 15 km/h", () => {
    const { posts, ram, settle } = scene();
    // A 30 km/h shove reaches the post at about 5 km/h: it stops there.
    ram(30);
    const body = settle();
    expect(posts.counts()).toEqual({ total: 1, bent: 0, broken: 0 });
    expect(body?.z).toBeGreaterThan(1.4);
    expect(body?.z).toBeLessThan(2.5 - 0.9);
  });

  it("breaks the post at a hit of 70 km/h or more and flies on past it", () => {
    const { posts, ram, settle } = scene();
    // A 200 km/h side hit throws the car; it reaches the post at about 75 km/h.
    ram(200);
    const body = settle();
    expect(posts.counts()).toEqual({ total: 1, bent: 0, broken: 1 });
    expect(posts.state(0).stage).toBe("broken");
    expect(body?.z).toBeGreaterThan(2.5 + 0.9);
  });

  it("breaks a bent post with the second hit of 15 km/h or more", () => {
    const { posts, pileup, ram, settle } = scene();
    ram(45);
    const first = settle();
    if (!first) throw new Error("No wreck.");
    expect(posts.stage(0)).toBe("bent");
    const wreck = pileup.wrecks[0];
    if (!wreck) throw new Error("No wreck.");
    pileup.push(wreck, { point: [first.x, first.z - 0.9], normal: [0, -1], closing: 45 / 3.6 });
    const second = settle();
    expect(posts.stage(0)).toBe("broken");
    // The broken post no longer stops it: its centre ends beyond the foot of the post.
    expect(second?.z).toBeGreaterThan(2.5);
  });
});
