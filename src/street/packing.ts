// SPDX-License-Identifier: GPL-3.0-or-later
// Packs the instances in view into the first slots of an instanced mesh, in their own order. A slot
// is written and uploaded only when it gets another instance (REQ-073).
import type { BufferAttribute, InstancedMesh, Vector3 } from "three";
import { uploadSlots } from "../uploadSlots";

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
  attributes: readonly BufferAttribute[],
  write: (item: T, slot: number) => void,
) {
  const slots: (T | undefined)[] = [];
  let inReach: StreetVisibility = () => true;
  let inView: StreetVisibility = () => true;
  let near = items;

  function pack() {
    let count = 0;
    for (const item of near) {
      if (item.gone || !inView(item.center, item.radius)) continue;
      if (slots[count] !== item) {
        slots[count] = item;
        write(item, count);
        for (const attribute of attributes) uploadSlots(attribute, count);
      }
      count++;
    }
    slots.length = count;
    mesh.count = count;
    mesh.visible = count > 0;
  }
  function look() {
    near = items.filter(({ center, radius }) => inReach(center, radius));
  }

  return {
    /** The instances drawn now, by slot. */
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
