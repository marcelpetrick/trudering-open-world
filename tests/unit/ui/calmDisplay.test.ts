// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079, A-82: the boxes over the picture are one family, and their texts can be read on a bright
// sky and on a dark street. The places of the boxes are checked in tests/e2e/calm_hud.spec.ts.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8").replaceAll(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
const page = read("index.html");
const fps = read("src/ui/fpsBox.css");
const dial = read("src/ui/speedometer.css");
const gauges = read("src/ui/gauges.css");
const touch = read("src/touch/touch.css");

type Colour = readonly [red: number, green: number, blue: number, alpha: number];

/** "#1d2b30" or "rgb(18 27 30 / 80%)". */
function colour(text: string): Colour {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(text);
  if (hex) return [...hex.slice(1).map((part) => parseInt(part, 16)), 1] as unknown as Colour;
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(text);
  if (!rgb) throw new Error(`no colour: ${text}`);
  const [red = 0, green = 0, blue = 0, percent = 0] = rgb.slice(1).map(Number);
  return [red, green, blue, percent / 100];
}
const over = ([r, g, b, alpha]: Colour, back: Colour): Colour => {
  const mix = (front: number, behind: number) => front * alpha + behind * (1 - alpha);
  return [mix(r, back[0]), mix(g, back[1]), mix(b, back[2]), 1];
};
/** The relative luminance of WCAG 2. */
function luminance([r, g, b]: Colour) {
  const [red, green, blue] = [r, g, b].map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
function contrast(text: string, box: string, behind: string) {
  const back = over(colour(box), colour(behind));
  const [low, high] = [luminance(back), luminance(over(colour(text), back))].sort((a, b) => a - b);
  return ((high as number) + 0.05) / ((low as number) + 0.05);
}

const SKY = "#ffffff";
const STREET = "#14181a";
/** The value of a property in the first rule with this selector. */
function valueOf(css: string, selector: string, property: string) {
  const at = css.indexOf(`${selector} {`);
  const rule = at < 0 ? "" : css.slice(at, css.indexOf("}", at));
  const value = new RegExp(`[\\s;{]${property}:\\s*([^;]+);`).exec(rule)?.[1]?.trim();
  if (!value) throw new Error(`no ${property} in ${selector}`);
  return value;
}
const GLASS = valueOf(page, ":root", "--glass");
/** The glass of a touch button at the opacity that the player has at first (src/touch/dom.ts). */
function buttonGlass() {
  const opacity = Number(valueOf(touch, ".touch-controls", "--touch-opacity"));
  const glass = valueOf(touch, ".touch-controls", "--touch-glass");
  const share = /^rgb\(18 27 30 \/ calc\(var\(--touch-opacity\) \* ([\d.]+)\)\)$/.exec(glass)?.[1];
  if (!share) throw new Error(`no glass: ${glass}`);
  return `rgb(18 27 30 / ${Math.floor(opacity * Number(share) * 100)}%)`;
}

describe("the text over the picture (REQ-079)", () => {
  it("measures the contrast as WCAG 2 does", () => {
    expect(contrast("#ffffff", "#000000", SKY)).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff", STREET)).toBeCloseTo(4.48, 2);
    expect(contrast("#ffffff", "rgb(0 0 0 / 50%)", SKY)).toBeCloseTo(3.98, 1);
  });

  it.each([
    ["the text of the page", valueOf(page, ":root", "color"), GLASS],
    ["the credit", valueOf(page, "footer", "color"), GLASS],
    ["the hint of the errand", valueOf(page, "#mission p + p", "color"), GLASS],
    ["the hint at a door", valueOf(page, "#door-hint", "color"), GLASS],
    [
      "the name of the street",
      valueOf(page, "#street", "color"),
      valueOf(page, "#street", "background"),
    ],
    [
      "the police",
      valueOf(page, "#police-banner", "color"),
      valueOf(page, "#police-banner", "background"),
    ],
    ["the speed trap", valueOf(page, "#ticket", "color"), valueOf(page, "#ticket", "background")],
    ["a touch button", valueOf(touch, ".touch-controls", "color"), buttonGlass()],
    ["a smooth frame rate", valueOf(fps, '#fps[data-level="smooth"]', "--level"), GLASS],
    ["a fair frame rate", valueOf(fps, '#fps[data-level="fair"]', "--level"), GLASS],
    ["a slow frame rate", valueOf(fps, '#fps[data-level="slow"]', "--level"), GLASS],
    ["the gear", valueOf(dial, "#speedometer .gear", "fill"), GLASS],
    ["the red numbers of the dial", valueOf(dial, "#speedometer .number.limit", "fill"), GLASS],
    ["an empty bar", valueOf(gauges, "#gauges", "color"), GLASS],
    [
      "a bar that is active",
      valueOf(gauges, "#gauges", "color"),
      valueOf(gauges, '#gauges [data-state="active"] span', "background"),
    ],
    [
      "a bar that is busy",
      valueOf(gauges, "#gauges", "color"),
      valueOf(gauges, '#gauges [data-state="busy"] span', "background"),
    ],
  ])("is at least 4.5 : 1 on the sky and on the street: %s", (_name, text, box) => {
    expect(contrast(text, box, SKY)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(text, box, STREET)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the boxes over the picture (REQ-079)", () => {
  it("have one colour, one edge and one radius", () => {
    // The dialogs are no boxes over the picture: they cover it.
    const looks = [page.slice(0, page.indexOf("dialog {")), fps, dial, gauges].join("\n");
    expect(looks.match(/rgb\(18 27 30 \/ \d+%\)/g)).toEqual([
      GLASS,
      // The dark edge of the numbers of the dial, and the label in the graph.
      "rgb(18 27 30 / 85%)",
      "rgb(18 27 30 / 85%)",
      "rgb(18 27 30 / 85%)",
    ]);
    expect(valueOf(dial, "#speedometer .glass", "fill")).toBe("var(--glass)");
    expect(valueOf(gauges, "#gauges > *", "background")).toBe("var(--glass)");
    expect(valueOf(fps, "#fps", "background")).toBe("var(--glass)");
    expect(valueOf(fps, "#fps", "border-radius")).toBe("var(--radius)");
  });

  it("do not move for a player who asked for less motion", () => {
    const still = page.slice(page.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(valueOf(still, "#key-hint", "transition")).toBe("none");
  });
});
