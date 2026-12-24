// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The text size of the interface (REQ-072, A-72). The interface is in rem, so the root font size
 * scales all of it. The percent counts from the font size of the browser. A window has room for a
 * size only up to a limit, so that nothing leaves a phone.
 */
export const TEXT_SIZES = [80, 90, 100, 125, 150, 175, 200] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export type TextSizeChoice = "auto" | TextSize;

/** The window that Automatic gives the normal size: full HD, also with the bars of a browser. */
const NORMAL = { width: 1920, height: 960 };
/** The long and the short side that the interface needs at 100 %, in CSS px. */
const ROOM = { long: 560, short: 312 };

/** The largest size from 100 % up that is at most `fit` times the normal one. */
const stepUpTo = (fit: number): TextSize =>
  TEXT_SIZES.findLast((size) => size >= 100 && size <= 100 * fit) ?? 100;

/** The size of Automatic: 100 % up to full HD, 125 % at 1440p, 200 % at 4K. */
export const automaticSize = (width: number, height: number): TextSize =>
  stepUpTo(Math.min(width / NORMAL.width, height / NORMAL.height));

/** The largest size that the window has room for; never less than 100 %. */
export const largestSize = (width: number, height: number): TextSize =>
  stepUpTo(Math.min(Math.max(width, height) / ROOM.long, Math.min(width, height) / ROOM.short));

/** The size on screen in percent. */
export function shownSize(choice: TextSizeChoice, width: number, height: number): TextSize {
  const wanted = choice === "auto" ? automaticSize(width, height) : choice;
  const largest = largestSize(width, height);
  return wanted > largest ? largest : wanted;
}

/**
 * How much the text in the 3D world grows (speech bubbles). The 3D picture follows the size of the
 * screen already, so only the difference to Automatic counts.
 */
export const worldScale = (choice: TextSizeChoice, width: number, height: number) =>
  shownSize(choice, width, height) / automaticSize(width, height);

/** The line below the choice in the options. */
export function sizeNote(choice: TextSizeChoice, width: number, height: number): string {
  const shown = shownSize(choice, width, height);
  const largest = largestSize(width, height);
  if (choice !== "auto" && choice > largest)
    return `${choice} % does not fit this window. It shows ${shown} %, the largest that fits here.`;
  const now = choice === "auto" ? `Automatic picks ${shown} % for this window.` : undefined;
  const limit = largest < 200 ? ` The largest that fits here is ${largest} %.` : "";
  return `${now ?? `The text shows at ${shown} %.`}${limit}`;
}

export interface TextScale {
  /** The size on screen as a factor: 1 is 100 %. */
  readonly factor: number;
  /** The factor of the text in the 3D world. */
  readonly world: number;
  note(): string;
  /** Sets the root font size again: after a new choice, and on each new window size. */
  apply(): void;
  /** Calls the listener now, and after each apply. */
  watch(listener: () => void): void;
}

/** Sets the root font size of the page and follows the size of the window. */
export function createTextScale(view: Window, choice: () => TextSizeChoice): TextScale {
  const listeners: (() => void)[] = [];
  const size = () => [choice(), view.innerWidth, view.innerHeight] as const;
  let shown: TextSize = 100;
  let world = 1;
  function apply() {
    shown = shownSize(...size());
    world = worldScale(...size());
    // Without a property of its own the page is as it was before the option.
    view.document.documentElement.style.fontSize = shown === 100 ? "" : `${shown}%`;
    for (const listener of listeners) listener();
  }
  view.addEventListener("resize", apply);
  apply();
  return {
    get factor() {
      return shown / 100;
    },
    get world() {
      return world;
    },
    note: () => sizeNote(...size()),
    apply,
    watch(listener) {
      listeners.push(listener);
      listener();
    },
  };
}
