// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-072, A-72: the text size of the interface: Automatic, the limit of small windows and the root.
import { describe, expect, it } from "vitest";
import { sizeText } from "../../../src/ui/optionsOverlay";
import {
  TEXT_SIZES,
  automaticSize,
  createTextScale,
  largestSize,
  shownSize,
  sizeNote,
  worldScale,
} from "../../../src/ui/textSize";

const PHONE = { browser: 1, touch: true };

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
  ])("limits a touch screen of %i x %i to %i %%", (width, height, size) => {
    expect(largestSize(width, height, { browser: 1, touch: true })).toBe(size);
  });

  it.each([
    [3840, 2160, 200],
    [1280, 720, 200],
    [1280, 719, 175],
    [1024, 768, 175],
    // Lower ones: the errand box and the credit need the height.
    [1366, 650, 175],
    [1280, 600, 150],
    [1024, 600, 150],
    [1000, 500, 125],
    [844, 390, 100],
    // A low window that is narrow too: the credit has a third line.
    [800, 450, 125],
    [775, 450, 100],
    [1160, 720, 175],
    // A narrow one: the errand box, the notes and the minimap share the width.
    [640, 720, 100],
    [700, 900, 100],
    [799, 900, 100],
    [800, 900, 125],
    [960, 1200, 150],
    [1200, 1000, 175],
    // The layout of a low window is narrower: 28 rem high, here at 125 %.
    [790, 560, 125],
    [790, 561, 100],
  ])("limits a desktop window of %i x %i to %i %%", (width, height, size) => {
    expect(largestSize(width, height)).toBe(size);
  });

  it("limits by the font size of the browser, but never what Automatic wants", () => {
    // 24 px instead of 16 px: 1280 x 720 has the room of 853 x 480.
    const large = { browser: 1.5, touch: false };
    expect(largestSize(1280, 720, large)).toBe(125);
    expect(shownSize(200, 1280, 720, large)).toBe(125);
    expect(shownSize("auto", 1280, 720, large)).toBe(100);
    // 4K at 200 % of 24 px has the room of 1280 x 720 at 16 px.
    expect(shownSize("auto", 3840, 2160, large)).toBe(200);
    expect(worldScale(200, 1280, 720, large)).toBe(1.25);
    expect(sizeText(sizeNote(200, 1280, 720, large))).toBe(
      "200 % does not fit this window. It shows 125 %, the largest that fits here.",
    );
  });

  it("shows the choice, within the limit of the window; small sizes always fit", () => {
    expect(shownSize("auto", 2560, 1440)).toBe(125);
    expect(shownSize(200, 1280, 720)).toBe(200);
    expect(shownSize(200, 390, 844, PHONE)).toBe(125);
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
    expect(sizeText(sizeNote("auto", 2560, 1440))).toBe("Automatic picks 125 % for this window.");
    expect(sizeText(sizeNote("auto", 390, 844, PHONE))).toBe(
      "Automatic picks 100 % for this window. The largest that fits here is 125 %.",
    );
    expect(sizeText(sizeNote(150, 1920, 1080))).toBe("The text shows at 150 %.");
    expect(sizeText(sizeNote(100, 360, 640))).toBe(
      "The text shows at 100 %. The largest that fits here is 100 %.",
    );
    expect(sizeText(sizeNote(200, 390, 844, PHONE))).toBe(
      "200 % does not fit this window. It shows 125 %, the largest that fits here.",
    );
  });
});

/** A window; `font` is the font size of the browser in px, `touch` tells the layout that shows. */
function fakeWindow(width: number, height: number, { font = 16, touch = false } = {}) {
  const listeners: (() => void)[] = [];
  const written: string[] = [];
  let fontSize = "";
  const style = {
    get fontSize() {
      return fontSize;
    },
    set fontSize(value: string) {
      written.push((fontSize = value));
    },
  };
  const layout = { touch };
  const view = {
    innerWidth: width,
    innerHeight: height,
    getComputedStyle: () => ({
      fontSize: `${(font * parseFloat(style.fontSize || "100%")) / 100}px`,
    }),
    document: {
      documentElement: { style },
      body: {
        classList: { contains: (name: string) => name === "touch-active" && layout.touch },
      },
    },
    addEventListener: (type: string, listener: () => void) => {
      expect(type).toBe("resize");
      listeners.push(listener);
    },
  };
  const resize = (nextWidth: number, nextHeight: number) => {
    Object.assign(view, { innerWidth: nextWidth, innerHeight: nextHeight });
    for (const listener of listeners) listener();
  };
  return { view: view as unknown as Window, style, written, layout, resize };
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

  it("counts from the font size of the browser, whatever size shows before", () => {
    const { view, style, resize } = fakeWindow(1280, 720, { font: 24 });
    let choice: "auto" | 200 = "auto";
    const scale = createTextScale(view, () => choice);
    // 24 px: the maps draw 1.5 times the pixels.
    expect([style.fontSize, scale.factor, scale.world]).toEqual(["", 1.5, 1]);
    choice = 200;
    scale.apply();
    expect([style.fontSize, scale.factor]).toEqual(["125%", 1.875]);
    expect(sizeText(scale.note())).toContain("It shows 125 %");
    resize(1920, 1080);
    expect([style.fontSize, scale.factor]).toEqual(["200%", 3]);
  });

  it("never takes the size away to measure, so an open dialog keeps its place", () => {
    const { view, style, written, resize } = fakeWindow(1280, 720, { font: 24 });
    const scale = createTextScale(view, () => 80);
    resize(1300, 720);
    scale.apply();
    expect(style.fontSize).toBe("80%");
    expect(scale.factor).toBeCloseTo(1.2, 9);
    expect(written).not.toContain("");
  });

  it("follows the layout that shows, for fingers or for a keyboard", () => {
    const { view, style, layout } = fakeWindow(844, 390, { touch: true });
    const scale = createTextScale(view, () => 200);
    expect(style.fontSize).toBe("125%");
    layout.touch = false;
    scale.apply();
    expect(style.fontSize).toBe("");
    expect(sizeText(scale.note())).toContain("It shows 100 %");
  });

  it("applies a new choice at once and tells its watchers", () => {
    const { view, style, resize } = fakeWindow(390, 844, { touch: true });
    let choice: 80 | 200 = 80;
    const scale = createTextScale(view, () => choice);
    const seen: [number, string][] = [];
    scale.watch(() => seen.push([scale.factor, sizeText(scale.note())]));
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
