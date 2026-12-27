// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { createSpeedFlash } from "../../../src/street/overlay";

it("is one red full-screen layer that follows the opacity of the flash (REQ-022)", () => {
  const mounted: { id: string; style: Record<string, string> }[] = [];
  const overlay = createSpeedFlash(
    () => ({ id: "", style: {} }),
    (element) => mounted.push(element),
  );
  const [flash, ...others] = mounted;
  expect([flash?.id, others]).toEqual(["speed-trap-flash", []]);
  expect(flash?.style).toMatchObject({
    position: "fixed",
    inset: "0",
    opacity: "0",
    pointerEvents: "none",
  });
  for (const opacity of [0.6, 0]) {
    overlay.update(opacity);
    expect(flash?.style.opacity).toBe(String(opacity));
  }
});
