// SPDX-License-Identifier: GPL-3.0-or-later
const segmenter = new Intl.Segmenter("de", { granularity: "grapheme" });
const MIN_WIDTH = 0.5;
export const MAX_PLATE_WIDTH = 1;
const PLATE_HEIGHT = 0.18;
export const TWO_LINE_HEIGHT = 0.3;
const FONT_SIZE = 0.1;
const MIN_FONT_SIZE = 0.07;
const PADDING = 0.08;
const TEXT_WIDTH = MAX_PLATE_WIDTH - PADDING;
const DRAW_DISTANCE = 150;

export interface PlateLayout {
  lines: string[];
  width: number;
  height: number;
  fontSize: number;
}

export interface SignPosition {
  x: number;
  y: number;
  z: number;
}

export function streetNameGraphemes(name: string): string[] {
  return Array.from(segmenter.segment(name.normalize("NFC")), ({ segment }) => segment);
}

/** Split after a hyphen or at a space so that the wider line is as narrow as possible. */
export function splitInTwo(text: string, measure: (text: string) => number): string[] {
  const graphemes = streetNameGraphemes(text);
  let best = [text];
  let bestWidth = Infinity;
  for (let i = 1; i < graphemes.length - 1; i++) {
    const mark = graphemes[i];
    if (mark !== "-" && mark !== " ") continue;
    const lines = [
      graphemes.slice(0, mark === "-" ? i + 1 : i).join(""),
      graphemes.slice(i + 1).join(""),
    ];
    const width = Math.max(...lines.map(measure));
    if (width < bestWidth) [best, bestWidth] = [lines, width];
  }
  return best;
}

/**
 * measure returns a text width in em. Plate dimensions and font size are in metres.
 * A long name first loses its "Straße" to "Str.", then the font shrinks to the minimum,
 * then it breaks into two lines. A name is never cut; without a break point the font
 * shrinks further.
 */
export function layoutPlate(name: string, measure: (text: string) => number): PlateLayout {
  const full = name.normalize("NFC");
  const text =
    measure(full) * FONT_SIZE <= TEXT_WIDTH ? full : full.replace(/([Ss])tra(?:ß|ss)e$/u, "$1tr.");
  const lines = measure(text) * MIN_FONT_SIZE <= TEXT_WIDTH ? [text] : splitInTwo(text, measure);
  const emWidth = Math.max(...lines.map(measure));
  const width = Math.min(MAX_PLATE_WIDTH, Math.max(MIN_WIDTH, emWidth * FONT_SIZE + PADDING));
  return {
    lines,
    width: Number(width.toFixed(3)),
    height: lines.length === 2 ? TWO_LINE_HEIGHT : PLATE_HEIGHT,
    fontSize: Math.min(FONT_SIZE, TEXT_WIDTH / emWidth),
  };
}

export function isSignVisible(sign: SignPosition, camera: SignPosition): boolean {
  const x = sign.x - camera.x;
  const y = sign.y - camera.y;
  const z = sign.z - camera.z;
  return x * x + y * y + z * z <= DRAW_DISTANCE * DRAW_DISTANCE;
}
