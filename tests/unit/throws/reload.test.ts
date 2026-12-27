// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-097: one shot, then two seconds of loading; no press is kept.
import { expect, it } from "vitest";
import { createReload, DROP_STEPS } from "../../../src/throws/reload";

it("fires once, drops each press while it loads, and is ready after 120 steps", () => {
  const reload = createReload();
  expect(reload.share).toBe(1);
  // Nothing loads yet, so nothing gets ready.
  expect(reload.step()).toBe(false);
  expect(reload.press()).toBe(true);
  expect([reload.share, reload.press()]).toEqual([0, false]);
  const steps = Array.from({ length: 119 }, () => reload.step());
  expect(steps).toEqual(steps.map(() => false));
  expect(reload.share).toBeCloseTo(119 / 120, 9);
  // The press in the last step before is not kept: the gun waits for a fresh one.
  expect(reload.press()).toBe(false);
  expect(reload.step()).toBe(true);
  expect(reload.share).toBe(1);
  expect(reload.step()).toBe(false);
  expect(reload.press()).toBe(true);
  expect(reload.share).toBe(0);
});

it("lets the airplane drop one balloon every half second", () => {
  const drops = createReload(DROP_STEPS);
  let balls = 0;
  for (let step = 0; step < 600; step++) {
    balls += Number(drops.press());
    drops.step();
  }
  expect(balls).toBe(20);
});
