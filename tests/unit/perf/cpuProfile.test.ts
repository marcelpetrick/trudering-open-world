// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { selfTimes, topAllocations, topFunctions, type HeapNode } from "../../perf/cpuProfile.ts";

const node = (id: number, functionName: string, url = "", lineNumber = 0) => ({
  id,
  callFrame: { functionName, url, lineNumber },
});

it("adds up the memory that a function took over its call stacks", () => {
  const stack = (id: number, name: string, selfSize: number, children: HeapNode[] = []) => ({
    ...{ callFrame: node(id, name, "http://x/assets/game.js", id).callFrame, selfSize, children },
  });
  const head = stack(1, "(root)", 0, [
    stack(2, "frame", 1024, [stack(3, "pack", 2 ** 20)]),
    stack(3, "pack", 2 ** 19),
  ]);
  expect(topAllocations(head, 2)).toEqual([
    { name: "pack game.js:4", kib: 1536 },
    { name: "frame game.js:3", kib: 1 },
  ]);
});

it("adds up the self time of a function over its call stacks and leaves out the idle time", () => {
  const profile = {
    nodes: [
      node(1, "(idle)"),
      node(2, "step", "http://x/assets/game.js", 9),
      node(3, "step", "http://x/assets/game.js", 9),
      node(4, "", "http://x/assets/game.js", 1),
      node(5, "never"),
    ],
    samples: [1, 2, 3, 4, 2],
    timeDeltas: [9000, 1000, 2000, 500, 1000],
  };
  expect(selfTimes(profile)).toEqual([
    { name: "(idle)", ms: 9 },
    { name: "step game.js:10", ms: 4 },
    { name: "(anonymous) game.js:2", ms: 0.5 },
  ]);
  expect(topFunctions(profile, 1)).toEqual([{ name: "step game.js:10", ms: 4 }]);
  expect(selfTimes({ nodes: [node(1, "step")] })).toEqual([]);
});
