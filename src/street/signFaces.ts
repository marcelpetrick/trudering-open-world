// SPDX-License-Identifier: GPL-3.0-or-later
import type { UvRect } from "./geometry";

/**
 * The 2D canvas calls that the signs and the speech bubbles need; a CanvasRenderingContext2D fits.
 */
export interface Painter {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
}

/**
 * German sign codes (StVO): 205 give way, 306 priority road, 274.1 Zone 30,
 * 274-50 speed limit 50, 224 bus stop.
 */
export const SIGN_CODES = ["205", "306", "274.1", "274-50", "224"] as const;
export const SIGN_CELL = 128;
const FALLBACK = "306";
const SIZES: Record<string, number> = {
  "205": 0.9,
  "306": 0.85,
  "274.1": 0.85,
  "274-50": 0.6,
  "224": 0.45,
};
const RED = "#c1121c";
const WHITE = "#f4f4f2";
const YELLOW = "#f2b705";
const BLACK = "#111111";
const GREEN = "#0b6b3a";
const BACK = "#8a8d90";
const FONT = 'bold 56px "DIN 1451", "Arial Narrow", Arial, sans-serif';
const ATLAS_WIDTH = SIGN_CELL * SIGN_CODES.length * 2;

type Point = readonly [number, number];

function polygon(context: Painter, points: readonly Point[], color: string) {
  context.fillStyle = color;
  context.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
  context.closePath();
  context.fill();
}

function disc(context: Painter, x: number, y: number, radius: number, color: string) {
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
  context.fill();
}

function text(context: Painter, value: string, x: number, y: number, color: string, size = 56) {
  context.fillStyle = color;
  context.font = FONT.replace("56px", `${size}px`);
  context.fillText(value, x, y);
}

/** Inset copy of a shape around the cell centre. */
const inset = (points: readonly Point[], x: number, k: number): Point[] =>
  points.map(([px, py]) => [x + 64 + (px - x - 64) * k, 64 + (py - 64) * k] as const);

function paint(context: Painter, code: string, x: number, back: boolean) {
  const c = x + 64;
  if (code === "205") {
    const outline: Point[] = [
      [x + 4, 12],
      [x + 124, 12],
      [c, 118],
    ];
    polygon(context, outline, back ? BACK : RED);
    if (!back)
      polygon(
        context,
        inset(outline, x, 0.62).map(([px, py]) => [px, py - 6] as const),
        WHITE,
      );
  } else if (code === "306") {
    const outline: Point[] = [
      [c, 4],
      [x + 124, 64],
      [c, 124],
      [x + 4, 64],
    ];
    polygon(context, outline, back ? BACK : WHITE);
    if (!back) polygon(context, inset(outline, x, 0.68), YELLOW);
  } else if (code === "274.1") {
    context.fillStyle = back ? BACK : BLACK;
    context.fillRect(x + 20, 4, 88, 120);
    if (!back) {
      context.fillStyle = WHITE;
      context.fillRect(x + 23, 7, 82, 114);
      text(context, "ZONE", c, 30, BLACK, 24);
      disc(context, c, 84, 33, RED);
      disc(context, c, 84, 26, WHITE);
      text(context, "30", c, 86, BLACK, 32);
    }
  } else {
    const [ring, face, label, ink] =
      code === "224" ? [GREEN, YELLOW, "H", GREEN] : [RED, WHITE, "50", BLACK];
    disc(context, c, 64, 60, back ? BACK : ring);
    if (!back) {
      disc(context, c, 64, code === "224" ? 52 : 47, face);
      text(context, label, c, 67, ink, code === "224" ? 72 : 58);
    }
  }
}

/** Draws every sign front, then every grey back, into one row of square cells. */
export function drawSignAtlas(context: Painter): void {
  context.clearRect(0, 0, ATLAS_WIDTH, SIGN_CELL);
  context.textAlign = "center";
  context.textBaseline = "middle";
  [false, true].forEach((back, half) =>
    SIGN_CODES.forEach((code, i) =>
      paint(context, code, (half * SIGN_CODES.length + i) * SIGN_CELL, back),
    ),
  );
}

function codeIndex(code: string): number {
  const index = (SIGN_CODES as readonly string[]).indexOf(code);
  return index >= 0 ? index : SIGN_CODES.indexOf(FALLBACK);
}

/** Texture rectangle of a sign front or back, half a pixel inside its cell. */
export function signUv(code: string, back: boolean): UvRect {
  const cell = codeIndex(code) + (back ? SIGN_CODES.length : 0);
  return [(cell * SIGN_CELL + 0.5) / ATLAS_WIDTH, 0, (SIGN_CELL - 1) / ATLAS_WIDTH, 1];
}

/** Edge length of the square face quad in metres. */
export function signSize(code: string): number {
  return SIZES[code] ?? (SIZES[FALLBACK] as number);
}

export const SIGN_ATLAS_SIZE = { width: ATLAS_WIDTH, height: SIGN_CELL } as const;
