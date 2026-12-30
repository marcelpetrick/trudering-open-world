// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it, vi } from "vitest";
import { createNodes, SMOOTH } from "../../../src/audio/nodes";

it("a value glides, and one that is no number leaves the last one", () => {
  const glide = vi.fn();
  const param = { setTargetAtTime: glide } as unknown as AudioParam;
  const { set } = createNodes({ currentTime: 7 } as BaseAudioContext, {} as AudioBuffer);
  set(param, 0.5);
  for (const broken of [NaN, Infinity]) set(param, broken);
  set(param, 0, 0.35);
  expect(glide.mock.calls).toEqual([
    [0.5, 7, SMOOTH],
    [0, 7, 0.35],
  ]);
});
