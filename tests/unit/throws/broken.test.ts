// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096: where a mark can have lost its surface since the last look.
import { expect, it } from "vitest";
import type { Break } from "../../../src/street/breakables";
import { UPRIGHT, type Post, type PostState } from "../../../src/street/posts";
import { createBreakWatch } from "../../../src/throws/broken";

const hit = { point: [0, 0], speed: 9, travel: [0, 1] } as const;
const asBreak = (one: object) => ({ ...hit, ...one }) as unknown as Break;

function watch() {
  const breaks: Break[] = [asBreak({ kind: "bin", fallen: { x: 90, z: 90, height: 1 } })];
  const states = new Map<number, PostState>();
  const posts = [
    { x: 1, z: 2 },
    { x: 30, z: 40 },
  ] as unknown as Post[];
  const take = createBreakWatch({
    breaks,
    posts: {
      posts,
      state: (index) => states.get(index) ?? UPRIGHT,
      knocked: () => [...states.keys()],
    },
  });
  return { breaks, states, take };
}

it("tells of a break once, and not of those before it began", () => {
  const { breaks, take } = watch();
  expect(take()).toEqual([]);
  breaks.push(asBreak({ kind: "tree", fallen: { x: 5, z: 6, height: 12 } }));
  expect(take()).toEqual([{ x: 5, z: 6, radius: 12 }]);
  expect(take()).toEqual([]);
});

it("reaches over a low thing that is wide, and over the whole gap in a hedge", () => {
  const { breaks, take } = watch();
  breaks.push(
    asBreak({ kind: "bench", fallen: { x: 5, z: 6, height: 0.8 } }),
    asBreak({ kind: "hedge", barrier: { from: [0, 0], to: [6, 8] } }),
    // A shoved car had no mark.
    asBreak({ kind: "parked", parked: 3 }),
  );
  expect(take()).toEqual([
    { x: 5, z: 6, radius: 3 },
    { x: 3, z: 4, radius: 7 },
  ]);
});

it("tells of a post when it is hit and when it has come to rest", () => {
  const { states, take } = watch();
  const at = { x: 30, z: 40, radius: 2.5 };
  states.set(1, { ...UPRIGHT, stage: "bent", resting: false });
  expect(take()).toEqual([at]);
  states.set(1, { ...UPRIGHT, stage: "bent", resting: false, tilt: 0.1 });
  expect(take()).toEqual([]);
  states.set(1, { ...UPRIGHT, stage: "bent", resting: true, tilt: 0.26 });
  expect(take()).toEqual([at]);
  expect(take()).toEqual([]);
  states.set(1, { ...UPRIGHT, stage: "broken", resting: false });
  states.set(0, { ...UPRIGHT, stage: "broken", resting: false });
  expect(take()).toEqual([at, { x: 1, z: 2, radius: 2.5 }]);
});
