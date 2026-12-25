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

export function createPacking<T extends Packed>(
  mesh: InstancedMesh,
  items: readonly T[],
  attributes: readonly SlotBuffer[],
  write: (item: T, slot: number) => void,
) {
  const slots: (T | undefined)[] = [];
  /** So many slots in front belong to somebody else. */
  let first = 0;
  let inReach: StreetVisibility = () => true;
  let inView: StreetVisibility = () => true;
  let near = items;

  function pack() {
    let count = 0;
    for (const item of near) {
      if (item.gone || !inView(item.center, item.radius)) continue;
      if (slots[count] !== item) {
        slots[count] = item;
        write(item, first + count);
        for (const attribute of attributes) uploadSlots(attribute, first + count);
      }
      count++;
    }
    slots.length = count;
    mesh.count = first + count;
    mesh.visible = mesh.count > 0;
  }
  function look() {
    near = items.filter(({ center, radius }) => inReach(center, radius));
  }

  return {
    /** The instances drawn now, by slot (after those of `lead`). */
    slots: slots as readonly T[],
    /** Packs what `view` lets through of the things in `reach`; without `reach` it stays. */
    update: (view: StreetVisibility, reach?: StreetVisibility) => {
      inView = view;
      if (reach) {
        inReach = reach;
        look();
      }
      pack();
    },
    /** Leaves the first `count` slots to somebody else, who writes them (REQ-077). */
    lead(count: number) {
      if (count === first) return;
      first = count;
      slots.length = 0;
      pack();
    },
    /** Packs again after these items have changed their place or look. */
    refresh(changed: readonly T[]) {
      for (const item of changed) {
        const slot = slots.indexOf(item);
        if (slot >= 0) slots[slot] = undefined;
      }
      look();
      pack();
    },
  };
}
