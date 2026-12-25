// SPDX-License-Identifier: GPL-3.0-or-later
import type { BufferAttribute, InterleavedBuffer } from "three";

/** Beyond this many separate ranges one range over all of them is cheaper to upload. */
export const MOST_RANGES = 64;

/** The numbers of an instance: one attribute, or one buffer with all of them. */
export type SlotBuffer = BufferAttribute | InterleavedBuffer;

/** Marks `count` slots of `attribute` from `first` on, so only they are uploaded (REQ-073). */
export function uploadSlots(attribute: SlotBuffer, first: number, count = 1) {
  // WebGL reads a length of 0 as "up to the end".
  if (count === 0) return;
  const { updateRanges } = attribute;
  const size = "stride" in attribute ? attribute.stride : attribute.itemSize;
  const start = first * size;
  const end = start + count * size;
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
