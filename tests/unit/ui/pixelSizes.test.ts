// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-072, A-72: one root size. The interface uses rem, so that the text size option scales all of
// it. This test finds fixed pixel sizes, and size media queries, which ignore the root size.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

/** Every file that can style the page. */
const FILES = [
  "index.html",
  ...readdirSync(new URL("src", root), { recursive: true, encoding: "utf8" })
    .map((name) => `src/${name}`)
    .filter((name) => /\.(css|ts)$/.test(name))
    .sort(),
];

/** Files whose pixels are not pixels of the page. */
const EXEMPT_FILES: Readonly<Record<string, string>> = {
  "src/inside/people.ts": "pixels of a picture in the 3D world",
  "src/missions/shopSigns.ts": "pixels of a picture in the 3D world",
  "src/npc/bubbles.ts": "pixels of a picture in the 3D world",
  "src/signs/index.ts": "pixels of a picture in the 3D world",
  "src/street/signFaces.ts": "pixels of a picture in the 3D world",
};

/** Single lines of CSS that keep their pixels, with the reason. */
const EXEMPT_LINES: Readonly<Record<string, readonly RegExp[]>> = {
  // Units of the dial's own picture (its viewBox); the whole dial is scaled.
  "src/ui/speedometer.css": [/^\s*font-size: \d+px;$/],
  // The floating stick is the way of the thumb, as STICK_RADIUS in src/touch/core.ts.
  "src/touch/touch.css": [/^\s*--touch-radius: 56px;$/, /^\s*(width|height): 48px;$/],
};

/** Hairlines (borders, outlines of letters) stay as they are. */
const HAIRLINE = 2;
/** A touch target is never smaller than this, also at 80 %. */
const TOUCH_FLOOR = /max\(\s*44px,/g;

const withoutComments = (text: string) =>
  text.replaceAll(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^\s*\/\/.*$/gm, (comment) =>
    comment.replaceAll(/[^\n]/g, ""),
  );

export function fixedSizes(path: string, text: string): string[] {
  const exempt = EXEMPT_LINES[path] ?? [];
  return withoutComments(text)
    .split("\n")
    .flatMap((line, index) => {
      if (exempt.some((pattern) => pattern.test(line))) return [];
      const sizes = [...line.replaceAll(TOUCH_FLOOR, "max(").matchAll(/(?<![\w.])(\d*\.?\d+)px/g)];
      return sizes
        .filter(([, value]) => Number(value) > HAIRLINE)
        .map(([size]) => `${path}:${index + 1}: ${size}`);
    });
}

describe("one root size (REQ-072)", () => {
  it("reports a fixed size and leaves hairlines, the touch floor and comments", () => {
    const css = [
      "a { border: 1px solid; }",
      "b { min-height: max(44px, 3rem); }",
      "/* 300px */",
      "c { width: 120px; margin: 0 2px 1.5px; }",
      'font: "bold 18px system-ui";',
    ].join("\n");
    expect(fixedSizes("x.css", css)).toEqual(["x.css:4: 120px", "x.css:5: 18px"]);
  });

  it("finds no fixed pixel size in the interface", () => {
    expect(FILES).toContain("src/touch/touch.css");
    const found = FILES.filter((path) => !(path in EXEMPT_FILES)).flatMap((path) =>
      fixedSizes(path, read(path)),
    );
    expect(found).toEqual([]);
  });

  it("asks the size of the window in container queries, which follow the root size", () => {
    const found = FILES.filter((path) => /\.(css|html)$/.test(path)).flatMap((path) =>
      [...withoutComments(read(path)).matchAll(/@media[^{]*(width|height)[^{]*\{/g)].map(
        ([query]) => `${path}: ${query}`,
      ),
    );
    expect(found).toEqual([]);
  });
});
