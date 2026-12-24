// SPDX-License-Identifier: GPL-3.0-or-later
import type { BufferAttribute } from "three";

/** Beyond this many separate ranges one range over all of them is cheaper to upload. */
export const MOST_RANGES = 64;

/** Marks `count` slots of `attribute` from `first` on, so only they are uploaded (REQ-073). */
export function uploadSlots(attribute: BufferAttribute, first: number, count = 1) {
  // WebGL reads a length of 0 as "up to the end".
  if (count === 0) return;
  const { itemSize, updateRanges } = attribute;
  const start = first * itemSize;
  const end = start + count * itemSize;
  attribute.needsUpdate = true;
  const last = updateRanges.at(-1);
  if (last && start >= last.start && start <= last.start + last.count) {
    last.count = Math.max(last.count, end - last.start);
    return;
  }
  attribute.addUpdateRange(start, end - start);
  if (updateRanges.length <= MOST_RANGES) return;
  const from = Math.min(...updateRanges.map((range) => range.start));
  const to = Math.max(...updateRanges.map((range) => range.start + range.count));
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(from, to - from);
}
