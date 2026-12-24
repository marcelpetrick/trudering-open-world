// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-072, A-72: the text size of the interface: Automatic, the limit of small windows and the root.
import { describe, expect, it } from "vitest";
import {
  TEXT_SIZES,
  automaticSize,
  createTextScale,
  largestSize,
  shownSize,
  sizeNote,
  worldScale,
} from "../../../src/ui/textSize";

describe("the text sizes (REQ-072)", () => {
  it("offers the sizes of the owner", () => {
    expect(TEXT_SIZES).toEqual([80, 90, 100, 125, 150, 175, 200]);
  });

  it.each([
    [1280, 720, 100],
    [1920, 1080, 100],
    [1920, 960, 100],
    [2399, 1400, 100],
    [2400, 1400, 125],
    // 1440p, full screen and with the bars of a browser.
    [2560, 1440, 125],
    [2560, 1300, 125],
    // 4K at device pixel ratio 1.
    [3840, 2160, 200],
    [3840, 2050, 200],
    // Ultrawide: the height counts.
    [3440, 1440, 150],
    [3840, 1080, 100],
    [390, 844, 100],
  ])("picks by itself for a window of %i x %i: %i %%", (width, height, size) => {
    expect(automaticSize(width, height)).toBe(size);
  });

  it.each([
    [1280, 720, 200],
    [3840, 2160, 200],
    // A tablet, both ways.
    [834, 1194, 200],
    [1194, 834, 200],
    [1024, 768, 175],
    // Phones, both ways.
    [390, 844, 125],
    [844, 390, 125],
    [430, 932, 125],
    [896, 414, 125],
    // At 125 % the pedals of a lower one would meet the buttons at the top.
    [812, 375, 100],
    [360, 640, 100],
    [640, 320, 100],
    [200, 165, 100],
  ])("limits a window of %i x %i to %i %%", (width, height, size) => {
    expect(largestSize(width, height)).toBe(size);
  });

  it("shows the choice, within the limit of the window; small sizes always fit", () => {
    expect(shownSize("auto", 2560, 1440)).toBe(125);
    expect(shownSize(200, 1280, 720)).toBe(200);
    expect(shownSize(200, 390, 844)).toBe(125);
    expect(shownSize(150, 640, 320)).toBe(100);
    expect(shownSize(80, 640, 320)).toBe(80);
  });

  it("scales the text in the 3D world against Automatic, which follows the screen already", () => {
    expect(worldScale("auto", 3840, 2160)).toBe(1);
    expect(worldScale(200, 3840, 2160)).toBe(1);
    expect(worldScale(100, 3840, 2160)).toBe(0.5);
    expect(worldScale(150, 1920, 1080)).toBe(1.5);
  });

  it("says what shows, and why it is less than the choice", () => {
    expect(sizeNote("auto", 2560, 1440)).toBe("Automatic picks 125 % for this window.");
    expect(sizeNote("auto", 390, 844)).toBe(
      "Automatic picks 100 % for this window. The largest that fits here is 125 %.",
    );
    expect(sizeNote(150, 1920, 1080)).toBe("The text shows at 150 %.");
    expect(sizeNote(100, 360, 640)).toBe(
      "The text shows at 100 %. The largest that fits here is 100 %.",
    );
    expect(sizeNote(200, 390, 844)).toBe(
      "200 % does not fit this window. It shows 125 %, the largest that fits here.",
    );
  });
});

function fakeWindow(width: number, height: number) {
  const listeners: (() => void)[] = [];
  const style = { fontSize: "" };
  const view = {
    innerWidth: width,
    innerHeight: height,
    document: { documentElement: { style } },
    addEventListener: (type: string, listener: () => void) => {
      expect(type).toBe("resize");
      listeners.push(listener);
    },
  };
  const resize = (nextWidth: number, nextHeight: number) => {
    Object.assign(view, { innerWidth: nextWidth, innerHeight: nextHeight });
    for (const listener of listeners) listener();
  };
  return { view: view as unknown as Window, style, resize };
}

describe("createTextScale (REQ-072)", () => {
  it("writes the root font size only when it is not the normal one", () => {
    const { view, style, resize } = fakeWindow(1280, 720);
    const scale = createTextScale(view, () => "auto");
    expect(style.fontSize).toBe("");
    expect([scale.factor, scale.world]).toEqual([1, 1]);
    resize(2560, 1440);
    expect(style.fontSize).toBe("125%");
    expect([scale.factor, scale.world]).toEqual([1.25, 1]);
    resize(1280, 720);
    expect(style.fontSize).toBe("");
  });

  it("applies a new choice at once and tells its watchers", () => {
    const { view, style, resize } = fakeWindow(390, 844);
    let choice: 80 | 200 = 80;
    const scale = createTextScale(view, () => choice);
    const seen: [number, string][] = [];
    scale.watch(() => seen.push([scale.factor, scale.note()]));
    expect(style.fontSize).toBe("80%");
    choice = 200;
    scale.apply();
    expect(style.fontSize).toBe("125%");
    resize(1280, 720);
    expect(style.fontSize).toBe("200%");
    // At once, after the choice and after the new window.
    expect(seen.map(([factor]) => factor)).toEqual([0.8, 1.25, 2]);
    expect(seen[2]?.[1]).toBe("The text shows at 200 %.");
  });
});
