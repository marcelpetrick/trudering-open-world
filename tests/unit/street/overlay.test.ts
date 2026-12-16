// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createSpeedOverlay, NOTICE_MS } from "../../../src/street/overlay";

interface FakeElement {
  id: string;
  style: Record<string, string>;
  textContent: string | null;
}

function overlayOnFakePage() {
  const mounted: FakeElement[] = [];
  const overlay = createSpeedOverlay(
    (): FakeElement => ({ id: "", style: {}, textContent: "" }),
    (element) => mounted.push(element),
  );
  return { overlay, flash: mounted[0], notice: mounted[1], count: mounted.length };
}

describe("speed overlay", () => {
  it("adds a red full-screen layer and a hidden notice", () => {
    const { flash, notice, count } = overlayOnFakePage();
    expect(count).toBe(2);
    expect([flash?.id, notice?.id]).toEqual(["speed-trap-flash", "speed-trap-notice"]);
    expect(flash?.style).toMatchObject({
      position: "fixed",
      inset: "0",
      opacity: "0",
      pointerEvents: "none",
    });
    expect(notice?.style.display).toBe("none");
  });

  it("shows the notice for 3 s and follows the flash opacity", () => {
    const { overlay, flash, notice } = overlayOnFakePage();
    overlay.show("Speed camera! 50.4 km/h (limit 50 km/h)", 1000);
    overlay.update(0.6, 1000);
    expect([flash?.style.opacity, notice?.style.display, notice?.textContent]).toEqual([
      "0.6",
      "block",
      "Speed camera! 50.4 km/h (limit 50 km/h)",
    ]);
    overlay.update(0, 1000 + NOTICE_MS - 1);
    expect(notice?.style.display).toBe("block");
    overlay.update(0, 1000 + NOTICE_MS);
    expect([flash?.style.opacity, notice?.style.display]).toEqual(["0", "none"]);
  });
});
