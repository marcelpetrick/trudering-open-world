// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The one place that decides where the speedometer stands and how big it is (REQ-064, A-63), so
 * that it covers nothing. It takes the boxes of the other parts as they are on the page. So it
 * follows a part that moves or grows. Pure.
 */
import { MOVE_SHARE, type Box } from "../touch/core";

/**
 * full: scale, odometer and trip. small: fewer numbers and no trip. tiny: marks without numbers.
 * compact: only the speed under a thin arc.
 */
export type DialKind = "full" | "small" | "tiny" | "compact";

export interface Place {
  readonly kind: DialKind;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface DialSpace {
  /** The window, and the margin that all parts keep from its edges. Its middle stays free. */
  readonly width: number;
  readonly height: number;
  readonly pad: Box;
  /** The parts that hang from the top of the window, and those that stand at its bottom. */
  readonly above: readonly Box[];
  readonly below: readonly Box[];
  /** On a touch screen: the row of round buttons and the group of big ones at the lower right. */
  readonly buttons?: Box | undefined;
  readonly pedals?: Box | undefined;
}

/** Between the speedometer and the next part, in CSS px. */
export const GAP = 8;
export const COMPACT = { width: 76, height: 48 } as const;
/** What a bar of gauges.ts takes with its gap: beside the dial, and above the number alone. */
export const BAR = { beside: 22, above: 12 } as const;
/** As wide as the minimap. */
const LARGEST = 200;
/** On a phone the dial takes at most this share of the short side. */
const TOUCH_SHARE = 0.36;
/** The smallest dial of each kind: a smaller print could not be read. */
const FULL = 150;
const SMALL = 110;
const TINY = 84;

/** The free box between two edges, from the lowest part above to the highest part below. */
function freeBox(
  { height, pad }: DialSpace,
  above: readonly Box[],
  below: readonly Box[],
  left: number,
  right: number,
): Box {
  const beside = (box: Box) => box.right + GAP > left && box.left - GAP < right;
  return {
    left,
    right,
    top: Math.max(pad.top, ...above.filter(beside).map(({ bottom }) => bottom + GAP)),
    bottom: Math.min(height - pad.bottom, ...below.filter(beside).map(({ top }) => top - GAP)),
  };
}

const overlap = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The lower right corner of the box, where the thumb and the eye expect the dial. */
const corner = (kind: DialKind, { right, bottom }: Box, width: number, height: number): Place => ({
  kind,
  // Whole pixels keep the thin marks sharp.
  left: Math.floor(right - width),
  top: Math.floor(bottom - height),
  width,
  height,
});

/**
 * Undefined when nothing fits; the HUD box then shows the speed as text. There is room for so many
 * `bars` left of the dial, or above the number alone.
 */
export function placeDial(space: DialSpace, bars = 0): Place | undefined {
  const { width, height, pad, buttons, pedals } = space;
  const beside = bars * BAR.beside;
  const over = bars * BAR.above;
  /** The size of the largest dial that fits, in whole pixels. */
  const roomIn = ({ left, top, right, bottom }: Box) =>
    Math.floor(Math.min(right - left - beside, bottom - top));
  // REQ-079: the middle third of the window, across and down, belongs to the picture.
  const middle = {
    ...{ left: width / 3, right: (2 * width) / 3 },
    ...{ top: height / 3, bottom: (2 * height) / 3 },
  };
  const above = [...space.above, ...(buttons ? [buttons] : []), middle];
  const below = pedals ? [...space.below, pedals] : space.below;
  const largest = pedals ? Math.min(LARGEST, TOUCH_SHARE * Math.min(width, height)) : LARGEST;

  const right = width - pad.right;
  /** The free boxes at this right end: the widest one, and those right of a part in the way. */
  const lane = (start: number, end: number, floor: readonly Box[]) =>
    [start, ...above.map((box) => box.right + GAP)]
      .filter((left) => left >= start && left < end)
      .map((left) => freeBox(space, above, floor, left, end));
  const free = lane(right - largest - beside, right, below);
  const sideways = pedals && width > height;
  if (pedals) {
    // Between the reach of the stick and the pedals, and beside the vehicle in the middle: on a
    // phone held sideways that one fills a tenth of the height to each side.
    const end = pedals.left - GAP;
    const edge = sideways ? width / 2 + height / 10 : width * MOVE_SHARE + GAP;
    free.push(...lane(Math.max(end - largest - beside, edge), end, space.below));
  }
  // The first one wins when both have the same room.
  const best = free.reduce((a, b) => (roomIn(b) > roomIn(a) ? b : a));
  const size = roomIn(best);
  if (size >= TINY)
    return corner(size >= FULL ? "full" : size >= SMALL ? "small" : "tiny", best, size, size);

  const fits = ({ left, top, right: end, bottom }: Box) =>
    end - left >= COMPACT.width && bottom - top >= COMPACT.height + over;
  if (sideways) {
    // The number is low and stands under the vehicle, so only the stick limits it.
    const end = pedals.left - GAP;
    const start = Math.max(end - COMPACT.width, width * MOVE_SHARE);
    const under = freeBox(space, above, space.below, start, end);
    if (fits(under)) return corner("compact", under, COMPACT.width, COMPACT.height);
  }
  if (buttons) {
    const top = buttons.top + over;
    const place = { kind: "compact", left: pad.left, top, ...COMPACT } as const;
    const box = {
      left: place.left,
      top: buttons.top,
      right: place.left + place.width + GAP,
      bottom: place.top + place.height,
    };
    if (![...above, ...below].some((other) => overlap(box, other))) return place;
  }
  const spare = free.find(fits);
  return spare && corner("compact", spare, COMPACT.width, COMPACT.height);
}
