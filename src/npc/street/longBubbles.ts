// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: the speech bubbles for the long lines of the street (lines.ts), which are too long for the
 * small bubbles of the shouts. A line is drawn once, when it starts, into one of four places of a
 * small picture. Wrapped at words, it has at most three rows. One mesh shows all of them: one draw
 * call, and none while nobody speaks. */
import {
  BUBBLE_EDGE,
  BUBBLE_LIFT,
  INK,
  createBubbleMesh,
  drawBubble,
  prepareCanvas,
} from "../bubbles";
import type { BubbleLayout, Shape } from "../bubbleLayout";
import type { Painter } from "../../street/signFaces";
import { ROUNDING } from "./startRules";

/** One place of the picture in pixels, and how many there are. */
export const LONG_CELL = { width: 512, height: 192 } as const;
export const LONG_SLOTS = 4;
/** A bubble in metres, with the aspect of its place. */
export const LONG_SIZE = { width: 2.4, height: 0.9 } as const;
/** The middle of a bubble is this far (m) above the feet. */
export const LONG_LIFT = BUBBLE_LIFT;
/** At most so many rows, each as wide as so many letters. */
export const LONG_ROWS = 3;
export const LONG_COLUMNS = 22;

/** The largest letters and the height of their rows (px), and the room around the words. */
const LETTERS = 44;
const LINE = 47;
const ROOM = { side: 24, above: 10 } as const;
/** A quiet line: the size of its bubble, and its letters. */
const QUIET = { size: 0.8, ink: "#555555" } as const;

/** What the picture needs of a 2D canvas: also the width of a text. */
export interface LongPainter extends Painter {
  measureText(text: string): { readonly width: number };
}
export interface LongCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): LongPainter | null;
}

const characters = new Intl.Segmenter("de", { granularity: "grapheme" });
const words = new Intl.Segmenter("de", { granularity: "word" });
/** These are as wide as two letters: East Asian writing and pictures. */
const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff01-\uff60]/u;
/** Writing without spaces: a row may end before each of its words, but not after an opening mark. */
const UNSPACED =
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const OPENS = /[\p{Ps}\p{Pi}]$/u;

const split = (text: string): string[] =>
  [...characters.segment(text)].map(({ segment }) => segment);
const widthOf = (text: string): number =>
  split(text).reduce((sum, character) => sum + (WIDE.test(character) ? 2 : 1), 0);

/** The first characters that are at most as wide as a row, and the rest. */
function cut(text: string, most: number): readonly [string, string] {
  let [first, wide] = ["", 0];
  for (const character of split(text)) {
    wide += widthOf(character);
    if (wide > most) return [first, text.slice(first.length)];
    first += character;
  }
  return [first, ""];
}

/** A part of a line that stays in one row, and whether a space is before it. */
interface Part {
  text: string;
  readonly space: boolean;
}

function partsOf(text: string): Part[] {
  const parts: Part[] = [];
  let space = true;
  for (const { segment } of words.segment(text.normalize("NFC").trim())) {
    if (/^\s/u.test(segment)) {
      space = true;
      continue;
    }
    const last = parts.at(-1);
    if (!last || space || (UNSPACED.test(segment) && !OPENS.test(last.text)))
      parts.push({ text: segment, space });
    else last.text += segment;
    space = false;
  }
  return parts.flatMap(({ text, space }) => {
    const pieces: Part[] = [];
    for (let left = text; left !== "";) {
      const [piece, rest] = cut(left, LONG_COLUMNS);
      pieces.push({ text: piece, space: space && pieces.length === 0 });
      left = rest;
    }
    return pieces;
  });
}

/** Fills one row after the other up to this width. */
function fill(parts: readonly Part[], most: number): string[] {
  const rows: string[] = [];
  for (const { text, space } of parts) {
    const row = rows.at(-1);
    const longer = `${row}${space ? " " : ""}${text}`;
    if (row === undefined || widthOf(longer) > most) rows.push(text);
    else rows[rows.length - 1] = longer;
  }
  return rows;
}

/**
 * The rows of a line: as few as possible, and about equally wide. A row ends between two words, or
 * inside one that is wider than a row, but never inside a visible character. A text that needs more
 * than LONG_ROWS ends with dots.
 */
export function wrapLine(text: string): readonly string[] {
  const parts = partsOf(text);
  const full = fill(parts, LONG_COLUMNS);
  if (full.length === 0) return [""];
  if (full.length > LONG_ROWS) {
    const last = full[LONG_ROWS - 1] as string;
    return [...full.slice(0, LONG_ROWS - 1), `${cut(last, LONG_COLUMNS - 1)[0]}…`];
  }
  let most = Math.max(...parts.map((part) => widthOf(part.text)));
  while (fill(parts, most).length > full.length) most += 1;
  return fill(parts, most);
}

