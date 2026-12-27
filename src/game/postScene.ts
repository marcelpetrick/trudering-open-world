// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The posts of the streets in the game (REQ-041): who hits one, by the rules of posts.ts, bends it or
 * breaks it, sparks fly, and it falls in the fixed steps. A broken post leaves the car grid, and a hit
 * signal switches its junction off.
 */
import { Matrix4 } from "three";
import type { CrashContact } from "../car/collision";
import type { CarEffects } from "../fx";
import type { createScrapeEffects } from "../fx/sparks";
import type { createJunctionLights } from "../npc/lights";
import type { HitKind } from "../police/chase";
import type { StreetLife } from "../street";
import type { Breakables } from "../street/breakables";
import { postMatrix, postTip } from "../street/postPose";
import type { HitOutcome, PointXZ, Post, PostField } from "../street/posts";
import { STEP } from "./walker";

export interface PostSceneOptions {
  readonly posts: PostField;
  readonly heightAt: (x: number, z: number) => number;
  /** The posts with the names of the streets. */
  readonly streets: { readonly setPostPose: (ref: number, pose: Matrix4) => void };
  /** All other posts. */
  readonly streetLife: Pick<StreetLife, "setPostPose"> | undefined;
  readonly junctions: Pick<ReturnType<typeof createJunctionLights>, "darken"> | undefined;
  readonly breakables: Pick<Breakables, "dropPost">;
  readonly scrape: Pick<ReturnType<typeof createScrapeEffects>, "burst">;
  readonly effects: Pick<CarEffects, "dust">;
}

export function createPostScene(options: PostSceneOptions) {
  const { posts: field, heightAt, scrape, effects } = options;
  const { posts } = field;
  const pose = new Matrix4();

  function show(index: number) {
    const post = posts[index] as Post;
    const state = field.state(index);
    postMatrix(post, state, heightAt, pose);
    if (post.kind === "streetName") options.streets.setPostPose(post.ref, pose);
    else options.streetLife?.setPostPose(post.kind, post.ref, pose, state.stage !== "upright");
  }

  /**
   * A hit of `push` m/s at `point` by the player's car, a police car or a thrown traffic car (A-38).
   * `normal` points towards the hitter and `travel` is its direction. Returns what became of the post.
   */
  function knock(point: PointXZ, normal: PointXZ, push: number, travel: PointXZ): HitOutcome {
    const struck = field.strike(point, normal, push, travel);
    if (!struck || struck.outcome === "none") return "none";
    const { index, outcome } = struck;
    // A sign or lamp on the same pole bends and falls with it.
    for (const member of field.pole(index)) {
      const { kind, ref, x, z } = posts[member] as Post;
      if (outcome === "broken") options.breakables.dropPost(x, z);
      if (kind === "signal") options.junctions?.darken(ref);
      show(member);
    }
    const [x, z] = point;
    // Metal on metal: sparks fly from the bumper along the hit.
    scrape.burst({ x, y: heightAt(x, z) + 0.45, z }, Math.round(12 + push * 3), [
      travel[0] * push,
      travel[1] * push,
    ]);
    return outcome;
  }

  return {
    knock,
    /** The post that stands right here. */
    at: (x: number, z: number) => posts.find((one) => Math.hypot(one.x - x, one.z - z) < 0.01),
    /** A crash of the player's car: what the police count when a post gave way (REQ-051). */
    knockByCar(
      { point, normal, impactSpeed }: Pick<CrashContact, "point" | "normal" | "impactSpeed">,
      travel: PointXZ,
    ): { readonly kind: HitKind; readonly id: number } | undefined {
      const index = field.find(point);
      const outcome = knock(point, normal, impactSpeed, travel);
      if (index === undefined || outcome === "none") return undefined;
      // Every post of a pole counts as the same object.
      return { kind: (posts[index] as Post).kind, id: field.pole(index)[0] as number };
    },
    /** One fixed step of the bending and falling posts: their poses, sparks and dust. */
    step() {
      const { moved, bounces } = field.step(STEP);
      for (const index of moved) show(index);
      for (const { index, rate } of bounces) {
        const post = posts[index] as Post;
        const state = field.state(index);
        const [x, z] = postTip(post, state);
        const tip = rate * post.height;
        const ground = heightAt(x, z);
        scrape.burst({ x, y: ground + 0.05, z }, Math.min(90, Math.round(tip * 6)), [
          state.toward[0] * tip * 0.3,
          state.toward[1] * tip * 0.3,
        ]);
        const dust = Math.min(24, Math.round(3 + tip * 2));
        effects.dust({ x, y: ground, z }, dust);
        const mx = (x + post.x) / 2;
        const mz = (z + post.z) / 2;
        effects.dust({ x: mx, y: heightAt(mx, mz), z: mz }, Math.round(dust / 2));
      }
    },
  };
}
export type PostScene = ReturnType<typeof createPostScene>;
