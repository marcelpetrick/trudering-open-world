// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { createSpeedFlash } from "../../../src/street/overlay";

it("has a name of its own in the second view (REQ-104)", () => {
  const mounted: { id: string; style: Record<string, string> }[] = [];
  for (const view of [0, 1])
    createSpeedFlash(
      () => ({ id: "", style: {} }),
      (element) => mounted.push(element),
      view,
    );
  expect(mounted.map(({ id }) => id)).toEqual(["speed-trap-flash", "speed-trap-flash-1"]);
});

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

it("REQ-104 covers only the part of the view whose player was flashed", () => {
  const flash = { id: "", style: {} as Record<string, string> };
  const overlay = createSpeedFlash(
    () => flash,
    () => undefined,
  );
  overlay.update(0.6, { left: 0, top: 0.5, width: 1, height: 0.5 });
  expect(flash.style).toMatchObject({ inset: "50% 0% 0% 0%", opacity: "0.6" });
  overlay.update(0, { left: 0.25, top: 0, width: 0.5, height: 0.5 });
  expect(flash.style).toMatchObject({ inset: "0% 25% 50% 25%", opacity: "0" });
  overlay.update(0.2);
  expect(flash.style.inset).toBe("0% 0% 0% 0%");
});
