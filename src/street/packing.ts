// SPDX-License-Identifier: GPL-3.0-or-later
// Packs the instances in view into the first slots of an instanced mesh, in their own order. A slot
// is written and uploaded only when it gets another instance (REQ-073).
import type { InstancedMesh, Vector3 } from "three";
import { uploadSlots, type SlotBuffer } from "../uploadSlots";

export type StreetVisibility = (center: Vector3, radius: number) => boolean;

export interface Packed {
  /** The sphere for the test against the view. */
  center: Vector3;
  radius: number;
  /** True once it has left its place for good. */
  gone?: boolean;
}

/**
 * What one view shows (REQ-104). The object itself stands for the view: a packing keeps for each one
 * what is near it. So give a view the same object for each picture. The memory goes with the object.
 */
export interface Sight {
  /** What is near its camera. A new function says that the camera has come to another place. */
  readonly reach: StreetVisibility;
  /** What its camera sees in this picture. */
  readonly sees: StreetVisibility;
}
/** Before the first view all is there. */
export const EVERYTHING: Sight = { reach: () => true, sees: () => true };

export function createPacking<T extends Packed>(
  mesh: InstancedMesh,
  items: readonly T[],
  attributes: readonly SlotBuffer[],
  write: (item: T, slot: number) => void,
) {
  /** What the buffers hold. They are there once, for the view that is drawn next. */
  const slots: (T | undefined)[] = [];
  /** So many slots in front belong to somebody else. */
  let first = 0;
  /** Their number has changed since the slots were packed. */
  let late = false;
  let sight = EVERYTHING;
  const kept = new WeakMap<Sight, { reach: StreetVisibility; changes: number; near: T[] }>();
  /** So often items have changed their place: what was near before counts no more, in no view. */
  let changes = 0;

  /** What is near the view of now; the whole street is asked only when that can have changed. */
  function nearby(): readonly T[] {
    const { reach } = sight;
    const known = kept.get(sight);
    if (known?.reach === reach && known.changes === changes) return known.near;
    const near = items.filter(({ center, radius }) => reach(center, radius));
    kept.set(sight, { reach, changes, near });
    return near;
  }

  function pack() {
    late = false;
    let count = 0;
    for (const item of nearby()) {
      if (item.gone || !sight.sees(item.center, item.radius)) continue;
      if (slots[count] !== item) {
        slots[count] = item;
        write(item, first + count);
        for (const attribute of attributes) uploadSlots(attribute, first + count);
      }
      count++;
    }
    slots.length = count;
    show(count);
  }

  /** Draws so many of the items, behind those of `lead`. */
  function show(count: number) {
    mesh.count = first + count;
    mesh.visible = mesh.count > 0;
  }

  return {
    /** The instances drawn now, by slot (after those of `lead`). */
    slots: slots as readonly T[],
    /** Packs what this view shows. */
    update(next: Sight) {
      sight = next;
      pack();
    },
    /**
     * Leaves the first `count` slots to somebody else, who writes them (REQ-077). They do not know
     * for which view, so only theirs are drawn until `update` or `follow` packs the items behind.
     */
    lead(count: number) {
      if (count === first) return;
      first = count;
      slots.length = 0;
      late = true;
      show(0);
    },
    /** For a view that shows the same as before: packs only when `lead` has moved the slots. */
    follow() {
      if (late) pack();
    },
    /** Packs again after these items have changed their place or look. */
    refresh(changed: readonly T[]) {
      for (const item of changed) {
        const slot = slots.indexOf(item);
        if (slot >= 0) slots[slot] = undefined;
      }
      changes += 1;
      pack();
    },
  };
}
