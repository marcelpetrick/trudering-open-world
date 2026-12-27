// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: tells where something has broken, fallen or bent since the last look, so that the
 * marks there can go with it (`recheck` of marks.ts). Pure.
 */
import type { Break } from "../street/breakables";
import type { Post, PostField } from "../street/posts";

export interface BreakSources {
  /** Everything broken so far, in order (src/street/breakables.ts). The list only grows. */
  readonly breaks: readonly Break[];
  readonly posts: Pick<PostField, "posts" | "state" | "knocked">;
}

/** Marks can lie so far (m) from the middle of what broke. */
export interface Broken {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** A bench is low but long, so a mark on it can lie this far from its middle (m). */
const LEAST = 3;
/** The lamp at the end of its arm (m). */
const POST = 2.5;
/** Half a mark, from corner to corner, lies beyond the end of a gap (m). */
const BESIDE = 2;

function placeOf({ fallen, barrier }: Break): Broken | undefined {
  // No crown is wider than its tree is high.
  if (fallen) return { x: fallen.x, z: fallen.z, radius: Math.max(LEAST, fallen.height) };
  // A shoved car had no mark.
  if (!barrier) return undefined;
  const { from, to } = barrier;
  const half = Math.hypot(to[0] - from[0], to[1] - from[1]) / 2;
  return { x: (from[0] + to[0]) / 2, z: (from[1] + to[1]) / 2, radius: half + BESIDE };
}

export function createBreakWatch({ breaks, posts }: BreakSources): () => readonly Broken[] {
  let seen = breaks.length;
  /** How each hit post was at the last look. */
  const known = new Map<number, string>();

  return () => {
    const found = breaks.slice(seen).flatMap((one) => placeOf(one) ?? []);
    seen = breaks.length;
    for (const index of posts.knocked()) {
      const { stage, resting } = posts.state(index);
      // While it moves it is not asked again.
      const now = `${stage} ${resting}`;
      if (known.get(index) === now) continue;
      known.set(index, now);
      const { x, z } = posts.posts[index] as Post;
      found.push({ x, z, radius: POST });
    }
    return found;
  };
}