export interface LongLine {
  readonly seconds: number;
  /** The feet of whoever speaks, now. */
  readonly at: () => { readonly x: number; readonly y: number; readonly z: number };
  /** An afterthought: a smaller bubble with grey letters. */
  readonly quiet?: boolean;
}

interface Shown {
  readonly text: string;
  readonly line: LongLine;
  readonly slot: number;
  /** What is drawn: as large as its words. */
  readonly shape: Shape;
  left: number;
}

export function createLongBubbles(canvas: LongCanvas) {
  const context = prepareCanvas(canvas, LONG_CELL, LONG_SLOTS);
  const bubbles = createBubbleMesh(
    canvas,
    "Long speech bubbles",
    LONG_SIZE,
    LONG_SLOTS,
    LONG_SLOTS,
  );
  const { mesh, map } = bubbles;
  /** In the order in which they began. */
  let shown: Shown[] = [];

  /** Draws a bubble that is as large as its words need, with its tail at the foot of the place. */
  function draw(slot: number, text: string, ink: string): Shape {
    const { width, height } = LONG_CELL;
    const rows = wrapLine(text);
    const widest = () => Math.max(...rows.map((row) => context.measureText(row).width));
    const room = width - 2 * (BUBBLE_EDGE.side + ROOM.side);
    context.font = `bold ${LETTERS}px sans-serif`;
    // Wide letters are smaller, so that no row leaves the bubble.
    const letters = Math.min(LETTERS, Math.floor((LETTERS * room) / widest()));
    context.font = `bold ${letters}px sans-serif`;
    const half = Math.max(LINE, widest() / 2 + ROOM.side);
    const bottom = (slot + 1) * height - BUBBLE_EDGE.below;
    const top = bottom - rows.length * LINE - 2 * ROOM.above;
    context.clearRect(0, slot * height, width, height);
    drawBubble(context, [width / 2 - half, width / 2 + half], [top, bottom]);
    context.fillStyle = ink;
    rows.forEach((row, i) => {
      context.fillText(row, width / 2, top + ROOM.above + (i + 0.5) * LINE);
    });
    map.needsUpdate = true;
    const metres = LONG_SIZE.height / height;
    return {
      half: LONG_SIZE.height / 2,
      wide: half * metres,
      high: ((slot + 1) * height - top) * metres,
    };
  }

  /** Puts every bubble above its speaker; the layout keeps it in the picture and off the others. */
  function place(layout?: Pick<BubbleLayout, "fitFor">) {
    shown.forEach((one, i) => {
      const { line, slot, shape } = one;
      const { x, y, z } = line.at();
      const size = line.quiet ? QUIET.size : 1;
      // A small one hangs lower, so that its tail is as near to the head.
      const lower = ((1 - size) * LONG_SIZE.height) / 2;
      const own = { x, y: y + LONG_LIFT - lower, z, size };
      const at = layout?.fitFor(line)(own, shape) ?? own;
      bubbles.place(i, at.x, at.y, at.z, slot, at.size);
    });
    bubbles.show(shown.length);
  }

  /** A free place, or the one of the line that has the least time left. */
  function takeSlot(): number {
    for (let slot = 0; slot < LONG_SLOTS; slot++)
      if (!shown.some((one) => one.slot === slot)) return slot;
    const first = shown.reduce((a, b) => (b.left < a.left ? b : a));
    shown = shown.filter((one) => one !== first);
    return first.slot;
  }

  return {
    mesh,
    /** The lines that show now, the oldest first. */
    get texts(): readonly string[] {
      return shown.map(({ text }) => text);
    },
    /** Somebody begins to say a line. */
    say(text: string, line: LongLine) {
      const slot = takeSlot();
      const shape = draw(slot, text, line.quiet ? QUIET.ink : INK);
      shown.push({ text, line, slot, shape, left: line.seconds });
      place();
    },
    /** All lines end now. */
    hush() {
      shown = [];
      place();
    },
    /** One step of simulated time: the bubbles follow their speakers, and go when their time is over. */
    step(dt: number) {
      if (shown.length === 0) return;
      for (const one of shown) one.left -= dt;
      shown = shown.filter(({ left }) => left > ROUNDING);
      place();
    },
    /** REQ-104: puts them where they fit in one view of the picture. */
    show(layout: Pick<BubbleLayout, "fitFor">) {
      if (shown.length > 0) place(layout);
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    },
  };
}

export type LongBubbles = ReturnType<typeof createLongBubbles>;
